/**
 * Daily practice activities — pure logic, no DOM/Capacitor.
 * Interactive guided exercises drawn from the clinical technique playbook.
 */

export type ActivityKind = 'timed' | 'steps' | 'journal';

export interface ActivityDef {
  id: string;
  title: string;
  minutes: number;
  kind: ActivityKind;
  blurb: string;
  whyItHelps?: string;
  /** timed: [phase label, seconds] loop; steps: instruction cards; journal: prompts */
  phases?: [string, number][];
  steps?: string[];
  prompts?: string[];
  topics?: string[]; // biases daily plan when recent sessions touched these
}

export const ACTIVITIES: ActivityDef[] = [
  {
    id: 'breathing',
    whyItHelps: "Slow exhale-weighted breathing activates the body's rest response and releases the 'brakes' that stress puts on desire and presence.",
    title: 'Slow breathing',
    minutes: 3,
    kind: 'timed',
    blurb: 'Four in, four hold, six out. Settles the body before anything else.',
    phases: [['Breathe in', 4], ['Hold', 4], ['Breathe out', 6]],
  },
  {
    id: 'grounding',
    whyItHelps: "Anxiety pulls you into your head. Walking the senses brings attention back to the room — the same skill that interrupts spectatoring.",
    title: '5-4-3-2-1 grounding',
    minutes: 2,
    kind: 'steps',
    blurb: 'Come back to the room through your senses.',
    steps: [
      'Name five things you can see. Take your time with each one.',
      'Notice four things you can feel — your feet, the chair, fabric, air.',
      'Listen for three separate sounds around you.',
      'Find two things you can smell, or two smells you like remembering.',
      'One thing you can taste. Then one slow breath.',
    ],
  },
  {
    id: 'bodyscan',
    whyItHelps: "Practicing non-judgmental body attention is the direct antidote to watching and grading yourself during intimacy.",
    title: 'Body scan',
    minutes: 5,
    kind: 'timed',
    blurb: 'Attention through the body, one region at a time. Antidote to spectatoring.',
    phases: [
      ['Feet and legs', 60],
      ['Belly and chest', 60],
      ['Hands and arms', 60],
      ['Shoulders and neck', 60],
      ['Face and whole body', 60],
    ],
    topics: ['performance anxiety', 'spectatoring', 'anxiety'],
  },
  {
    id: 'thought-record',
    whyItHelps: "Feelings follow thoughts. Catching the automatic thought and weighing the evidence is the core CBT move for shame and performance worry.",
    title: 'Thought record',
    minutes: 4,
    kind: 'journal',
    blurb: 'Catch the thought, weigh it, find the balanced view.',
    prompts: [
      'What happened? One sentence about the situation.',
      'What went through your mind right then?',
      'What does that thought make you feel, zero to ten?',
      'What is the evidence for it? And honestly — against it?',
      'Write the fairer, more balanced version of the thought.',
    ],
    topics: ['performance anxiety', 'shame', 'confidence'],
  },
  {
    id: 'desire-map',
    whyItHelps: "Desire is often responsive, not spontaneous. Noticing when flickers arrive teaches you the conditions that let it grow.",
    title: 'Desire mapping',
    minutes: 2,
    kind: 'journal',
    blurb: 'Track when any flicker of desire or closeness showed up.',
    prompts: [
      'When today did you feel any pull toward closeness or desire — even a flicker?',
      'What was happening around you at the time? What helped it show up?',
    ],
    topics: ['desire', 'intimacy'],
  },
  {
    id: 'win-log',
    whyItHelps: "Progress hides in small wins. Writing one down daily retrains attention away from what went wrong.",
    title: 'One small win',
    minutes: 1,
    kind: 'journal',
    blurb: 'One thing that went even slightly better today.',
    prompts: ['What went even slightly better today? Small counts. Write it down.'],
  },
  {
    id: 'i-statement',
    whyItHelps: "Wants that stay unspoken turn into distance. One plain, kind sentence is the smallest unit of real communication.",
    title: 'Say it in one sentence',
    minutes: 2,
    kind: 'journal',
    blurb: 'Practice voicing one want, plainly and kindly.',
    prompts: [
      "Write one sentence to your partner that starts with 'I' and names something you want or feel. Keep it kind and plain.",
    ],
    topics: ['communication', 'intimacy', 'relationship'],
  },
  {
    id: 'affection-window',
    whyItHelps: "Touch with sex explicitly off the table removes performance pressure — the first stage of sensate focus used by sex therapists.",
    title: 'Non-demand affection',
    minutes: 10,
    kind: 'timed',
    blurb: 'Ten minutes of closeness with sex explicitly off the table.',
    phases: [['Just be close — no goal, no script. Notice warmth and texture.', 600]],
    topics: ['performance anxiety', 'intimacy', 'desire'],
  },
];

