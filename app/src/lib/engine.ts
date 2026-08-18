/**
 * SessionEngine — the conversation pipeline, framework-free.
 * All IO is injected (LLM, TTS, memory, persistence, events), so the entire
 * turn state machine is testable headlessly in node with fake adapters.
 *
 * States: idle -> listening -> thinking -> speaking -> listening ...
 * Inputs: userText / sttInterim / sttFinal / sttUtteranceEnd / bargeIn / end
 */
import type { Session } from './types';

export type TalkState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface SpeakPort {
  warmup(): Promise<void> | void;
  beginUtterance(): Promise<void>;
  say(sentence: string, isLast: boolean): Promise<void>;
  /** Optional: speak text containing inline emotion tags. */
  sayTagged?(text: string, isLast: boolean): Promise<void>;
  waitUntilDone(): Promise<void>;
  stop(): void;
  /**
   * Optional: the client's most recent words, so the speaker can choose an
   * emotional register for delivery before the turn is spoken.
   */
  setContext?(clientText: string): void;
}

export type EngineEvent =
  | { type: 'state'; state: TalkState }
  | { type: 'messages' } // session.messages changed; re-render + persist
  | { type: 'liveReply'; text: string }
  | { type: 'interim'; text: string }
  | { type: 'toast'; text: string };

export interface EngineIO {
  llmStream(
    session: Session,
    memories: string[],
    onDelta: (t: string) => void,
    signal: AbortSignal,
  ): Promise<string>;
  recall(query: string): Promise<string[]>;
  memorize(userText: string, assistantText: string): void;
  refreshNotes(session: Session): Promise<string>;
  crisisCheck(text: string): boolean;
  crisisResponse: string;
  sentenceChunks(buffer: { text: string }, flush?: boolean): Generator<string>;
  emit(ev: EngineEvent): void;
  now(): number;
}

const NOTES_EVERY = 24; // messages between rolling-notes refreshes

export class SessionEngine {
  readonly session: Session;
  private io: EngineIO;
  private speaker: SpeakPort | null;
  private speakEnabled: () => boolean;
  private listening = false;

  private state: TalkState = 'idle';
  private abort: AbortController | null = null;
  private turn = 0;
  private busy = false;
  private pending = '';
  private liveReply = '';
  private ended = false;
  private notesAt = 0;

  constructor(opts: {
    session: Session;
    io: EngineIO;
    speaker?: SpeakPort | null;
    speakEnabled?: () => boolean;
  }) {
    this.session = opts.session;
    this.io = opts.io;
    this.speaker = opts.speaker ?? null;
    this.speakEnabled = opts.speakEnabled ?? (() => this.speaker != null);
  }

  private memories: string[] = [];

  getState(): TalkState {
    return this.state;
  }

  private setState(s: TalkState) {
    if (this.ended && s !== 'idle') return;
    this.state = s;
    this.io.emit({ type: 'state', state: s });
  }

  private setLive(text: string) {
    this.liveReply = text;
    this.io.emit({ type: 'liveReply', text });
  }

  /** Start the session: preload memories, warm the speaker, have the counselor open. */
  async start(): Promise<void> {
    void this.speaker?.warmup();
    void this.io
      .recall('')
      .then((m) => {
        if (m.length) this.memories = m;
      })
      .catch(() => {});
    await this.runTurn();
  }

  setListening(on: boolean) {
    this.listening = on;
    if (!this.busy) this.setState(on ? 'listening' : 'idle');
  }

  /* ---------- user input paths ---------- */

  userText(text: string) {
    const t = text.trim();
    if (!t || this.ended) return;
    this.bargeIn();
    this.commit(t);
  }

  sttInterim(text: string) {
    if (this.ended) return;
    if ((this.state === 'speaking' || this.state === 'thinking') && text.split(' ').length >= 2) {
      this.bargeIn();
    }
    if (this.state === 'listening' || this.state === 'idle') {
      this.io.emit({ type: 'interim', text: this.pending ? `${this.pending} ${text}` : text });
    }
  }

  sttFinal(text: string) {
    if (this.ended) return;
    if (this.state === 'speaking' || this.state === 'thinking') this.bargeIn();
    this.pending = this.pending ? `${this.pending} ${text}` : text;
    this.io.emit({ type: 'interim', text: this.pending });
  }

  sttUtteranceEnd() {
    if (this.ended) return;
    if (this.pending.trim()) {
      const t = this.pending.trim();
      this.pending = '';
      this.io.emit({ type: 'interim', text: '' });
      this.commit(t);
    }
  }

  /** Interrupt the assistant mid-turn; keeps whatever was already said. */
  bargeIn() {
    if (this.state !== 'speaking' && this.state !== 'thinking') return;
    this.abort?.abort();
    this.speaker?.stop();
    const partial = this.liveReply.trim();
    if (partial) {
      this.session.messages.push({ role: 'assistant', text: partial, ts: this.io.now() });
      this.io.emit({ type: 'messages' });
    }
    this.setLive('');
    this.busy = false;
    this.setState(this.listening ? 'listening' : 'idle');
  }

