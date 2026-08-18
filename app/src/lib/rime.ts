/**
 * Rime TTS speaker.
 *
 * Rime's WebSocket API needs an Authorization header, which a WebView cannot set,
 * so this uses the HTTP endpoint and reads the response body incrementally. Audio
 * comes back as headerless 16-bit LE PCM (audio/L16), which feeds straight into
 * Web Audio with no decode step, so latency stays close to the socket path.
 *
 * Implements the same SpeakPort the engine consumes, so Rime and Cartesia are
 * interchangeable at runtime.
 */
import { ENV, RIME_MODEL, RIME_SPEAKER } from './env';
import type { Delivery } from './prosody';

const SAMPLE_RATE = 22050;
const MAX_CHARS = 1000; // Rime's per-request limit

/** Rime's speedAlpha is inverted: below 1.0 is faster, above 1.0 is slower. */
const toSpeedAlpha = (speed: number): number => {
  const alpha = 1 / (speed || 1);
  return Math.min(2.5, Math.max(0.4, Number(alpha.toFixed(3))));
};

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
      // a single sentence longer than the limit gets hard-split on the last space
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

export class RimeSpeaker {
  private ctx: AudioContext | null = null;
  private voiceId: string;
  private playHead = 0;
  private generation = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private inFlight = 0;
  private closed = true;
  private pendingDone: (() => void) | null = null;
  private controller: AbortController | null = null;
  private speed = 1;

  onStateChange: (speaking: boolean) => void = () => {};
  /** Fired when Rime reports a billing/quota problem so the app can fall back. */
  onQuotaError: (detail: string) => void = () => {};

  constructor(voiceId?: string) {
    this.voiceId = voiceId || RIME_SPEAKER;
  }

  setVoice(id: string) {
    if (id) this.voiceId = id;
  }

  /** Applied to every subsequent utterance until changed. */
  setDelivery(d: Pick<Delivery, 'speed'>) {
    this.speed = d.speed || 1;
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async warmup() {
    try { await this.ensureCtx(); } catch { /* resumed on first speak */ }
  }

  async beginUtterance() {
    this.generation++;
    this.closed = false;
    this.inFlight = 0;
    this.playHead = 0;
    this.controller = new AbortController();
    await this.ensureCtx();
  }

  /** Schedule one PCM block immediately after whatever is already queued. */
  private async enqueue(pcm: Int16Array, gen: number) {
    if (gen !== this.generation || pcm.length === 0) return;
    const ctx = await this.ensureCtx();
    if (gen !== this.generation) return;
    const buf = ctx.createBuffer(1, pcm.length, SAMPLE_RATE);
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

  /** Stream one sentence. `isLast` closes the utterance. */
  async say(sentence: string, isLast: boolean) {
    const gen = this.generation;
    const parts = splitForRime(sentence);
    for (const part of parts) {
      if (gen !== this.generation) return;
      this.inFlight++;
      try {
        const res = await fetch('https://users.rime.ai/v1/rime-tts', {
          method: 'POST',
          signal: this.controller?.signal,
          headers: {
            Authorization: `Bearer ${ENV.RIME_API_KEY}`,
            Accept: 'audio/L16',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: part,
            speaker: this.voiceId,
            modelId: RIME_MODEL,
            lang: 'eng',
            samplingRate: SAMPLE_RATE,
            speedAlpha: toSpeedAlpha(this.speed),
            pauseBetweenBrackets: true,
            phonemizeBetweenBrackets: true,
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

        // read incrementally so audio starts before the whole clip arrives
        const reader = res.body?.getReader();
        if (!reader) throw new Error('rime: no body');
        let carry: Uint8Array | null = null;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (gen !== this.generation) { await reader.cancel().catch(() => {}); return; }
          let bytes = value;
          if (carry) { const j = new Uint8Array(carry.length + value.length); j.set(carry); j.set(value, carry.length); bytes = j; carry = null; }
          const usable = bytes.length - (bytes.length % 2); // keep 16-bit alignment
          if (usable < bytes.length) carry = bytes.subarray(usable);
          if (usable > 0) {
            const aligned = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + usable);
            await this.enqueue(new Int16Array(aligned), gen);
          }
        }
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError' && !(e instanceof RimeQuotaError)) {
          // a failed sentence should not kill the turn
        }
        if (e instanceof RimeQuotaError) { this.inFlight--; this.closed = true; this.maybeFinish(); throw e; }
      } finally {
        this.inFlight--;
      }
    }
    if (isLast) { this.closed = true; this.maybeFinish(); }
  }

  waitUntilDone(): Promise<void> {
    return new Promise((resolve) => { this.pendingDone = resolve; this.maybeFinish(); });
  }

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