export interface ActivityLog {
  id: string;
  activityId: string;
  ts: number;
  note?: string;
}

export const byId = (id: string): ActivityDef | undefined => ACTIVITIES.find((a) => a.id === id);

export const dateKey = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Deterministic tiny hash for date-seeded rotation. */
function seed(s: string): number {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Today's plan: 3 activities.
 *  - Always one calming anchor (breathing or grounding, alternating by day).
 *  - Two rotating picks, topic-biased by recent session topics, never repeating the anchor.
 */
export function dailyPlan(key: string, recentTopics: string[] = []): string[] {
  const s = seed(key);
  const anchor = s % 2 === 0 ? 'breathing' : 'grounding';
  const pool = ACTIVITIES.filter((a) => a.id !== 'breathing' && a.id !== 'grounding');
  const topical = pool.filter((a) => a.topics?.some((t) => recentTopics.some((rt) => rt.toLowerCase().includes(t))));
  const picks: string[] = [];
  // guarantee one topic-relevant pick whenever recent sessions give us a signal
  if (topical.length) picks.push(topical[s % topical.length].id);
  const rest = pool.filter((a) => !picks.includes(a.id));
  const rot = (s >> 3) % rest.length;
  const rotated = [...rest.slice(rot), ...rest.slice(0, rot)];
  for (const a of rotated) {
    if (picks.length >= 2) break;
    if (!picks.includes(a.id)) picks.push(a.id);
  }
  return [anchor, ...picks];
}

export const doneToday = (logs: ActivityLog[], activityId: string, now: number): boolean =>
  logs.some((l) => l.activityId === activityId && dateKey(l.ts) === dateKey(now));

export const completedToday = (logs: ActivityLog[], plan: string[], now: number): number =>
  plan.filter((id) => doneToday(logs, id, now)).length;

/** 12-week day grid ending today: columns of 7 (Sun..Sat), each cell {key, count}. */
export function heatGrid(logs: ActivityLog[], now: number, weeks = 12): { key: string; count: number; inFuture: boolean }[][] {
  const counts = new Map<string, number>();
  for (const l of logs) {
    const k = dateKey(l.ts);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const end = new Date(now);
  end.setHours(12, 0, 0, 0);
  // last column ends on today's week (Saturday-terminated)
  const last = new Date(end);
  last.setDate(last.getDate() + (6 - last.getDay()));
  const cols: { key: string; count: number; inFuture: boolean }[][] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const col: { key: string; count: number; inFuture: boolean }[] = [];
    for (let d = 0; d < 7; d++) {
      const cell = new Date(last);
      cell.setDate(cell.getDate() - w * 7 - (6 - d));
      const key = dateKey(cell.getTime());
      col.push({ key, count: counts.get(key) ?? 0, inFuture: cell.getTime() > now });
    }
    cols.push(col);
  }
  return cols;
}

/** Days in a row (ending today or yesterday) with at least one completed activity. */
export function practiceStreak(logs: ActivityLog[], now: number): number {
  const days = new Set(logs.map((l) => dateKey(l.ts)));
  let streak = 0;
  const d = new Date(now);
  if (!days.has(dateKey(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(dateKey(d.getTime()))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}
