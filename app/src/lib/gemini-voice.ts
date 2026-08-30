/**
 * GeminiVoice: speaks Dr. Elena's replies through Gemini's TTS model.
 *
 * Same shape as the Rime Voice, and the same rule: plain text in, exactly as
 * written. Gemini reads emotion from the words themselves, so the only direction
 * it gets is one standing style line, never per-sentence markup.
 *
 * The important difference from Rime is timing. Gemini synthesizes a whole
 * sentence in one shot at roughly five seconds a request, which is slower than
 * the four-ish seconds it takes to speak one. Requested one at a time, a long
 * reply would run dry between sentences. So synthesis starts the moment a
 * sentence arrives and several run at once, while playback is still handed out
 * strictly in the order the words were written.
 */
import { ENV, LANGUAGES, type LangCode } from './env';

const MODEL = 'gemini-3.1-flash-tts-preview';
const RATE = 24000; // Gemini TTS always returns 24 kHz 16-bit mono PCM
const LOOKAHEAD = 3; // sentences synthesized concurrently
const MAX_CHARS = 4000;

/** Voices that suit a warm, unhurried counselor. */
export const GEMINI_VOICES = [
  { id: 'Sulafat', name: 'Warm' },
  { id: 'Vindemiatrix', name: 'Gentle' },
  { id: 'Achernar', name: 'Soft' },
  { id: 'Gacrux', name: 'Mature and steady' },
  { id: 'Callirrhoe', name: 'Easy-going' },
  { id: 'Despina', name: 'Smooth' },
];

export const isGeminiVoice = (v: string): boolean => GEMINI_VOICES.some((g) => g.id === v);

/** Standing direction. Gemini takes plain-language style notes, not tags. */
const STYLE =
  'Read the following aloud as a warm, experienced therapist speaking to someone they care about. '
  + 'Unhurried, natural pauses between thoughts, gentle and steady. Do not read this instruction aloud.\n\n';