  /** Flush any un-committed speech (used when ending a voice session). */
  flushPending() {
    if (this.pending.trim()) {
      this.session.messages.push({ role: 'user', text: this.pending.trim(), ts: this.io.now() });
      this.pending = '';
      this.io.emit({ type: 'messages' });
    }
  }

  end() {
    this.ended = true;
    this.abort?.abort();
    this.speaker?.stop();
    this.flushPending();
    this.setState('idle');
  }

  /* ---------- internals ---------- */

  private commit(text: string) {
    if (this.busy) return;
    this.session.messages.push({ role: 'user', text, ts: this.io.now() });
    this.io.emit({ type: 'messages' });

    if (this.io.crisisCheck(text)) {
      this.session.riskFlag = true;
      this.session.messages.push({ role: 'assistant', text: this.io.crisisResponse, ts: this.io.now() });
      this.io.emit({ type: 'messages' });
      void this.speakText(this.io.crisisResponse);
      void this.io.recall(text).then((m) => {
        if (m.length) this.memories = m;
      }).catch(() => {});
      return;
    }

    void this.io.recall(text).then((m) => {
      if (m.length) this.memories = m;
    }).catch(() => {});
    void this.runTurn();
  }

  private async speakText(text: string) {
    if (!this.speakEnabled() || !this.speaker) return;
    const myTurn = ++this.turn;
    this.busy = true;
    this.speaker?.setContext?.('crisis'); // deterministic: the firm register
    this.setState('speaking'); // before any await, so barge-in works from the first moment
    try {
      await this.speaker.beginUtterance();
      // space digit runs so TTS reads phone numbers digit-by-digit
      await this.speaker.say(text.replace(/(\d)(?=\d)/g, '$1 '), true);
      await this.speaker.waitUntilDone();
    } catch {
      /* voice is best-effort */
    } finally {
      if (this.turn === myTurn) {
        this.busy = false;
        if (!this.ended) this.setState(this.listening ? 'listening' : 'idle');
      }
    }
  }

  private async runTurn(): Promise<void> {
    if (this.ended) return;
    this.busy = true;
    const myTurn = ++this.turn;
    this.abort?.abort();
    const ac = new AbortController();
    this.abort = ac;
    this.setState('thinking');
    this.setLive('');

    const speak = this.speakEnabled() && this.speaker != null;
    const speaker = this.speaker;
    if (speak && speaker?.setContext) {
      const lastUser = [...this.session.messages].reverse().find((m) => m.role === 'user');
      speaker.setContext(lastUser?.text ?? '');
    }
    const sb = { text: '' };
    let spoke = false;

    if (speak && speaker) {
      try {
        await speaker.beginUtterance();
      } catch {
        /* tts unavailable; continue text-only */
      }
    }

    let full = '';
    try {
      full = await this.io.llmStream(
        this.session,
        this.memories,
        (delta) => {
          if (ac.signal.aborted) return;
          this.setLive(this.liveReply + delta);
          if (speak && speaker) {
            sb.text += delta;
            for (const sent of this.io.sentenceChunks(sb)) {
              spoke = true;
              void (speaker.sayTagged ? speaker.sayTagged(sent, false) : speaker.say(sent, false));
            }
          }
        },
        ac.signal,
      );
    } catch {
      if (!ac.signal.aborted) this.io.emit({ type: 'toast', text: 'Connection wobble — say that again?' });
    }
    if (ac.signal.aborted) return; // barge-in already restored state

    if (speak && speaker) {
      for (const sent of this.io.sentenceChunks(sb, true)) {
        spoke = true;
        void (speaker.sayTagged ? speaker.sayTagged(sent, false) : speaker.say(sent, false));
      }
      if (spoke) {
        void speaker.say(' ', true);
        this.setState('speaking');
        try {
          await speaker.waitUntilDone();
        } catch {
          /* playback issue; move on */
        }
      }
    }
    if (ac.signal.aborted) return;

    if (full.trim()) {
      this.session.messages.push({ role: 'assistant', text: full.trim(), ts: this.io.now() });
      const lastUser = [...this.session.messages].reverse().find((m) => m.role === 'user');
      if (lastUser) this.io.memorize(lastUser.text, full.trim());
      if (this.session.messages.length - this.notesAt >= NOTES_EVERY) {
        this.notesAt = this.session.messages.length;
        void this.io
          .refreshNotes(this.session)
          .then((n) => {
            this.session.notes = n;
            this.io.emit({ type: 'messages' });
          })
          .catch(() => {});
      }
      this.io.emit({ type: 'messages' });
    }
    this.setLive('');
    if (this.turn === myTurn) {
      this.busy = false;
      if (!this.ended) this.setState(this.listening ? 'listening' : 'idle');
    }
  }
}
