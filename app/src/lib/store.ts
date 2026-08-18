import { useSyncExternalStore } from 'react';
import type { AppState, Session, Homework, ScheduleRule, Profile, ActivityLogEntry, PracticeReminder, WeeklyLetter } from './types';
import { DEFAULT_VOICE } from './env';

const KEY = 'deeply.state.v1';

const defaults: AppState = {
  profile: {
    name: '',
    goals: [],
    onboarded: false,
    createdAt: Date.now(),
    voiceId: DEFAULT_VOICE,
    speakReplies: true,
    sounds: true,
    theme: 'dawn',
    voiceProvider: 'rime',
    userId: 'shashi',
  },
  schedule: [],
  sessions: [],
  homework: [],
  activityLogs: [],
  practiceReminder: { enabled: true, hour: 8, minute: 30 },
  letters: [],
};

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaults;
    const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    const obj = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as object) : {});
    return {
      ...defaults,
      profile: { ...defaults.profile, ...obj(parsed.profile) },
      practiceReminder: { ...defaults.practiceReminder, ...obj(parsed.practiceReminder) },
      schedule: arr(parsed.schedule),
      sessions: arr(parsed.sessions),
      homework: arr(parsed.homework),
      activityLogs: arr(parsed.activityLogs),
      letters: arr(parsed.letters),
    };
  } catch {
    return defaults;
  }
}

let state: AppState = load();
const listeners = new Set<() => void>();

function persist() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  persist();
  listeners.forEach((l) => l());
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
  );
}

/* ---- domain helpers ---- */
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function updateProfile(patch: Partial<Profile>) {
  setState((s) => ({ profile: { ...s.profile, ...patch } }));
}

export function upsertSession(session: Session) {
  setState((s) => {
    const i = s.sessions.findIndex((x) => x.id === session.id);
    const sessions = [...s.sessions];
    if (i >= 0) sessions[i] = session;
    else sessions.push(session);
    return { sessions };
  });
}

export function addHomework(hw: Homework) {
  setState((s) => ({ homework: [...s.homework, hw] }));
}

export function setHomeworkStatus(id: string, status: Homework['status']) {
  setState((s) => ({
    homework: s.homework.map((h) => (h.id === id ? { ...h, status, resolvedAt: Date.now() } : h)),
  }));
}

export function saveScheduleRule(rule: ScheduleRule) {
  setState((s) => {
    const i = s.schedule.findIndex((r) => r.id === rule.id);
    const schedule = [...s.schedule];
    if (i >= 0) schedule[i] = rule;
    else schedule.push(rule);
    return { schedule };
  });
}

export function deleteScheduleRule(id: string) {
  setState((s) => ({ schedule: s.schedule.filter((r) => r.id !== id) }));
}

export function addLetter(letter: WeeklyLetter) {
  setState((s) => ({ letters: [...s.letters.filter((l) => l.weekKey !== letter.weekKey), letter] }));
}

export function addActivityLog(entry: ActivityLogEntry) {
  setState((s) => ({ activityLogs: [...s.activityLogs, entry] }));
}

export function setPracticeReminder(patch: Partial<PracticeReminder>) {
  setState((s) => ({ practiceReminder: { ...s.practiceReminder, ...patch } }));
}

/** Latest un-ended session with real content, if any — resumable. */
export function unfinishedSession(s: AppState): Session | undefined {
  return [...s.sessions]
    .filter((x) => !x.endedAt && x.messages.length >= 1)
    .sort((a, b) => b.startedAt - a.startedAt)[0];
}

/* ---- derived ---- */
export function completedSessions(s: AppState): Session[] {
  return s.sessions.filter((x) => x.endedAt).sort((a, b) => a.startedAt - b.startedAt);
}

export function streakDays(s: AppState): number {
  const days = new Set(
    completedSessions(s).map((x) => new Date(x.startedAt).toDateString()),
  );
  let streak = 0;
  const d = new Date();
  // today counts if present; otherwise start from yesterday
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}
