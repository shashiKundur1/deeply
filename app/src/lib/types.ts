import type { IntakeDomain } from './intake';
import type { ActivityDef } from './activities';
export interface Profile {
  name: string;
  goals: string[];
  onboarded: boolean;
  createdAt: number;
  voiceId: string;
  speakReplies: boolean;
  sounds: boolean;
  theme: 'dawn' | 'sage' | 'dusk' | 'midnight';
  voiceProvider: 'live' | 'rime' | 'gemini' | 'cartesia';
  lang: 'en' | 'hi';
  /**
   * Whether the running transcript is shown during a voice session. Off by
   * default: reading along turns a conversation into a chat window, and watching
   * your own words appear pulls you out of talking to someone.
   */
  showTranscript: boolean;
  /** Optional user-supplied API keys that override the bundled ones. */
  apiKeys?: { RIME_API_KEY?: string; CARTESIA_API_KEY?: string; GEMINI_API_KEY?: string; DEEPGRAM_API_KEY?: string; MEM0_API_KEY?: string };
  userId: string; // mem0 user id
}

export interface ScheduleRule {
  id: string;
  hour: number;
  minute: number;
  days: number[]; // 0-6 (Sun-Sat), all 7 = daily
  label: string;
  enabled: boolean;
}

export type HomeworkStatus = 'pending' | 'done' | 'skipped';

export interface Homework {
  id: string;
  title: string;
  detail: string;
  assignedAt: number;
  sessionId: string;
  status: HomeworkStatus;
  resolvedAt?: number;
}

export interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  ts: number;
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt?: number;
  moodPre?: number;
  moodPost?: number;
  topics: string[];
  summary?: string;
  notes?: string;       // rolling in-session notes
  wins: string[];
  nextFocus?: string;
  riskFlag?: boolean;
  topic?: string;
  messages: ChatMsg[];
  kind: 'intake' | 'regular';
}

export interface ActivityLogEntry {
  id: string;
  activityId: string;
  ts: number;
  note?: string;
}

export interface PracticeReminder {
  enabled: boolean;
  hour: number;
  minute: number;
}

export interface WeeklyLetter {
  weekKey: string; // e.g. 2026-W34
  text: string;
  createdAt: number;
}

export interface AppState {
  profile: Profile;
  schedule: ScheduleRule[];
  sessions: Session[];
  homework: Homework[];
  activityLogs: ActivityLogEntry[];
  /** Psychosexual history Elena has built up, keyed by intake domain id. */
  intakeFacts: Record<string, string>;
  /** Areas of the history Elena opened herself, beyond the seeded ones. */
  customDomains: IntakeDomain[];
  /** Exercises Elena wrote for this person specifically. */
  customActivities: ActivityDef[];
  practiceReminder: PracticeReminder;
  letters: WeeklyLetter[];
}
