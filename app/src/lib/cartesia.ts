import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ENV, CARTESIA_VERSION, TTS_MODEL } from './env';

const SAMPLE_RATE = 44100;

async function mintToken(): Promise<string> {
  const url = 'https://api.cartesia.ai/access-token';
  const headers = {
    Authorization: `Bearer ${ENV.CARTESIA_API_KEY}`,
    'Cartesia-Version': CARTESIA_VERSION,
    'Content-Type': 'application/json',
  };
  const data = { grants: { tts: true }, expires_in: 3600 };
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({ method: 'POST', url, headers, data });
    if (r.status >= 300) throw new Error(`cartesia token ${r.status}`);
    return (r.data as { token: string }).token;
  }
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(data) });
  if (!r.ok) throw new Error(`cartesia token ${r.status}`);
  return (await r.json()).token;
}

/**
 * Streaming TTS with sentence-level continuation on one Cartesia context,
 * scheduled gapless via Web Audio. stop() cuts audio instantly (barge-in).
 */
export class Speaker {
  private ctx: AudioContext | null = null;
  private ws: WebSocket | null = null;
  private wsConnecting: Promise<WebSocket> | null = null;
  private playHead = 0;
  private contextId = '';
  private generation = 0; // bump to invalidate stale audio
  private sources = new Set<AudioBufferSourceNode>();
  private pendingDone: (() => void) | null = null;
  private chunksInFlight = 0;
  private streamClosed = false;

  onStateChange: (speaking: boolean) => void = () => {};

  private voiceId: string;
  constructor(voiceId: string) { this.voiceId = voiceId; }

  setVoice(id: string) {
    this.voiceId = id;
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  private async ensureWs(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return this.ws;
    if (this.wsConnecting) return this.wsConnecting;
    this.wsConnecting = (async () => {
      const token = await mintToken();
      const u = new URL('wss://api.cartesia.ai/tts/websocket');
      u.searchParams.set('cartesia_version', CARTESIA_VERSION);
      u.searchParams.set('access_token', token);
      const ws = new WebSocket(u.toString());
      this.ws = ws;
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error('cartesia ws error'));
      });
      ws.onmessage = (e) => this.handleMessage(e);
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.streamClosed = true;
          this.maybeFinish();
        }
      };
      return ws;
    })();
    try {
      return await this.wsConnecting;
    } finally {
      this.wsConnecting = null;
    }
  }

  private handleMessage(e: MessageEvent) {
    let m: { type: string; data?: string; context_id?: string };
    try {
      m = JSON.parse(e.data as string);
    } catch {
      return;
    }
    if (m.context_id !== undefined && m.context_id !== this.contextId) return; // stale context after barge-in
    if (m.type === 'chunk' && m.data) {
      this.chunksInFlight++;
      this.playChunk(m.data, this.generation).catch(() => this.chunkEnded());
    } else if (m.type === 'done') {
      this.streamClosed = true;
      this.maybeFinish();
    } else if (m.type === 'error') {
      this.streamClosed = true;
      this.maybeFinish();
    }
  }

  private async playChunk(b64: string, gen: number) {
    const ctx = await this.ensureCtx();
    if (gen !== this.generation) return;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const f32 = new Float32Array(bytes.buffer);
    if (f32.length === 0) { this.chunkEnded(); return; }
    const buf = ctx.createBuffer(1, f32.length, SAMPLE_RATE);
    buf.getChannelData(0).set(f32);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    if (this.playHead < now + 0.04) this.playHead = now + 0.04;
    src.start(this.playHead);
    this.playHead += buf.duration;
    this.sources.add(src);
    this.onStateChange(true);
    src.onended = () => {
      this.sources.delete(src);
      this.chunkEnded();
    };
  }

  private chunkEnded() {
    this.chunksInFlight--;
    this.maybeFinish();
  }

  private maybeFinish() {
    if (this.streamClosed && this.chunksInFlight <= 0 && this.sources.size === 0) {
      this.onStateChange(false);
      this.pendingDone?.();
      this.pendingDone = null;
    }
  }

  /** Pre-mint token and open the socket so the first utterance has ~100ms TTFB. */
  async warmup() {
    try { await this.ensureWs(); } catch { /* lazily retried on first say() */ }
  }

  /** Begin a new utterance (one assistant turn = one context). */
  async beginUtterance() {
    this.generation++;
    this.contextId = `c${Date.now().toString(36)}${this.generation}`;
    this.streamClosed = false;
    this.chunksInFlight = 0;
    this.playHead = 0;
    await this.ensureCtx();
    await this.ensureWs();
  }

  /** Stream one sentence into the current context. */
  async say(sentence: string, isLast: boolean) {
    const gen = this.generation;
    const contextId = this.contextId;
    const ws = await this.ensureWs();
    if (gen !== this.generation || !contextId) return; // barged in while connecting
    ws.send(
      JSON.stringify({
        model_id: TTS_MODEL,
        transcript: sentence.endsWith(' ') ? sentence : sentence + ' ',
        voice: { mode: 'id', id: this.voiceId },
        output_format: { container: 'raw', encoding: 'pcm_f32le', sample_rate: SAMPLE_RATE },
        language: 'en',
        context_id: contextId,
        continue: !isLast,
      }),
    );
  }

  /** Resolves when all audio for the current utterance has finished playing. */
  waitUntilDone(): Promise<void> {
    return new Promise((resolve) => {
      this.pendingDone = resolve;
      this.maybeFinish();
    });
  }

  /** Hard-stop everything now (barge-in). */
  stop() {
    this.generation++;
    this.contextId = '';
    this.streamClosed = true;
    this.chunksInFlight = 0;
    this.sources.forEach((s) => {
      try { s.stop(); } catch { /* already stopped */ }
    });
    this.sources.clear();
    this.playHead = 0;
    this.onStateChange(false);
    this.pendingDone?.();
    this.pendingDone = null;
  }

  destroy() {
    this.stop();
    try { this.ws?.close(); } catch { /* fine */ }
    this.ws = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}

/** Split streamed text into speakable sentences. */
export function* sentenceChunks(buffer: { text: string }, flush = false): Generator<string> {
  for (;;) {
    const m = buffer.text.match(/^[\s\S]*?(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|vs|etc|e\.g|i\.e))[.!?…]+(?=\s|$)/);
    if (!m) break;
    if (/[\p{L}\p{N}]/u.test(m[0])) yield m[0].trim(); // skip bare punctuation, but always consume
    buffer.text = buffer.text.slice(m[0].length);
  }
  if (flush) {
    const rest = buffer.text.trim();
    if (/[\p{L}\p{N}]/u.test(rest)) yield rest;
    buffer.text = '';
  }
}
