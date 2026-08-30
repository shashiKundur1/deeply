/**
 * LiveVoice: Dr. Elena over Gemini's Live API.
 *
 * One socket carries her reply and its audio together, and the microphone goes
 * straight down the same socket, so the model is already listening while the
 * client is still speaking. Nothing is transcribed to text and relayed: the wait
 * is only ever for the beginning of her answer, never the end of it, and she
 * hears the pauses and the shake in a voice rather than a flattened sentence.
 *
 * Measured against the live service on 30 Aug 2026: first audio lands about
 * 1.16s after the client stops talking, and stays there whether she answers for
 * ten seconds or ten minutes.
 *
 * Tone is not directed from here. The native audio model varies its own delivery
 * from the words it is saying, which is why nothing in this file describes how
 * she should sound.
 */
import { ENV } from './env';

const WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const LIVE_MODEL = 'gemini-3.1-flash-live-preview';
const MIC_RATE = 16000; // the Live API takes 16 kHz PCM in and returns 24 kHz out
const RATE = 24000;
/** Audio is cushioned by this much before playing, so jitter is not heard as a gap. */
const PREBUFFER = 0.18;

/**
 * How long a pause has to last before the server calls the client's turn over.
 *
 * Measured on 30 Aug 2026 by streaming one real sentence containing a natural
 * 700ms mid-thought pause: at 320ms the server carved it into THREE turns, so
 * Elena answered half a sentence and was then interrupted by the other half. At
 * 600ms and at 800ms it stayed a single turn. 600ms is the lower of the two that
 * holds, and answers ~276ms sooner than the 800ms server default.
 * Google's own guidance is 500-800ms for the same reason.
 */
const SILENCE_MS = 600;

/** Voices that suit a warm, unhurried counselor. */
export const LIVE_VOICES = [
  { id: 'Sulafat', name: 'Warm' },
  { id: 'Vindemiatrix', name: 'Gentle' },
  { id: 'Achernar', name: 'Soft' },
  { id: 'Gacrux', name: 'Mature and steady' },
  { id: 'Callirrhoe', name: 'Easy-going' },
  { id: 'Despina', name: 'Smooth' },
];
export const isLiveVoice = (v: string): boolean => LIVE_VOICES.some((g) => g.id === v);

/**
 * What she can do besides talk.
 *
 * `run_practice` is the important one. A language model cannot count seconds, so
 * asking her to time a breathing exercise out loud produces four seconds that are
 * really two or seven. Instead she calls this, the app runs a real clock with the
 * real breathing orb, and she talks over the top of it.
 */
const TOOLS = {
  functionDeclarations: [
    {
      name: 'end_session',
      description:
        'Close the session. Call this only after you have already said a real goodbye in this same turn: '
        + 'a short summary of what you heard, the one thing to try if you offered one, and a warm sign-off. '
        + 'Never call it mid-conversation, and never ask permission to end and then wait.',
      parameters: { type: 'OBJECT', properties: {} },
    },
    {
      name: 'run_practice',
      description:
        'Run one of the app\'s guided exercises right now, live, while you stay on the call. The app shows the '
        + 'visual and keeps the real clock; you talk the client through it in your own voice over the top. '
        + 'Use this the moment an exercise would actually help — a client who is escalating, someone who cannot '
        + 'find words, a body that needs settling before the conversation can go anywhere. Say what you are about '
        + 'to do in one short sentence first, then call this, then guide them through it warmly, and stay quiet '
        + 'during the parts that are meant to be quiet. NEVER count seconds yourself; the app does the counting.',
      parameters: {
        type: 'OBJECT',
        properties: {
          activity_id: { type: 'STRING', description: 'The id of the exercise, from the list you were given.' },
          reason: { type: 'STRING', description: 'One short line, in your words, on why this one right now.' },
        },
        required: ['activity_id'],
      },
    },
  ],
};

function decodePcm(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const usable = bytes.length - (bytes.length % 2);
  return new Int16Array(bytes.buffer.slice(0, usable));
}

