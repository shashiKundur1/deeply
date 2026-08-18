import { ENV } from './env';

export interface SttEvents {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;      // finalized chunk (is_final)
  onUtteranceEnd: () => void;           // user stopped talking
  onSpeechStart: () => void;
  onError: (err: string) => void;
}

/**
 * Hinglish is code-mixed, so Hindi sessions use Deepgram's multilingual mode
 * rather than a single-language model: it transcribes Hindi and English in the
 * same utterance, which is how people actually speak here.
 */
const dgParams = (lang: string): URLSearchParams => new URLSearchParams({
  model: lang === 'en' ? 'nova-3' : 'nova-3',
  smart_format: 'true',
  interim_results: 'true',
  vad_events: 'true',
  utterance_end_ms: '1200',
  endpointing: '400',
  language: lang === 'en' ? 'en' : 'multi',
});

/**
 * Live mic -> Deepgram streaming STT.
 * MediaRecorder webm/opus chunks sent straight over the socket (Deepgram auto-detects).
 * Auto-reconnects the socket (reusing the mic stream) if it drops mid-session.
 */
export class LiveStt {
  private ws: WebSocket | null = null;
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private keepalive: number | undefined;
  private closed = false;
  private attempts = 0;

  private ev: SttEvents;
  private lang: string;
  constructor(ev: SttEvents, lang = 'en') { this.ev = ev; this.lang = lang; }

  async start() {
    this.closed = false;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.connect();
    this.keepalive = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
    }, 8000);
  }

  private connect() {
    const stream = this.stream;
    if (!stream || this.closed) return;
    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${dgParams(this.lang)}`, ['token', ENV.DEEPGRAM_API_KEY]);
    this.ws = ws;

    ws.onopen = () => {
      this.attempts = 0; // healthy connection resets backoff
      // fresh MediaRecorder per socket so each stream starts with a webm header
      const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      this.rec = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) ws.send(e.data);
      };
      rec.start(250);
    };

    ws.onmessage = (msg) => {
      try {
        const d = JSON.parse(msg.data as string);
        if (d.type === 'Results') {
          const t: string = d.channel?.alternatives?.[0]?.transcript ?? '';
          if (!t.trim()) return;
          if (d.is_final) this.ev.onFinal(t);
          else this.ev.onInterim(t);
        } else if (d.type === 'UtteranceEnd') {
          this.ev.onUtteranceEnd();
        } else if (d.type === 'SpeechStarted') {
          this.ev.onSpeechStart();
        }
      } catch {
        /* non-json frame */
      }
    };

    ws.onclose = () => {
      try { this.rec?.stop(); } catch { /* already stopped */ }
      this.rec = null;
      if (this.closed) return;
      if (++this.attempts > 5) {
        this.ev.onError('Voice connection failed — tap the mic to retry.');
        this.stop();
        return;
      }
      setTimeout(() => this.connect(), Math.min(800 * 2 ** (this.attempts - 1), 15000));
    };
    ws.onerror = () => {
      if (!this.closed) this.ev.onError('Voice connection hiccup — reconnecting.');
    };
  }

  stop() {
    this.closed = true;
    window.clearInterval(this.keepalive);
    try { this.rec?.stop(); } catch { /* already stopped */ }
    this.rec = null;
    try {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'CloseStream' }));
    } catch { /* best effort */ }
    try { this.ws?.close(); } catch { /* already closed */ }
    this.ws = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
