/**
 * Notification planner — pure. Decides every notification the app should
 * have scheduled, from state alone. The thin Capacitor adapter in notify.ts
 * just mirrors this plan onto LocalNotifications.
 */
import type { ScheduleRule } from './types';

export interface PlannedNote {
  id: number;
  title: string;
  body: string;
  hour: number;
  minute: number;
  /** Capacitor weekday: 1 = Sunday … 7 = Saturday. Absent = daily. */
  weekday?: number;
}

/** Deterministic int id per (rule, weekday); fits a Java int. */
export function noteId(ruleId: string, day: number): number {
  let h = 0;
  for (const c of ruleId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h % 100000) * 10 + day;
}

// fixed id namespaces (above the rule range: rule ids are < 1_000_000)
export const ID_PRACTICE = 2_000_001;
export const ID_HOMEWORK = 2_000_002;
export const ID_STREAK = 2_000_003;

export interface NotifyState {
  schedule: ScheduleRule[];
  practice: { enabled: boolean; hour: number; minute: number };
  homeworkPending: boolean;
  sessionStreak: number;
  counselorName: string;
}

export function planNotifications(st: NotifyState): PlannedNote[] {
  const out: PlannedNote[] = [];

  for (const r of st.schedule.filter((x) => x.enabled)) {
    for (const day of r.days) {
      out.push({
        id: noteId(r.id, day),
        title: 'Time for your session',
        body: r.label || `${st.counselorName} is ready when you are. A few minutes for yourself.`,
        hour: r.hour,
        minute: r.minute,
        weekday: day + 1,
      });
    }
  }

  if (st.practice.enabled) {
    out.push({
      id: ID_PRACTICE,
      title: "Today's practice",
      body: 'Three small exercises are waiting. Start with one breath.',
      hour: st.practice.hour,
      minute: st.practice.minute,
    });
  }

  if (st.homeworkPending) {
    out.push({
      id: ID_HOMEWORK,
      title: 'Between sessions',
      body: 'Your exercise from last session is still open. A little counts.',
      hour: 10,
      minute: 0,
    });
  }

  if (st.sessionStreak >= 2) {
    out.push({
      id: ID_STREAK,
      title: `${st.sessionStreak}-day streak`,
      body: 'A few minutes tonight keeps it alive.',
      hour: 20,
      minute: 30,
    });
  }

  return out;
}