export class LiveVoice {
  private apiKey: string;
  private voice: string;
  private ws: WebSocket | null = null;
  private ready: Promise<void> | null = null;
  private systemPrompt = '';
  /** Handed back by the server; lets a dropped socket resume with its history intact. */
  private resumeHandle: string | null = null;

  private ctx: AudioContext | null = null;
  /**
   * Everything she says runs through here on the way out, so the screen can react
   * to her actual voice rather than to a timer pretending to be one.
   */
  private outBus: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuf: Uint8Array<ArrayBuffer> | null = null;
  /** Loudness of the microphone right now, 0-1. Smoothed, for drawing. */
  private micLevel = 0;
  private playHead = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private generation = 0;
  private speaking = false;
  /**
   * Whether audio arriving now belongs to a turn we still want to hear.
   *
   * Two different things close this gate and they must not be confused, which is
   * the bug this replaced. When WE cut her off, the server has not noticed yet and
   * keeps streaming the abandoned answer, so the gate stays shut until the server
   * confirms with `interrupted`. When the SERVER reports `interrupted` on its own,
   * it has already discarded that generation, so whatever comes next is the new
   * answer and the gate must reopen at once. Previously it only ever reopened on
   * the typed path, so one spoken interruption left her permanently mute.
   */
  private accepting = false;
  private awaitingInterrupt = false;
  private turnActive = false;
  /** How often audio ran dry mid-answer. Useful when the gaps are being chased. */
  underruns = 0;

  private micCtx: AudioContext | null = null;
  private micNode: ScriptProcessorNode | null = null;
  private micStream: MediaStream | null = null;
  private micMuted = false;
  private heardSoFar = '';
  private repliedSoFar = '';

  private turnDone: (() => void) | null = null;
  private closedByUs = false;
  private retries = 0;

  /** Transcript of what she is saying, as it is spoken. */
  onText: (delta: string) => void = () => {};
  /** Transcript of what the client is saying, as they say it. Drives live learning. */
  onUserText: (delta: string) => void = () => {};
  /** The client started talking, so she should be silenced. */
  onUserSpoke: () => void = () => {};
  /** A complete back-and-forth, once she has finished answering. */
  onExchange: (said: string, reply: string) => void = () => {};
  onStateChange: (speaking: boolean) => void = () => {};
  onEndSession: () => void = () => {};
  /** She asked for a guided exercise to be run live. */
  onPractice: (activityId: string, reason: string) => void = () => {};
  onError: (message: string) => void = () => {};
  onQuotaError: (detail: string) => void = () => {};

  constructor(opts: { apiKey?: string; speaker?: string }) {
    this.apiKey = opts.apiKey || ENV.GEMINI_API_KEY;
    this.voice = isLiveVoice(opts.speaker ?? '') ? (opts.speaker as string) : LIVE_VOICES[0].id;
  }

  setVoice(v: string) {
    if (isLiveVoice(v) && v !== this.voice) {
      this.voice = v;
      this.reset(); // the voice is fixed at setup, so the socket has to be remade
    }
  }

  /** The persona, memories and history. Sent when the socket opens. */
  setSystemPrompt(prompt: string) {
    this.systemPrompt = prompt;
  }

  /**
   * Put a changed system prompt into effect: something material was learned and she
   * should know it for the next thing she says.
   *
   * The Live API fixes the system instruction at setup, so this remakes the socket.
   * That costs about 400ms of connect, which is why it is only ever called between
   * turns and never while she is mid-answer. The conversation itself is not lost:
   * the server's resumption handle carries the history across.
   */
  async refreshContext(prompt: string): Promise<void> {
    if (prompt === this.systemPrompt) return;
    this.systemPrompt = prompt;
    if (this.turnActive || this.speaking) return; // never mid-turn
    this.reset();
    await this.connect().catch(() => {});
  }

