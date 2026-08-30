import { useSyncExternalStore } from 'react';
import type { AppState, Session, Homework, ScheduleRule, Profile, ActivityLogEntry, PracticeReminder, WeeklyLetter } from './types';
import { DEFAULT_VOICE, RIME_SPEAKER, isRimeSpeaker, LANGUAGES, DEFAULT_LANG } from './env';
import { GEMINI_VOICES, isGeminiVoice } from './gemini-voice';
import { LIVE_VOICES, isLiveVoice } from './live-voice';
import { mergeFacts, coverage, cleanDomains, cleanActivity } from './intake';
import { setAuthoredActivities } from './activities';
import { ACTIVITIES } from './activities';

const KEY = 'deeply.state.v1';

const defaults: AppState = {
  profile: {
    name: '',
    goals: [],
    onboarded: false,
    createdAt: Date.now(),
    voiceId: LIVE_VOICES[0].id, // must match the default provider below
    speakReplies: true,
    sounds: true,
    theme: 'dawn',
    voiceProvider: 'live',
    lang: DEFAULT_LANG,
    showTranscript: false,
    userId: 'shashi',
  },
  schedule: [],
  sessions: [],
  homework: [],
  activityLogs: [],
  intakeFacts: {},
  customDomains: [],
  customActivities: [],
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
    const merged = { ...defaults.profile, ...obj(parsed.profile) } as Profile;
    // An install from before the Rime switch can hold a Cartesia UUID (or the reverse).
    // Sending the wrong kind of voice id to a provider fails the request, so correct it.
    if (merged.voiceProvider === 'rime' && !isRimeSpeaker(merged.voiceId)) merged.voiceId = RIME_SPEAKER;
    // the voice must also belong to the chosen language, or the request is rejected
    const langCfg = LANGUAGES[merged.lang ?? DEFAULT_LANG] ?? LANGUAGES[DEFAULT_LANG];
    if (merged.voiceProvider === 'rime' && !langCfg.voices.some((v) => v.id === merged.voiceId)) {
      merged.voiceId = langCfg.voices[0].id;
    }
    if (merged.voiceProvider === 'cartesia' && isRimeSpeaker(merged.voiceId)) merged.voiceId = DEFAULT_VOICE;
    // likewise a Gemini voice name is not valid for any other engine, or the reverse
    if (merged.voiceProvider === 'gemini' && !isGeminiVoice(merged.voiceId)) merged.voiceId = GEMINI_VOICES[0].id;
    if (merged.voiceProvider === 'live' && !isLiveVoice(merged.voiceId)) merged.voiceId = LIVE_VOICES[0].id;
    return {
      ...defaults,
      profile: merged,
      practiceReminder: { ...defaults.practiceReminder, ...obj(parsed.practiceReminder) },
      schedule: arr(parsed.schedule),
      sessions: arr(parsed.sessions),
      homework: arr(parsed.homework),
      activityLogs: arr(parsed.activityLogs),
      intakeFacts: obj(parsed.intakeFacts) as Record<string, string>,
      customDomains: arr(parsed.customDomains),
      customActivities: arr(parsed.customActivities),
      letters: arr(parsed.letters),
    };
  } catch {
    return defaults;
  }
}

let state: AppState = load();
setAuthoredActivities(state.customActivities ?? []);

/**
 * Fold a finished session back into what Elena knows: new facts, any new areas of
 * the history she decided to open, and an exercise she wrote for this person.
 */
export function learnFromSession(w: {
  learned?: Record<string, string>;
  newDomains?: unknown;
  newActivity?: unknown;
}) {
  const domains = [...(state.customDomains ?? []), ...cleanDomains(w.newDomains, state.customDomains ?? [])];
  const acts = [...(state.customActivities ?? [])];
  const made = cleanActivity(w.newActivity, [...ACTIVITIES, ...acts].map((a) => a.id));
  if (made) acts.push(made);
  setAuthoredActivities(acts);
  setState({
    customDomains: domains,
    customActivities: acts,
    intakeFacts: mergeFacts(state.intakeFacts ?? {}, w.learned ?? {}, domains),
  });
}

/** How complete Elena's picture of the client is, 0 to 100. */
export const knownPercent = (s: AppState = state): number =>
  coverage(s.intakeFacts ?? {}, s.customDomains ?? []);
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
/** When a session actually finished: its end time, or its last message. */
export const sessionEnd = (x: Session): number =>
  x.endedAt ?? (x.messages.length ? x.messages[x.messages.length - 1].ts : x.startedAt);

/** How long a session ran, in milliseconds. */
export const sessionDuration = (x: Session): number => Math.max(0, sessionEnd(x) - x.startedAt);

/**
 * Sessions that count as real. A conversation you had counts even if you closed the
 * app instead of tapping the finish button, which is what most people actually do.
 */
export function completedSessions(s: AppState): Session[] {
  return s.sessions
    .filter((x) => x.endedAt || x.messages.filter((m) => m.role === 'user').length >= 1)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** Sessions still open from an earlier day, so they can be tidied into history. */
export function staleSessions(s: AppState, now = Date.now()): Session[] {
  const CUTOFF = 2 * 3600e3; // nobody resumes a conversation two hours later
  return s.sessions.filter((x) => !x.endedAt && now - sessionEnd(x) > CUTOFF && x.messages.length > 0);
}

/** Close any session abandoned earlier so it stops blocking resume and counts in progress. */
export function closeStaleSessions(now = Date.now()) {
  const stale = staleSessions(getState(), now);
  if (!stale.length) return 0;
  const ids = new Set(stale.map((x) => x.id));
  setState((s) => ({
    sessions: s.sessions.map((x) => (ids.has(x.id) ? { ...x, endedAt: sessionEnd(x) } : x)),
  }));
  return stale.length;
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
