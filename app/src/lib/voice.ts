/**
 * Voice: speaks Dr. Elena's replies through Rime.
 *
 * Plain text goes in, exactly as written. Rime's models carry their own natural
 * expression, so nothing here reshapes, re-times, or annotates the words: no
 * pause tags, no emphasis markup, no emotional mapping. Whatever Elena says is
 * what gets spoken.
 *
 * Rime's WebSocket API needs an Authorization header, which a WebView cannot set,
 * so this uses the HTTP endpoint and reads the response body incrementally. Audio
 * arrives as headerless 16-bit LE PCM (audio/L16) and feeds into Web Audio with no
 * decode step.
 */
import { ENV, LANGUAGES, type LangCode } from './env';

const MAX_CHARS = 1000; // Rime's per-request limit

export class VoiceQuotaError extends Error {
  detail: string;
  constructor(detail: string) {
    super('rime quota or subscription problem');
    this.detail = detail;
  }
}

/** Split on sentence boundaries so no request exceeds Rime's character limit. */
export function splitForRime(text: string, limit = MAX_CHARS): string[] {
  const clean = text.trim();
  if (clean.length <= limit) return clean ? [clean] : [];
  const out: string[] = [];
  let buf = '';
  for (const part of clean.match(/[^.!?…]+[.!?…]*\s*/g) ?? [clean]) {
    if ((buf + part).length > limit) {
      if (buf) out.push(buf.trim());
      let rest = part;
      while (rest.length > limit) {
        const cut = rest.lastIndexOf(' ', limit);
        out.push(rest.slice(0, cut > 0 ? cut : limit).trim());
        rest = rest.slice(cut > 0 ? cut : limit);
      }
      buf = rest;
    } else {
      buf += part;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export class Voice {
  private apiKey: string;
  private speaker: string;
  private model: string;
  private lang: string;
  private sampleRate: number;

  private ctx: AudioContext | null = null;
  private playHead = 0;
  private generation = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private inFlight = 0;
  private closed = true;
  private pendingDone: (() => void) | null = null;
  private controller: AbortController | null = null;
  /** Sentences are queued: the engine fires say() per sentence without awaiting,
      and audio must be scheduled in the order the words were written, not in the
      order Rime happens to answer. */
  private tail: Promise<void> = Promise.resolve();

  onStateChange: (speaking: boolean) => void = () => {};
  /** Fired when Rime reports a billing or quota problem, so the app can fall back. */
  onQuotaError: (detail: string) => void = () => {};
  /** Fired on any other failure, so a voice problem is never silent. */
  onError: (message: string) => void = () => {};

  constructor(opts: { apiKey?: string; speaker: string; lang: LangCode }) {
    const cfg = LANGUAGES[opts.lang] ?? LANGUAGES.en;
    this.apiKey = opts.apiKey || ENV.RIME_API_KEY;
    this.speaker = opts.speaker || cfg.voices[0].id;
    this.model = cfg.model;
    this.lang = cfg.rimeLang;
    this.sampleRate = cfg.sampleRate;
  }

  setVoice(speaker: string) {
    if (speaker) this.speaker = speaker;
  }

  setLanguage(lang: LangCode, speaker?: string) {
    const cfg = LANGUAGES[lang] ?? LANGUAGES.en;
    this.model = cfg.model;
    this.lang = cfg.rimeLang;
    this.speaker = speaker || cfg.voices[0].id;
    if (cfg.sampleRate !== this.sampleRate) {
      this.sampleRate = cfg.sampleRate;
      void this.ctx?.close(); // a context is fixed to its sample rate
      this.ctx = null;
    }
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: this.sampleRate });
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async warmup() {
    try { await this.ensureCtx(); } catch { /* resumed on first speak */ }
  }

  /** Begin a turn. */
  async beginUtterance() {
    this.generation++;
    this.closed = false;
    this.inFlight = 0;
    this.playHead = 0;
    this.controller = new AbortController();
    await this.ensureCtx();
  }

  private async enqueue(pcm: Int16Array, gen: number) {
    if (gen !== this.generation || pcm.length === 0) return;
    const ctx = await this.ensureCtx();
    if (gen !== this.generation) return;
    const buf = ctx.createBuffer(1, pcm.length, this.sampleRate);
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
    if (this.closed && this.inFlight <= 0 && this.sources.size === 0) {
      this.onStateChange(false);
      this.pendingDone?.();
      this.pendingDone = null;
    }
  }

  /** Speak a sentence exactly as written, after everything already queued. */
  say(sentence: string, isLast: boolean): Promise<void> {
    const gen = this.generation; // captured now, so a barge-in cancels what is waiting
    const run = this.tail.then(() => this.speakOne(sentence, isLast, gen));
    this.tail = run.then(() => {}, () => {});
    return run;
  }

  private async speakOne(sentence: string, isLast: boolean, gen: number) {
    if (gen !== this.generation) return;
    for (const part of splitForRime(sentence)) {
      if (gen !== this.generation) return;
      this.inFlight++;
      try {
        const res = await fetch('https://users.rime.ai/v1/rime-tts', {
          method: 'POST',
          signal: this.controller?.signal,
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'audio/L16',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: part,
            speaker: this.speaker,
            modelId: this.model,
            lang: this.lang,
            samplingRate: this.sampleRate,
          }),
        });

        if (!res.ok) {
          const body = await res.text().catch(() => '');
          if (res.status === 401 && /subscription|quota|credit/i.test(body)) {
            this.onQuotaError(body.slice(0, 200));
            throw new VoiceQuotaError(body.slice(0, 200));
          }
          const msg = `voice ${res.status}: ${body.slice(0, 160)}`;
          this.onError(msg);
          throw new Error(msg);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('voice: no response body');
        let carry: Uint8Array | null = null;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (gen !== this.generation) { await reader.cancel().catch(() => {}); return; }
          let bytes: Uint8Array = value;
          if (carry) {
            const joined = new Uint8Array(carry.length + value.length);
            joined.set(carry); joined.set(value, carry.length);
            bytes = joined; carry = null;
          }
          const usable = bytes.length - (bytes.length % 2); // keep 16-bit alignment
          if (usable < bytes.length) carry = bytes.subarray(usable);
          if (usable > 0) {
            const aligned = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + usable);
            await this.enqueue(new Int16Array(aligned), gen);
          }
        }
      } catch (e) {
        if (e instanceof VoiceQuotaError) {
          this.inFlight--;
          this.closed = true;
          this.maybeFinish();
          throw e;
        }
        const err = e as Error;
        if (err?.name !== 'AbortError' && !/^voice \d/.test(err?.message ?? '')) {
          this.onError(err?.message ?? 'voice request failed');
        }
      } finally {
        this.inFlight--;
      }
    }
    if (isLast) { this.closed = true; this.maybeFinish(); }
  }

  waitUntilDone(): Promise<void> {
    return new Promise((resolve) => { this.pendingDone = resolve; this.maybeFinish(); });
  }

  /** Hard stop for barge-in: cuts audio and abandons in-flight requests. */
  stop() {
    this.generation++;
    this.closed = true;
    this.inFlight = 0;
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

  /**
   * Confirm the key and voice work, returning a readable problem rather than
   * failing silently mid-session. Returns null when everything is fine.
   */
  async selfTest(): Promise<string | null> {
    try {
      const res = await fetch('https://users.rime.ai/v1/rime-tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'audio/L16',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: 'Hello.', speaker: this.speaker, modelId: this.model,
          lang: this.lang, samplingRate: this.sampleRate,
        }),
      });
      if (res.ok) {
        const bytes = (await res.arrayBuffer()).byteLength;
        return bytes > 1000 ? null : 'the voice service returned no audio';
      }
      const body = (await res.text().catch(() => '')).slice(0, 200);
      if (res.status === 401) {
        return /subscription|quota|credit/i.test(body)
          ? 'voice credits have run out'
          : 'the voice API key was rejected';
      }
      if (/speaker/i.test(body)) return `voice "${this.speaker}" is not available on this engine`;
      return `voice service error ${res.status}: ${body}`;
    } catch (e) {
      return `could not reach the voice service: ${(e as Error).message}`;
    }
  }
}
