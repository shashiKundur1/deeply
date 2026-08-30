/**
 * Getting Elena's preparation to happen while the app is closed.
 *
 * A JavaScript timer dies with the web view, so the agent loop in agent.ts only
 * ever ran while the app was open. This hands the same job to Android's
 * WorkManager through a background runner, which survives the app being swiped
 * away and survives a reboot.
 *
 * WHAT THIS CANNOT DO, stated plainly, because the limits are real:
 *
 *  - Fifteen minutes is the floor Android puts on periodic work. Asking for less
 *    does not make it run sooner.
 *  - The runner has its own JavaScript context: no localStorage, no app modules.
 *    So everything it needs is handed over in advance as a packet, and its answer
 *    comes back the same way. That is the whole reason this file exists.
 *  - Samsung, in particular, throttles background work aggressively. On a phone
 *    with battery optimisation on, a pass can be delayed for hours or skipped. It
 *    is a best effort, not a guarantee, which is why nothing depends on it: if it
 *    never runs, the in-app agent does the same work the moment the app opens.
 *
 * The division of labour: composing the question and judging the answer stay in
 * agent.ts, where they are tested. The runner only carries the message.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ENV, GEMINI_MODEL } from './env';
import { composeBriefPrompt, acceptBrief, saveBrief, getBrief } from './agent';

interface BackgroundRunnerPlugin {
  dispatchEvent<T = unknown>(options: { label: string; event: string; details: Record<string, unknown> }): Promise<T>;
  requestPermissions(): Promise<unknown>;
}

const LABEL = 'com.shashidev.deeply.prepare';
const Runner = registerPlugin<BackgroundRunnerPlugin>('BackgroundRunner');

/** Only Android has the runner; on the web everything falls back to the in-app agent. */
export const backgroundAvailable = (): boolean => Capacitor.isNativePlatform();

async function dispatch<T>(event: string, details: Record<string, unknown> = {}): Promise<T | null> {
  if (!backgroundAvailable()) return null;
  try {
    return await Runner.dispatchEvent<T>({ label: LABEL, event, details });
  } catch {
    return null; // the runner is a bonus; its absence must never surface
  }
}

/**
 * Leave her everything she needs to prepare while the app is shut.
 *
 * Called when the app goes to the background and after anything that changes what
 * she would decide. The packet carries the composed prompt rather than raw data,
 * so the runner never has to know what a session or a fact is.
 */
export async function handOverContext(opts: { reset?: boolean } = {}): Promise<boolean> {
  const composed = composeBriefPrompt();
  if (!composed) return false;
  const key = ENV.GEMINI_API_KEY;
  if (!key) return false;
  const res = await dispatch('saveContext', {
    packet: {
      key,
      model: GEMINI_MODEL,
      system: composed.system,
      prompt: composed.prompt,
      // she does not need to reconsider more than a few times a day
      minGapMs: 6 * 3600 * 1000,
    },
    reset: !!opts.reset,
  });
  return res !== null;
}

/**
 * Collect anything decided while the app was closed.
 *
 * The runner stores the model's raw reply without parsing it, so this is where it
 * is checked and only then allowed to become the brief. A brief that already
 * exists and is newer is left alone.
 */
export async function collectBackgroundWork(): Promise<boolean> {
  const res = await dispatch<{ brief?: string; at?: string }>('readBrief');
  if (!res?.brief) return false;
  const at = Number(res.at || 0);
  if (!at) return false;
  const current = getBrief();
  if (current && current.writtenAt >= at) return false; // nothing newer out there
  const brief = acceptBrief(res.brief);
  if (!brief) return false;
  saveBrief({ ...brief, writtenAt: at });
  return true;
}

/**
 * Wire it to the app's life: collect on the way in, hand over on the way out.
 * Returns a function that unhooks it.
 */
export function attachBackgroundWork(): () => void {
  if (!backgroundAvailable()) return () => {};

  void Runner.requestPermissions().catch(() => {});
  void collectBackgroundWork().catch(() => {});
  void handOverContext().catch(() => {});

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      // going away: make sure she has the latest before the lights go out
      void handOverContext().catch(() => {});
    } else {
      void collectBackgroundWork().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => document.removeEventListener('visibilitychange', onVisibility);
}