  private async ensureCtx(): Promise<AudioContext> {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: RATE });
      this.outBus = null;
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (!this.outBus) {
      this.outBus = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.75;
      this.levelBuf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.outBus.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /**
   * How loud each side is right now, 0-1. Read every frame by the session screen.
   * Cheap by design: one analyser read and one already-computed number.
   */
  levels(): { mic: number; out: number } {
    let out = 0;
    if (this.analyser && this.levelBuf) {
      this.analyser.getByteFrequencyData(this.levelBuf);
      // the low half carries a voice; the top half is mostly hiss
      const n = Math.floor(this.levelBuf.length * 0.55);
      let sum = 0;
      for (let i = 0; i < n; i++) sum += this.levelBuf[i];
      out = Math.min(1, sum / n / 140);
    }
    return { mic: this.micLevel, out };
  }

  /** Open the socket ahead of the first question so its cost is not felt mid-conversation. */
  async warmup() {
    try {
      await this.ensureCtx();
      await this.connect();
    } catch { /* retried on first ask */ }
  }

  private connect(): Promise<void> {
    if (this.ready && this.ws && this.ws.readyState <= WebSocket.OPEN) return this.ready;
    this.closedByUs = false;

    this.ready = new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(`${WS_URL}?key=${this.apiKey}`);
      this.ws = ws;

      const fail = (msg: string) => {
        if (settled) return;
        settled = true;
        this.ready = null;
        reject(new Error(msg));
      };

      const timer = setTimeout(() => { try { ws.close(); } catch { /* already gone */ } fail('voice connection timed out'); }, 20000);

      ws.onopen = () => {
        ws.send(JSON.stringify({
          setup: {
            model: `models/${LIVE_MODEL}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } },
              // 3.1-live takes a level, not a budget. `minimal` is both the default
              // and the fastest; a counselor's warmth does not come from deliberation
              // and every step above this is paid for before the first word.
              thinkingConfig: { thinkingLevel: 'minimal' },
              // She decides how long an answer is, not the transport. At 65k tokens
              // this is hours of speech, so a turn is only ever as long as she means
              // it to be. (The text path can still hit a ceiling on a very long
              // written answer and carries on by itself; see gemini.ts.)
              maxOutputTokens: 65536,
            },
            systemInstruction: { parts: [{ text: this.systemPrompt || 'You are a warm, experienced counselor.' }] },
            outputAudioTranscription: {},
            inputAudioTranscription: {},
            realtimeInputConfig: {
              automaticActivityDetection: {
                disabled: false,
                prefixPaddingMs: 20,
                silenceDurationMs: SILENCE_MS,
                startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
                endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
              },
            },
            // A session is otherwise cut off at 15 minutes. Hour-long sessions are
            // the point of this app, so old turns are compacted instead of dropped.
            contextWindowCompression: { slidingWindow: {} },
            // Lets a dropped socket come back with the conversation intact.
            sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
            tools: [TOOLS],
          },
        }));
      };

      ws.onmessage = (ev) => { void this.handle(ev, () => { clearTimeout(timer); settled = true; this.retries = 0; resolve(); }); };
      ws.onerror = () => { clearTimeout(timer); fail('could not reach the voice service'); };
      ws.onclose = (e) => {
        clearTimeout(timer);
        this.ready = null;
        this.ws = null;
        if (e.code === 1008 || /quota|exhaust/i.test(e.reason ?? '')) this.onQuotaError(e.reason || 'quota');
        fail(e.reason || 'voice connection closed');
        // a dropped socket mid-session should not end the conversation
        if (!this.closedByUs && this.retries < 3) {
          this.retries++;
          setTimeout(() => { void this.connect().catch(() => {}); }, 400 * this.retries);
        }
        this.finishTurn();
      };
    });
    return this.ready;
  }

  private async handle(ev: MessageEvent, onReady: () => void) {
    let msg: Record<string, unknown>;
    try {
      const raw = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
      msg = JSON.parse(raw);
    } catch { return; }

    if (msg.setupComplete) { onReady(); return; }

    // Keep the newest resumption handle so a drop can be recovered from.
    const resume = msg.sessionResumptionUpdate as { newHandle?: string; resumable?: boolean } | undefined;
    if (resume?.newHandle) this.resumeHandle = resume.newHandle;

    // The server is about to close this socket. Reconnect now, with the handle, so
    // the changeover happens before anyone notices.
    if (msg.goAway) { this.ready = null; void this.connect().catch(() => {}); }

    const server = msg.serverContent as Record<string, unknown> | undefined;

    const calls = (msg.toolCall as { functionCalls?: { name: string; id?: string; args?: Record<string, unknown> }[] } | undefined)?.functionCalls ?? [];
    for (const c of calls) {
      this.ws?.send(JSON.stringify({
        toolResponse: { functionResponses: [{ id: c.id, name: c.name, response: { ok: true } }] },
      }));
      if (c.name === 'end_session') this.onEndSession();
      if (c.name === 'run_practice') {
        this.onPractice(String(c.args?.activity_id ?? ''), String(c.args?.reason ?? ''));
      }
    }

    if (server?.interrupted) {
      this.stopAudio(); // drop the abandoned answer
      this.onUserSpoke();
      // The server raised this itself, so it has already discarded that generation:
      // anything arriving from here belongs to the new answer and must be heard.
      // (When we cut her off first, `awaitingInterrupt` marks that we are waiting
      // for exactly this message before trusting audio again.)
      this.awaitingInterrupt = false;
      this.accepting = true;
    }

    const parts = ((server?.modelTurn as { parts?: unknown[] } | undefined)?.parts ?? []) as {
      inlineData?: { data?: string };
    }[];
    const gen = this.generation;
    for (const p of parts) {
      if (p.inlineData?.data && this.accepting) await this.schedule(decodePcm(p.inlineData.data), gen);
    }

    const t = (server?.outputTranscription as { text?: string } | undefined)?.text;
    if (t) { this.repliedSoFar += t; this.onText(t); }
    const u = (server?.inputTranscription as { text?: string } | undefined)?.text;
    if (u) { this.heardSoFar += u; this.onUserText(u); }

    // Only turnComplete means she is done. generationComplete fires much earlier,
    // while the server is still streaming her audio.
    if (server?.turnComplete) {
      this.turnActive = false;
      const said = this.heardSoFar.trim();
      const reply = this.repliedSoFar.trim();
      this.heardSoFar = '';
      this.repliedSoFar = '';
      if (said || reply) this.onExchange(said, reply);
      this.finishTurn();
    }
  }

  private async schedule(pcm: Int16Array, gen: number) {
    if (gen !== this.generation || !this.accepting || pcm.length === 0) return;
    const ctx = await this.ensureCtx();
    if (gen !== this.generation) return;
    const buf = ctx.createBuffer(1, pcm.length, RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outBus ?? ctx.destination);
    const now = ctx.currentTime;
    // Falling behind means the next chunk has not arrived in time. Restarting at
    // `now` would make that audible as a stutter every time, so re-cushion instead.
    if (this.playHead < now + 0.02) { this.playHead = now + PREBUFFER; this.underruns++; }
    src.start(this.playHead);
    this.playHead += buf.duration;
    this.sources.add(src);
    if (!this.speaking) { this.speaking = true; this.onStateChange(true); }
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0 && this.speaking) { this.speaking = false; this.onStateChange(false); }
    };
  }

  private finishTurn() {
    this.turnDone?.();
    this.turnDone = null;
  }

  /**
   * Put something to her in words and let her answer. Resolves when she has
   * finished generating, which is well before the audio has finished playing.
   *
   * Ongoing turns go as `realtimeInput.text`, not `clientContent`. Google's guidance
   * for this model is that `clientContent` is for seeding initial history only, and
   * a warm-socket measurement on 30 Aug 2026 put second-turn first-audio at 1026ms
   * this way against 1428ms the other.
   */
  async ask(text: string, context?: string): Promise<void> {
    await this.connect();
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('voice is not connected');

    await this.ensureCtx();
    this.generation++;
    if (this.turnActive) {
      // she is still answering: wait for the server to confirm it dropped that turn
      this.awaitingInterrupt = true;
      this.accepting = false;
      setTimeout(() => {
        if (this.awaitingInterrupt) { this.awaitingInterrupt = false; this.accepting = true; }
      }, 2000);
    } else {
      this.accepting = true;
    }
    this.turnActive = true;
    this.heardSoFar = '';
    this.repliedSoFar = '';

    const body = context ? `${context}\n\n${text}` : text;
    ws.send(JSON.stringify({ realtimeInput: { text: body } }));

    await new Promise<void>((resolve) => {
      this.turnDone = resolve;
      setTimeout(() => { if (this.turnDone === resolve) this.finishTurn(); }, 15 * 60000);
    });
  }

  /**
   * Send the microphone straight down the same socket.
   *
   * This is what removes the wait after the client stops talking. Transcribing
   * speech to text first, then sending that text, means waiting for a recogniser to
   * decide the sentence is finished before anything can begin. Here the audio is
   * already there as they speak, the server decides the turn ended, and she starts
   * answering the moment they stop, the way a person in the room would.
   */
  async listen(stream: MediaStream) {
    await this.connect();
    const ctx = await this.ensureCtx();
    this.micStream = stream;
    this.micCtx = new AudioContext({ sampleRate: MIC_RATE });
    void ctx;
    // audio she has not heard yet is fine to send once the gate is open
    this.accepting = true;

    const src = this.micCtx.createMediaStreamSource(stream);
    // ScriptProcessor is deprecated but is the one path available in every WebView
    // this ships to; an AudioWorklet needs a separate module file it cannot load.
    const node = this.micCtx.createScriptProcessor(2048, 1, 1);
    this.micNode = node;

    node.onaudioprocess = (e) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.micMuted) return;
      const input = e.inputBuffer.getChannelData(0);
      const pcm = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const v = Math.max(-1, Math.min(1, input[i]));
        pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      // running loudness, so the ring can breathe with his voice
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      this.micLevel = this.micLevel * 0.72 + Math.min(1, rms * 5.5) * 0.28;

      const bytes = new Uint8Array(pcm.buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      this.ws.send(JSON.stringify({
        realtimeInput: { audio: { data: btoa(bin), mimeType: `audio/pcm;rate=${MIC_RATE}` } },
      }));
    };
    src.connect(node);
    node.connect(this.micCtx.destination); // required for the callback to fire
  }

  /** Stop sending audio without tearing the socket down. */
  setMuted(muted: boolean) {
    this.micMuted = muted;
  }

  stopListening() {
    this.micLevel = 0;
    try { this.micNode?.disconnect(); } catch { /* already gone */ }
    this.micNode = null;
    void this.micCtx?.close();
    this.micCtx = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
  }

  /** Everything currently queued stops immediately: barge-in. */
  private stopAudio() {
    this.generation++;
    this.accepting = false;
    this.sources.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } });
    this.sources.clear();
    this.playHead = 0;
    if (this.speaking) { this.speaking = false; this.onStateChange(false); }
  }

  /**
   * The client started talking over her, and we noticed before the server did.
   * The gate stays shut until the server confirms with `interrupted`, because until
   * then it is still streaming the answer we just abandoned.
   */
  interrupt() {
    this.stopAudio();
    this.awaitingInterrupt = true;
    setTimeout(() => {
      if (this.awaitingInterrupt) { this.awaitingInterrupt = false; this.accepting = true; }
    }, 2000);
    this.finishTurn();
  }

  /** Wait for the audio itself to drain. */
  waitUntilQuiet(): Promise<void> {
    return new Promise((resolve) => {
      const tick = () => (this.sources.size === 0 ? resolve() : setTimeout(tick, 120));
      tick();
    });
  }

  private reset() {
    this.closedByUs = true;
    try { this.ws?.close(); } catch { /* already gone */ }
    this.ws = null;
    this.ready = null;
  }

  destroy() {
    this.stopListening();
    this.stopAudio();
    this.reset();
    this.resumeHandle = null;
    void this.ctx?.close();
    this.ctx = null;
    this.outBus = null;
    this.analyser = null;
  }

  /** Confirm the key, the model and the voice all work, in plain words. */
  async selfTest(): Promise<string | null> {
    try {
      await this.connect();
      return null;
    } catch (e) {
      const m = (e as Error).message ?? 'unknown';
      if (/quota|exhaust/i.test(m)) return 'Gemini voice quota has run out for now';
      if (/key|401|403/i.test(m)) return 'the Gemini API key was rejected';
      return `voice unavailable: ${m}`;
    }
  }
}
