/**
 * What Elena does when nobody is talking to her.
 *
 * Between sessions she goes over her notes the way any counselor does before
 * seeing someone: tidies what she has written, redraws her picture of him, and
 * decides what is worth going after next time. None of it happens during a session
 * and none of it is on any path he waits for.
 *
 * The discipline here is the same one a small always-on box needs: bounded work,
 * one task at a time, every task idempotent, and progress saved as it goes so an
 * interrupted pass resumes rather than restarts. A phone will kill this process
 * mid-task without warning — being killed has to be free.
 *
 * Gemini only, and the cheap path: extraction and tidying run on the flash model
 * with thinking off. Judgement is not what these tasks need; recall is.
 */
import { compact, factCount, migrateFromMem0 } from './memory';
import { matrixIsStale, rebuildMatrix, getMatrix } from './personality';
import { geminiJson } from './gemini';
import { getState } from './store';
import { ACTIVITIES } from './activities';
import { allFacts } from './memory';

const KEY = 'deeply.agent.v1';
const DAY = 86400000;

export interface Brief {
  /** The one thing worth going after next time, in her words. */
  focus: string;
  /** Why now, so she can open with it naturally rather than announcing an agenda. */
  because: string;
  /** One light, conversational way in. Never a question list. */
  opening: string;
  /** An area of his history she still has not reached, to get curious about if it fits. */
  curiousAbout: string;
  /** Which of the app's exercises would actually fit him right now, by id, or ''. */
  suggestPractice: string;
  writtenAt: number;
}

interface AgentState {
  lastRun: number;
  lastCompact: number;
  lastBrief: number;
  /** Sessions completed when the brief was written, so it is not rewritten for nothing. */
  briefAtSessions: number;
  brief: Brief | null;
  /** Task currently in flight, so a kill mid-task is visible on the next pass. */
  inFlight: string | null;
  runs: number;
}

const EMPTY: AgentState = {
  lastRun: 0, lastCompact: 0, lastBrief: 0, briefAtSessions: -1, brief: null, inFlight: null, runs: 0,
};

function read(): AgentState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    const p = JSON.parse(raw);
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return { ...EMPTY };
    return { ...EMPTY, ...p, brief: p.brief && typeof p.brief === 'object' ? p.brief : null };
  } catch {
    return { ...EMPTY };
  }
}
function write(s: AgentState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* the work is redoable */ }
}

export function getBrief(): Brief | null {
  const b = read().brief;
  // a brief older than a fortnight describes a person who has moved on since
  return b && Date.now() - b.writtenAt < 14 * DAY ? b : null;
}
export function agentState(): AgentState { return read(); }

/* ─────────────── the brief ─────────────── */

const BRIEF_SYSTEM = `You are Dr. Elena, preparing for your next session with one long-standing client. Nobody sees this but you. Return strict JSON:
{"focus":string,"because":string,"opening":string,"curiousAbout":string,"suggestPractice":string}

focus: the ONE thing most worth going after next time. Specific to him and to now. Not "explore his anxiety" — something you could actually start.
because: one sentence on why this, and why now, from the evidence in front of you.
opening: one thing you could say early on that gets there without announcing an agenda. Warm, ordinary, in your voice. Not a question list, and not "I thought today we might focus on" unless that is genuinely the most natural way in.
curiousAbout: one area of his history or life you still have not reached and would want to, phrased as what you want to understand rather than as a question to fire at him.
suggestPractice: the id of the app exercise that would genuinely fit him right now, or "" if none would. Do not reach for one out of habit.

Choose what a good counselor would choose: follow the thing that is alive, not the thing that is tidy. If the last session left something unfinished, that is usually it. If he has been drifting from practice, that may be it instead. Be willing to say the harder thing is the focus.`;

/**
 * Everything the brief needs, as one prompt.
 *
 * Split out from the call itself because the same prompt is run in two places:
 * here, while the app is open, and inside the background runner, which executes
 * with the app closed and cannot import a single line of this file. Composing it
 * once means the two can never drift.
 */
export function composeBriefPrompt(): { system: string; prompt: string } | null {
  const s = getState();
  const done = s.sessions.filter((x) => x.endedAt);
  if (!done.length) return null;

  const m = getMatrix();
  const recent = done.slice(-6)
    .map((x) => `- ${new Date(x.startedAt).toDateString()}: ${x.summary ?? 'no summary'}${x.nextFocus ? ` | agreed next: ${x.nextFocus}` : ''}`)
    .join('\n');
  const hw = s.homework.filter((h) => h.status === 'pending').map((h) => `- ${h.title} (still open)`).join('\n');
  const lastPractice = s.activityLogs.length
    ? `${Math.floor((Date.now() - Math.max(...s.activityLogs.map((l) => l.ts))) / DAY)} days ago`
    : 'never';
  const facts = allFacts().slice(0, 60).map((f) => `- ${f.text}`).join('\n');
  const picture = m.nodes.length
    ? m.nodes.slice(0, 20).map((n) => `- [${n.kind}] ${n.label}`).join('\n')
    : '(no working picture yet)';
  const gaps = m.gaps.length ? m.gaps.map((g) => `- ${g}`).join('\n') : '(none noted)';

  const acts = [...ACTIVITIES, ...(s.customActivities ?? [])]
    .map((a) => `${a.id}: ${a.title} — ${a.blurb}`).join('\n');

  return {
    system: BRIEF_SYSTEM,
    prompt: `YOUR RECENT SESSIONS:\n${recent}\n\nOPEN HOMEWORK:\n${hw || '(none)'}\n\n`
      + `HE LAST PRACTISED: ${lastPractice}\n\nYOUR NOTES ON HIM:\n${facts}\n\n`
      + `YOUR WORKING PICTURE:\n${picture}\n\nWHAT YOU STILL DO NOT KNOW:\n${gaps}\n\n`
      + `EXERCISES AVAILABLE IN THE APP:\n${acts}`,
  };
}

