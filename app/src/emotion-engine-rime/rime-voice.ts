/**
 * RimeVoice: speaks shaped text through Rime, straight into Web Audio.
 *
 * Rime's WebSocket API requires an Authorization header, which a browser or
 * WebView cannot set, so this uses the HTTP endpoint and reads the response body
 * incrementally. Audio arrives as headerless 16-bit LE PCM (audio/L16), which
 * feeds into an AudioBuffer with no decode step.
 *
 * Self-contained: the only imports are this module's own emotion map and shaper.
 */
import { EMOTION_MAP, type Register } from './emotion-map';
import { shapeSentence, shapeWithSpec, contentWords, pickRegister, applyPronunciations, type Delivery } from './shaper';
import { parseTags, hasTags, type TagTable } from './tags';
import { TAG_TABLE } from './tag-table';

const DEFAULT_SAMPLE_RATE = 22050;
const MAX_CHARS = 1000; // Rime's per-request limit

/** Rime's speedAlpha is inverted: below 1.0 is faster, above 1.0 is slower. */
export const toSpeedAlpha = (speed: number): number =>
  Math.min(2.5, Math.max(0.4, Number((1 / (speed || 1)).toFixed(3))));

export class RimeQuotaError extends Error {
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

export interface RimeVoiceOptions {
  apiKey: string;
  speaker?: string;
  /** mistv2 is the only model exposing pause and phoneme control. */
  model?: string;
  sampleRate?: number;
  /** Respell clinical terms and names the engine commonly mangles. */
  usePronunciations?: boolean;
}

export class RimeVoice {
  private opts: Required<RimeVoiceOptions>;
  private ctx: AudioContext | null = null;
  private playHead = 0;
  private generation = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private inFlight = 0;
  private closed = true;
  private pendingDone: (() => void) | null = null;
  private controller: AbortController | null = null;

  private register: Register = 'steady';
  private clientWords = new Set<string>();
  private listener: string | undefined;
  private sentenceIndex = 0;
  private echoBudget = { left: 2 };

  onStateChange: (speaking: boolean) => void = () => {};
  /** Fired when Rime reports a billing or quota problem, so the app can fall back. */
  onQuotaError: (detail: string) => void = () => {};
  /** Fired with any tags the engine could not honestly perform. */
  onUnsupportedTags: (tags: string[]) => void = () => {};

  constructor(options: RimeVoiceOptions) {
    this.opts = {
      speaker: 'cove',
      model: 'mistv2',
      sampleRate: DEFAULT_SAMPLE_RATE,
      usePronunciations: true,
      ...options,
    };
  }

  setVoice(speaker: string) {
    if (speaker) this.opts.speaker = speaker;
  }

  setApiKey(key: string) {
    if (key) this.opts.apiKey = key;
  }

  /** The listener's name, given a beat before it when addressed mid-sentence. */
  setListener(name?: string) {
    this.listener = name || undefined;
  }

  /**
   * Give the engine the speaker's last words before a turn. This selects the
   * emotional register the whole turn is delivered in. Pass 'crisis' to force
   * the firm register deterministically.
   */
  setContext(clientText: string) {
    this.register = clientText === 'crisis' ? 'firm' : pickRegister(clientText);
    this.clientWords = clientText === 'crisis' ? new Set() : contentWords(clientText);
    this.sentenceIndex = 0;
    this.echoBudget = { left: 2 };
  }

  /** Override the register directly. */
  setRegister(r: Register) {
    this.register = r;
  }

  currentRegister(): Register {
    return this.register;
  }

  /** How the current register sounds, and why. */
  describeRegister(): string {
    return EMOTION_MAP[this.register].why;
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: this.opts.sampleRate });
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async warmup() {
    try { await this.ensureCtx(); } catch { /* resumed on first speak */ }
  }

  async begin() {
    this.sentenceIndex = 0;
    this.echoBudget = { left: 2 };
    this.generation++;
    this.closed = false;
    this.inFlight = 0;
    this.playHead = 0;
    this.controller = new AbortController();
    await this.ensureCtx();
  }

  /** Alias so this drops into ports that expect beginUtterance(). */
  beginUtterance() { return this.begin(); }

  /**
   * Speak text containing inline emotion tags:
   *   "[sad] I carried it alone. [hopeful] Today felt lighter."
   * Each tagged span is spoken in its own emotional style. Unknown and
   * unsupported tags are reported rather than silently dropped.
   */
  async sayTagged(text: string, isLast: boolean, table: TagTable = TAG_TABLE) {
    if (!hasTags(text)) return this.say(text, isLast);
    const { spans, unsupported } = parseTags(text, table, this.register);
    if (unsupported.length) this.onUnsupportedTags(unsupported);
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i];
      const gen = this.generation;
      if (gen !== this.generation) return;
      const source = this.opts.usePronunciations ? applyPronunciations(span.text) : span.text;
      const delivery = shapeWithSpec(source, span.spec, {
        clientWords: this.clientWords,
        name: this.listener,
        echoBudget: this.echoBudget,
      });
      await this.speakDelivery(delivery, isLast && i === spans.length - 1);
    }
  }

  private async enqueue(pcm: Int16Array, gen: number) {
    if (gen !== this.generation || pcm.length === 0) return;
    const ctx = await this.ensureCtx();
    if (gen !== this.generation) return;
    const buf = ctx.createBuffer(1, pcm.length, this.opts.sampleRate);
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

  /** Shape a sentence in the current register and speak it. */
  async say(sentence: string, isLast: boolean) {
    const source = this.opts.usePronunciations ? applyPronunciations(sentence) : sentence;
    const delivery: Delivery = shapeSentence(source, this.register, this.sentenceIndex === 0, {
      clientWords: this.clientWords,
      name: this.listener,
      echoBudget: this.echoBudget,
    });
    this.sentenceIndex++;
    return this.speakDelivery(delivery, isLast);
  }

  /** Send an already-shaped delivery to Rime and stream its audio. */
  private async speakDelivery(delivery: Delivery, isLast: boolean) {
    const gen = this.generation;
    for (const part of splitForRime(delivery.text)) {
      if (gen !== this.generation) return;
      this.inFlight++;
      try {
        const res = await fetch('https://users.rime.ai/v1/rime-tts', {
          method: 'POST',
          signal: this.controller?.signal,
          headers: {
            Authorization: `Bearer ${this.opts.apiKey}`,
            Accept: 'audio/L16',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: part,
            speaker: this.opts.speaker,
            modelId: this.opts.model,
            lang: 'eng',
            samplingRate: this.opts.sampleRate,
            speedAlpha: toSpeedAlpha(delivery.speed),
            pauseBetweenBrackets: true,
            phonemizeBetweenBrackets: true,
            ...(delivery.speedAlphas.length
              ? { inlineSpeedAlpha: delivery.speedAlphas.map((a) => toSpeedAlpha(1 / a)).join(',') }
              : {}),
          }),
        });

        if (!res.ok) {
          const body = await res.text().catch(() => '');
          if (res.status === 401 && /subscription|quota|credit/i.test(body)) {
            this.onQuotaError(body.slice(0, 200));
            throw new RimeQuotaError(body.slice(0, 200));
          }
          throw new Error(`rime ${res.status}: ${body.slice(0, 120)}`);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('rime: no response body');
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
        if (e instanceof RimeQuotaError) {
          this.inFlight--;
          this.closed = true;
          this.maybeFinish();
          throw e;
        }
        // a failed sentence must not kill the whole turn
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
}
