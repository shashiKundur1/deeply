/**
 * Fitting the live voice into the session engine.
 *
 * The engine was built around two separate things: something that writes the reply,
 * and something that speaks it. The Live API is both at once, which would normally
 * mean rewriting the engine. It does not, because the engine only ever asks the
 * speaker to do things the live socket is already doing.
 *
 * So the speaker handed to the engine is a shim: it is told to say sentences and
 * quietly does nothing, because those words are already in the air. What it does
 * honour are the two things only the engine knows — when to stop her, and when she
 * has finished — and that is enough to keep every state transition, barge-in and
 * turn guard in the engine working untouched.
 */
import type { LiveVoice } from './live-voice';
import type { Session } from './types';
import { buildSystem, turnContext } from './counselor';

export interface LivePorts {
  speaker: {
    say(sentence: string, isLast: boolean): Promise<void>;
    beginUtterance(): Promise<void>;
    waitUntilDone(): Promise<void>;
    stop(): void;
    warmup(): Promise<void>;
    setVoice(v: string): void;
    destroy(): void;
  };
  llmStream(
    session: Session,
    memories: string[],
    onDelta: (d: string) => void,
    signal: AbortSignal,
  ): Promise<string>;
}

export function makeLivePorts(live: LiveVoice): LivePorts {
  return {
    speaker: {
      // the words are already being spoken; there is nothing to send anywhere
      say: async () => {},
      beginUtterance: async () => {},
      waitUntilDone: () => live.waitUntilQuiet(),
      stop: () => live.interrupt(),
      warmup: () => live.warmup(),
      setVoice: (v: string) => live.setVoice(v),
      destroy: () => live.destroy(),
    },

    async llmStream(session, memories, onDelta, signal) {
      const lastUser = [...session.messages].reverse().find((m) => m.role === 'user');
      const said = lastUser?.text ?? 'Hello.';

      // The persona is sent once when the socket opens. Anything that changes
      // between turns, the retrieved passages and freshly recalled memories, rides
      // along with the question instead.
      live.setSystemPrompt(buildSystem(session, memories));
      const context = await turnContext(said, memories);

      let full = '';
      live.onText = (d) => {
        if (signal.aborted) return;
        full += d;
        onDelta(d);
      };

      const onAbort = () => live.interrupt();
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        await live.ask(said, context);
      } finally {
        signal.removeEventListener('abort', onAbort);
        live.onText = () => {};
      }
      return full.trim();
    },
  };
}