/**
 * Turn whatever came back into a brief, or nothing.
 *
 * Shared by both paths, and deliberately suspicious: the background runner hands
 * back a raw string it never parsed, so this is the only place that decides what
 * counts as a usable answer.
 */
export function acceptBrief(raw: unknown): Brief | null {
  let j: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try { j = JSON.parse(raw); } catch { return null; }
  } else if (raw && typeof raw === 'object') {
    j = raw as Record<string, unknown>;
  }
  if (!j || typeof j !== 'object') return null;
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const brief: Brief = {
    focus: str(j.focus, 300),
    because: str(j.because, 300),
    opening: str(j.opening, 400),
    curiousAbout: str(j.curiousAbout, 300),
    suggestPractice: str(j.suggestPractice, 60),
    writtenAt: Date.now(),
  };
  return brief.focus ? brief : null;
}

/** Store a brief that arrived from either path. */
export function saveBrief(brief: Brief) {
  const s = read();
  s.brief = brief;
  s.lastBrief = brief.writtenAt;
  s.briefAtSessions = getState().sessions.filter((x) => x.endedAt).length;
  write(s);
}

async function writeBrief(): Promise<Brief | null> {
  const composed = composeBriefPrompt();
  if (!composed) return null;
  try {
    const j = await geminiJson<Record<string, unknown>>(composed.system, composed.prompt);
    return acceptBrief(j);
  } catch {
    return null;
  }
}

/* ─────────────── the pass ─────────────── */

/** Minimum gap between passes. Between-session work is not urgent work. */
const COOLDOWN = 30 * 60000;

export interface PassResult { ran: string[]; skipped: string[] }

/**
 * One bounded pass. Safe to call as often as you like: it decides for itself
 * whether there is anything worth doing, does at most one round of each task, and
 * returns rather than looping. Never throws — the caller is usually a fire-and-forget.
 */
export async function runAgentPass(opts: { force?: boolean; mem0Pull?: () => Promise<string[]> } = {}): Promise<PassResult> {
  const ran: string[] = [];
  const skipped: string[] = [];
  const st = read();
  const now = Date.now();

  if (!opts.force && now - st.lastRun < COOLDOWN) return { ran, skipped: ['cooldown'] };
  st.lastRun = now;
  st.runs++;
  write(st);

  const step = async (name: string, should: boolean, fn: () => Promise<unknown>) => {
    if (!should) { skipped.push(name); return; }
    // recorded before, cleared after: a pass killed mid-task leaves a trace
    const s0 = read(); s0.inFlight = name; write(s0);
    try { await fn(); ran.push(name); } catch { skipped.push(`${name}:failed`); }
    const s1 = read(); s1.inFlight = null; write(s1);
  };

  // 1. bring across anything mem0 still holds, once, ever
  await step('migrate', !!opts.mem0Pull, async () => { await migrateFromMem0(opts.mem0Pull!); });

  // 2. tidy the notes: merge restatements, resolve contradictions, retire what is stale
  const s2 = read();
  await step('compact', factCount() >= 40 && now - s2.lastCompact > 2 * DAY, async () => {
    await compact();
    const s = read(); s.lastCompact = Date.now(); write(s);
  });

  // 3. redraw the working picture of him
  await step('matrix', matrixIsStale(), async () => { await rebuildMatrix(); });

  // 4. decide what next session is for
  const s4 = read();
  const doneCount = getState().sessions.filter((x) => x.endedAt).length;
  await step('brief', doneCount > 0 && (doneCount !== s4.briefAtSessions || now - s4.lastBrief > 3 * DAY), async () => {
    const b = await writeBrief();
    if (b) {
      const s = read();
      s.brief = b; s.lastBrief = Date.now(); s.briefAtSessions = doneCount;
      write(s);
    }
  });

  return { ran, skipped };
}

/**
 * Keep it running while the app is alive.
 *
 * Deliberately not a tight loop and deliberately not a service worker. The work is
 * cheap and rare, the phone should sleep, and a pass that is missed is simply picked
 * up by the next one — every task is idempotent and decides for itself whether it is
 * due. Returns a function that stops it.
 */
export function startAgent(isBusy: () => boolean, mem0Pull?: () => Promise<string[]>): () => void {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    if (!isBusy()) void runAgentPass({ mem0Pull }).catch(() => {});
  };
  // a first pass shortly after launch, then on a slow heartbeat
  const kick = setTimeout(tick, 8000);
  const beat = setInterval(tick, COOLDOWN);
  const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    clearTimeout(kick);
    clearInterval(beat);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/** What Elena is told about her own preparation, folded into the session prompt. */
export function briefBlock(): string {
  const b = getBrief();
  if (!b) return '';
  const out = [
    `WHAT YOU DECIDED, BEFORE THIS SESSION. You went over your notes since you last saw him and came to this. It is your own thinking, not a script: hold it the way you hold any plan for a session, and drop it without hesitation if he arrives with something more alive.`,
    `- what you want to get to: ${b.focus}`,
    `- why now: ${b.because}`,
  ];
  if (b.opening) out.push(`- a way in you had in mind (say it in your own words, in the moment, not verbatim): ${b.opening}`);
  if (b.curiousAbout) out.push(`- still curious about: ${b.curiousAbout}`);
  if (b.suggestPractice) out.push(`- an exercise that might fit him: ${b.suggestPractice} (only if the moment actually calls for it)`);
  return out.join('\n');
}
