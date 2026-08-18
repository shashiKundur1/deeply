import { getState } from './store';
import sessionStart from '../assets/sounds/session-start.m4a';
import sessionEnd from '../assets/sounds/session-end.m4a';
import activityDone from '../assets/sounds/activity-done.m4a';
import breathCue from '../assets/sounds/breath-cue.m4a';

const files = {
  sessionStart,
  sessionEnd,
  activityDone,
  breathCue,
} as const;

const cache = new Map<string, HTMLAudioElement>();

export function playSound(name: keyof typeof files, volume = 0.5) {
  if (!getState().profile.sounds) return;
  try {
    let a = cache.get(name);
    if (!a) {
      a = new Audio(files[name]);
      cache.set(name, a);
    }
    a.volume = volume;
    a.currentTime = 0;
    void a.play().catch(() => {});
  } catch {
    /* sound is garnish */
  }
}