export function splitForGemini(text: string, limit = MAX_CHARS): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= limit) return [clean];
  const out: string[] = [];
  let buf = '';
  for (const part of clean.match(/[^.!?…]+[.!?…]*\s*/g) ?? [clean]) {
    if ((buf + part).length > limit) {
      if (buf) out.push(buf.trim());
      buf = part;
    } else buf += part;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function decodePcm(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const usable = bytes.length - (bytes.length % 2);
  return new Int16Array(bytes.buffer.slice(0, usable));
}

export class GeminiVoice {
  private apiKey: string;
  private voice: string;
  private ctx: AudioContext | null = null;
  private playHead = 0;
  private generation = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private closed = true;
  private pending = 0;
  private pendingDone: (() => void) | null = null;
  private controller: AbortController | null = null;
  private tail: Promise<void> = Promise.resolve();
  private inFlight = 0;

  onStateChange: (speaking: boolean) => void = () => {};
  onQuotaError: (detail: string) => void = () => {};
  onError: (message: string) => void = () => {};

  constructor(opts: { apiKey?: string; speaker: string; lang?: LangCode }) {
    this.apiKey = opts.apiKey || ENV.GEMINI_API_KEY;
    this.voice = isGeminiVoice(opts.speaker) ? opts.speaker : GEMINI_VOICES[0].id;
    void opts.lang; // Gemini picks the language up from the text itself
  }

  setVoice(v: string) {
    if (isGeminiVoice(v)) this.voice = v;
  }

  setLanguage(_lang: LangCode, speaker?: string) {
    if (speaker) this.setVoice(speaker);
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') this.ctx = new AudioContext({ sampleRate: RATE });
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async warmup() {
    try { await this.ensureCtx(); } catch { /* resumed on first speak */ }
  }

  async beginUtterance() {
    this.generation++;
    this.closed = false;
    this.pending = 0;
    this.playHead = 0;
    this.tail = Promise.resolve();
    this.controller = new AbortController();
    await this.ensureCtx();
  }

  /**
   * Take a synthesis slot so a long reply does not fire thirty requests at once.
   * The counter is claimed in the same tick as the check that cleared it, with no
   * await in between, otherwise every caller passes the check before any of them
   * increments and they all go at once.
   */
  private async slot(gen: number) {
    while (this.inFlight >= LOOKAHEAD && gen === this.generation) {
      await new Promise((r) => setTimeout(r, 40));
    }
    this.inFlight++;
  }

  private async synth(sentence: string, gen: number): Promise<Int16Array[]> {
    const out: Int16Array[] = [];
    for (const part of splitForGemini(sentence)) {
      if (gen !== this.generation) return out;
      await this.slot(gen); // claims the slot; released in the finally below
      if (gen !== this.generation) { this.inFlight--; return out; }
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${this.apiKey}`,
          {
            method: 'POST',
            signal: this.controller?.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: STYLE + part }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } },
              },
            }),
          },
        );
        if (!res.ok) {
          const body = (await res.text().catch(() => '')).slice(0, 200);
          if (res.status === 429 || /quota|exceeded|billing/i.test(body)) {
            this.onQuotaError(body);
          } else {
            this.onError(`voice ${res.status}: ${body}`);
          }
          return out;
        }
        const j = await res.json();
        const b64 = j?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: unknown }) => p.inlineData)
          ?.inlineData?.data;
        if (!b64) { this.onError('voice returned no audio'); return out; }
        out.push(decodePcm(b64));
      } catch (e) {
        const err = e as Error;
        if (err?.name !== 'AbortError') this.onError(err?.message ?? 'voice request failed');
        return out;
      } finally {
        this.inFlight--;
      }
    }
    return out;
  }

  private schedule(pcm: Int16Array, gen: number) {
    if (gen !== this.generation || pcm.length === 0 || !this.ctx) return;
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, pcm.length, RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    if (this.playHead < now + 0.04) this.playHead = now + 0.04;
    src.start(this.playHead);
    this.playHead += buf.duration;
    this.sources.add(src);
    this.onStateChange(true);
    src.onended = () => { this.sources.delete(src); this.maybeFinish(); };
  }

  private maybeFinish() {
    if (this.closed && this.pending <= 0 && this.sources.size === 0) {
      this.onStateChange(false);
      this.pendingDone?.();
      this.pendingDone = null;
    }
  }

  /** Synthesis starts now; playback is handed out in the order say() was called. */
  say(sentence: string, isLast: boolean): Promise<void> {
    const gen = this.generation;
    this.pending++;
    const audio = this.synth(sentence, gen).catch((): Int16Array[] => []);
    const run = this.tail
      .then(() => audio)
      .then(async (chunks) => {
        await this.ensureCtx();
        for (const c of chunks) this.schedule(c, gen);
      })
      .catch(() => {})
      .finally(() => {
        this.pending--;
        if (isLast) this.closed = true;
        this.maybeFinish();
      });
    this.tail = run.then(() => {}, () => {});
    return run;
  }

  waitUntilDone(): Promise<void> {
    return new Promise((resolve) => { this.pendingDone = resolve; this.maybeFinish(); });
  }

  stop() {
    this.generation++;
    this.closed = true;
    this.pending = 0;
    this.controller?.abort();
    this.controller = null;
    this.tail = Promise.resolve();
    this.sources.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } });
    this.sources.clear();
    this.playHead = 0;
    this.onStateChange(false);
    this.pendingDone?.();
    this.pendingDone = null;
  }

  destroy() {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }

  async selfTest(): Promise<string | null> {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Hello.' }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } },
            },
          }),
        },
      );
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, 200);
        if (res.status === 400 && /API key/i.test(body)) return 'the Gemini API key was rejected';
        if (res.status === 429) return 'Gemini voice quota has run out for now';
        return `voice service error ${res.status}: ${body}`;
      }
      const j = await res.json();
      const b64 = j?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: unknown }) => p.inlineData)
        ?.inlineData?.data;
      return b64 && b64.length > 1000 ? null : 'the voice service returned no audio';
    } catch (e) {
      return `could not reach the voice service: ${(e as Error).message}`;
    }
  }
}

void LANGUAGES;
