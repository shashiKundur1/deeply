/**
 * Holding a session open while the phone is locked.
 *
 * With the screen off Android suspends the app: timers stop, the socket drops and
 * the microphone is taken back. The native side runs a foreground service to prevent
 * that, and this is the switch. Nothing here is required for the session to work,
 * so every call is allowed to fail quietly on platforms that have no such notion.
 */
import { registerPlugin, Capacitor } from '@capacitor/core';

interface SessionKeepAlivePlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
}

const plugin = registerPlugin<SessionKeepAlivePlugin>('SessionKeepAlive');
const native = () => Capacitor.getPlatform() === 'android';

/** Keep running with the screen off. Safe to call more than once. */
export async function holdSessionOpen(): Promise<void> {
  if (!native()) return;
  try { await plugin.start(); } catch { /* the session still works in the foreground */ }
}

/** Let the phone sleep again. */
export async function releaseSession(): Promise<void> {
  if (!native()) return;
  try { await plugin.stop(); } catch { /* nothing was holding it */ }
}
