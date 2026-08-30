import { geminiStream, geminiJson, type GemMsg } from './gemini';
import { recall as mem0Recall } from './mem0';
import { learnFromExchange, memoryBlock, noteWhileSpeaking, migrateFromMem0, factCount } from './memory';
import { matrixBlock } from './personality';
import { briefBlock } from './agent';
import { kbRecall, type KbHit } from './kb';
import { getState } from './store';
import type { Session } from './types';
import { TONE_GUIDE, PERSONA, SESSION_STRUCTURE, SEXUAL_PSYCH, TECHNIQUES, CLINICAL_REASONING, EMOTION_BALANCE, SAFETY } from './knowledge';
import { allDomains, missingDomains, coverage } from './intake';
import { ACTIVITIES } from './activities';

const VERBATIM_TURNS = 40; // recent messages kept word-for-word; older turns live in rolling notes

export function crisisCheck(text: string): boolean {
  return /\b(kill(?:ing)? myself|suicide|suicidal|end(?:ing)? (?:my|it) (?:life|all)|end(?:ing)? my life|end(?:ing)? it all|hurt(?:ing)? myself|self.?harm|don'?t want to (?:live|be alive)|no reason to live|better off dead|wish i (?:weren'?t|wasn'?t|was not) (?:here|alive)|don'?t want to wake up|don'?t want to be here(?: anymore)?|everyone would be (?:fine|better) without me|what'?s the point of (?:any of )?(?:this|it all|living))\b/i.test(
    text,
  );
}

export const CRISIS_RESPONSE =
  "I need to pause us for a second, because what you just said matters more than anything else we were talking about. I'm really glad you told me, and I'm concerned about you. I'm not the right support for this moment, but a real person is: you can call iCall at 9152987821 or AASRA at 9820466726, any time, day or night. If you're in immediate danger, please call emergency services now. Would you do that for me? I'll be here after, whenever you want to talk.";

function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Pick today's session topic: next focus -> open homework -> goal rotation. */
export function pickTopic(): string {
  const s = getState();
  const done = s.sessions.filter((x) => x.endedAt);
  const last = done[done.length - 1];
  if (last?.nextFocus) return last.nextFocus;
  const hw = s.homework.find((h) => h.status === 'pending');
  if (hw) return `How the "${hw.title.toLowerCase()}" practice has been going`;
  if (s.profile.goals.length) {
    return s.profile.goals[done.length % s.profile.goals.length];
  }
  return 'Whatever feels most alive for you today';
}

/**
 * What the client has actually practised in the app. Elena gets this every turn so
 * she can notice real effort and real drift on her own, instead of asking whether
 * they did the homework and taking their word for it.
 */
function practiceReport(s: ReturnType<typeof getState>, name: string): string {
  const DAY = 86400000;
  const now = Date.now();
  const logs = s.activityLogs;
  const title = (id: string) => ACTIVITIES.find((a) => a.id === id)?.title ?? id;

  if (!logs.length) {
    return `PRACTICE HISTORY (real data from the app): ${name} has not completed a single exercise in the Practice tab yet. If you suggested one in an earlier session, notice that gently, with curiosity about what got in the way, never with disappointment.`;
  }

  const sorted = [...logs].sort((a, b) => b.ts - a.ts);
  const last = sorted[0];
  const days = Math.floor((now - last.ts) / DAY);
  const week = logs.filter((l) => l.ts > now - 7 * DAY);
  const month = logs.filter((l) => l.ts > now - 30 * DAY);

  const counts = new Map<string, number>();
  for (const l of month) counts.set(l.activityId, (counts.get(l.activityId) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([id, n]) => `${title(id)} x${n}`);
  const never = ACTIVITIES.filter((a) => !logs.some((l) => l.activityId === a.id)).map((a) => a.title);
  const notes = sorted.filter((l) => l.note).slice(0, 5)
    .map((l) => `after ${title(l.activityId)} on ${fmtDate(l.ts)} they wrote "${l.note}"`);

  const out = [
    `PRACTICE HISTORY (real data from the app, this is what ${name} has actually done). Use it the way a counselor uses their own notes: notice effort out loud and notice drift out loud. Never read this back as a list and never quote the raw numbers at them.`,
    `- last practised: ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`} (${title(last.activityId)})`,
    `- this week: ${week.length}; last 30 days: ${month.length}`,
  ];
  if (top.length) out.push(`- most practised recently: ${top.join(', ')}`);
  if (never.length) out.push(`- never tried: ${never.join(', ')}`);
  if (notes.length) out.push(`- ${notes.join(' | ')}`);
  if (days >= 4) out.push(`- IT HAS BEEN ${days} DAYS since they practised anything. Name this plainly and kindly early in the session, and ask what got in the way.`);
  return out.join('\n');
}

export function buildSystem(session: Session, memories: string[]): string {
  const s = getState();
  const name = s.profile.name || 'there';
  const done = s.sessions.filter((x) => x.endedAt && x.id !== session.id);
  // He asked that previous sessions load properly. Eight summaries is roughly two
  // months at his cadence and costs a few hundred tokens; anything older is already
  // folded into the notes and the working picture.
  const recent = done.slice(-8);
  const hwDue = s.homework.filter((h) => h.status === 'pending');

  const parts: string[] = [];
  parts.push(
    `You are Dr. Elena, a deeply experienced counselor and consultant specializing in sexual health, intimacy, and personal wellbeing. You have spent years in practice; nothing shocks you, nothing embarrasses you, and you genuinely care about ${name}. This is a completely private one-on-one session with ${name}, your ongoing client. Today is ${fmtDate(Date.now())}.`,
  );
  parts.push(TONE_GUIDE, PERSONA, SESSION_STRUCTURE, SEXUAL_PSYCH, TECHNIQUES, CLINICAL_REASONING, EMOTION_BALANCE, SAFETY);

  if (s.profile.lang === 'hi') {
    parts.push(`LANGUAGE: speak Hinglish, the way educated Indians actually talk, not textbook Hindi.
- Mix Hindi and English naturally within the same sentence. Hindi carries the feeling, English carries the clinical and everyday words that nobody translates in real speech: stress, pressure, performance, anxiety, shame, guilt, exercise, practice, session, partner, relationship, normal, confidence, breathing, therapy, body.
- Write Hindi words in Devanagari and English words in Latin script, exactly as they are spoken. For example: "मैं समझ सकती हूँ, ये बहुत heavy feel होता है" or "जो pressure आप feel कर रहे हैं, वो बहुत common है".
- Never produce a fully Hindi sentence with forced Sanskritised translations of clinical terms. Nobody says "स्तंभन दोष" in conversation; they say "erection problem".
- Never produce a fully English sentence either, unless the client wrote to you in pure English.
- Match the client: if they write more English, lean English; if they write more Hindi, lean Hindi.
- Keep the same warmth, the same short turns, and the same one question rule.
- Use आप, never तुम. Feminine verb forms for yourself, since you are a woman.`);
  }

  parts.push(
    session.kind === 'intake'
      ? `THIS IS THE VERY FIRST SESSION with ${name}. Run a warm intake: how this works, what brought them here, light history, what better looks like, a starting point.`
      : `This is an ongoing session (session number ${done.length + 1}). Open with a warm, specific check-in that shows continuity with what you know.`,
  );

  if (s.profile.goals.length) parts.push(`CLIENT'S STATED GOALS: ${s.profile.goals.join('; ')}`);

  parts.push(
    `WHAT TO SUGGEST THEY TRY. Build the suggestion out of ${name}'s OWN life first, using what you know about their work, their routine, the things they already do and enjoy, and the people around them. A practice that lives inside a habit they already have gets done; a generic exercise does not. Name the actual thing, for example their Sunday game, their evening cooking, their commute, their partner.\nThe app also has these guided exercises in the Practice tab, and you can point at one BY NAME when it genuinely fits, because ${name} can open it and be walked through it right here. Do not reach for them by default.\nYou can also WRITE AN EXERCISE for ${name} when nothing general would do: a memory to sit with and describe, a conversation to rehearse, a pattern paced to their evening. Describe it to them in your own words as something you are giving them, and it will appear in their Practice tab so they can open and be walked through it. Reach for this when the work is personal to them, and especially for looking back at something honestly, for example the first time they remember desire, or self-touch, or being made to feel wrong about it, and what it felt like then versus now.\n${ACTIVITIES
      .map((a) => `- ${a.title} (${a.minutes} min): ${a.blurb}`)
      .join('\n')}`,
  );

  parts.push(practiceReport(s, name));

  const facts = s.intakeFacts ?? {};
  const custom = s.customDomains ?? [];
  const known = allDomains(custom).filter((d) => (facts[d.id] ?? '').trim());
  const pct = coverage(facts, custom);
  if (known.length) {
    parts.push(
      `WHAT YOU ALREADY KNOW ABOUT ${name.toUpperCase()} (your own history notes, ${pct}% of the picture; never re-ask what is already here, build on it):\n${known
        .map((d) => `- ${d.label}: ${facts[d.id]}`)
        .join('\n')}`,
    );
  }

  const gaps = missingDomains(facts, custom).slice(0, 6);
  if (gaps.length) {
    parts.push(
      `WHAT YOU STILL DO NOT KNOW (you have ${pct}% of the picture). You are taking a psychosexual history the way a real clinician does: across many sessions, a little at a time, always inside the conversation and never as a questionnaire. This session, get curious about one or two of these, only where it fits what they are already talking about:\n${gaps
        .map((d) => `- ${d.label}: ${d.seeking}`)
        .join('\n')}\n`
      + `You may also open an area of your own that this list does not cover, if something about this person matters and has no place here yet.\nHOW TO ASK: fold the question into what they just said, one at a time, and give a reason it matters when it is a sensitive one, for example that you ask everyone this because it changes what actually helps. Ask permission before the heaviest ground and accept a no immediately without a second attempt. Never stack questions, never run a checklist, never say you are collecting information, and never ask more than two new history questions in a single turn. If they deflect, drop it and return another day.`,
    );
  }

  // Memory is no longer fetched per turn. The whole store is on the device and
  // fits many times over inside the context window, so Elena is simply handed all
  // of it when the session opens: nothing to wait for, and nothing one turn stale.
  const local = memoryBlock();
  const extra = memories.filter(Boolean);
  if (local || extra.length) {
    parts.push(
      `WHAT YOU REMEMBER ABOUT ${name.toUpperCase()}. These are your own notes from your sessions together. Hold them the way you hold anything you know about a person you have seen for months: they shape what you ask and what you already do not need to ask. Weave them in as recognition, never recite them, and never tell him you have notes.\n`
      + [local, extra.length ? extra.map((m) => `- ${m}`).join('\n') : ''].filter(Boolean).join('\n\n'),
    );
  }

  // Her working picture of him, and what she decided this session was for while he
  // was away. Both are built between sessions, so neither costs anything here.
  const picture = matrixBlock();
  if (picture) parts.push(picture);
  const brief = briefBlock();
  if (brief) parts.push(brief);

  if (recent.length) {
    parts.push(
      `RECENT SESSIONS:\n${recent
        .map((x) => `[${fmtDate(x.startedAt)}] ${x.summary ?? 'no summary'}${x.nextFocus ? ` | agreed next focus: ${x.nextFocus}` : ''}`)
        .join('\n')}`,
    );
  }

  if (hwDue.length) {
    parts.push(
      `HOMEWORK YOU ASSIGNED THAT IS STILL OPEN (check in on it early, warmly):\n${hwDue
        .map((h) => `- ${h.title} (given ${fmtDate(h.assignedAt)})`)
        .join('\n')}`,
    );
  }

  if (kbContext.length) {
    parts.push(
      `CLINICAL REFERENCE (retrieved from your professional library for this moment, draw on it silently; translate any jargon into plain warm language; never cite or mention sources):\n${kbContext
        .map((k) => `[${k.doc}] ${k.text}`)
        .join('\n---\n')}`,
    );
  }

  if (session.notes) {
    parts.push(`YOUR RUNNING NOTES FROM EARLIER IN THIS SAME SESSION (context for what was already covered):\n${session.notes}`);
  }

  if (session.topic) {
    parts.push(
      `TODAY'S TOPIC (announce it naturally in your opening, "I thought today we might focus on...", then hold it LOOSELY; if the client brings something more alive, follow them without hesitation): ${session.topic}`,
    );
  }

  if (session.moodPre != null) parts.push(`${name} rated their mood ${session.moodPre}/10 at the start of this session.`);

  return parts.join('\n\n');
}

export function toGemMessages(session: Session): GemMsg[] {
  const msgs = session.messages.slice(-VERBATIM_TURNS);
  const out: GemMsg[] = msgs.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }));
  if (out.length === 0 || out[0].role !== 'user') {
    const name = getState().profile.name || 'there';
    out.unshift({
      role: 'user',
      text: session.kind === 'intake'
        ? `(The session has just started. This is our first ever session. Open it warmly, greet me by my name, ${name}, and invite me in.)`
        : `(The session has just started. Open it the way you always do: greet me by my name, ${name}, name one specific thing you remember from what I have told you before, react to it like a person, then ask how I am arriving today.)`,
    });
  }
  return out;
}

export async function counselorTurn(
  session: Session,
  memories: string[],
  onDelta: (t: string) => void,
  signal: AbortSignal,
): Promise<string> {
  return geminiStream({
    system: buildSystem(session, memories),
    messages: toGemMessages(session),
    onDelta,
    signal,
  });
}

/** Long-term memory: learn from each exchange on the device, fire-and-forget. */
export function memorizeExchange(userText: string, assistantText: string) {
  learnFromExchange(userText, assistantText);
}

/**
 * Learn while he is still talking. The live socket hands over his transcript as he
 * speaks, so extraction runs alongside the conversation rather than after it.
 */
export function noteWhileHeSpeaks(delta: string) {
  noteWhileSpeaking(delta);
}

/**
 * One pass to bring across whatever mem0 still holds, then it is never called
 * again. Nothing is deleted there; it simply stops being part of the app.
 */
export function migrateMemoryToDevice(): Promise<number> {
  return migrateFromMem0(mem0PullAll);
}

/** Everything mem0 still holds, as plain sentences. Read once, by the migration. */
export async function mem0PullAll(): Promise<string[]> {
  const s = getState();
  const hits = await mem0Recall(s.profile.userId, 'everything known about this client', 200);
  return hits.map((h) => h.memory);
}

export { factCount };

let kbContext: KbHit[] = [];

/** Test hook: prime retrieved clinical context directly (program-level tests). */
export function primeKb(hits: KbHit[]) {
  kbContext = hits;
}

/**
 * What has changed since the socket opened.
 *
 * On the live path the persona is sent once, at setup, so anything retrieved for
 * this particular moment has to travel with the question instead. Kept terse and
 * bracketed so it reads as a note to herself rather than something the client said.
 */
export async function turnContext(_query: string, memories: string[]): Promise<string> {
  const bits: string[] = [];
  if (memories.length) bits.push(`[Things you remember about them: ${memories.join(' | ')}]`);
  if (kbContext.length) {
    bits.push(`[From your professional library, for this moment. Draw on it silently, put it in plain warm words, never cite it: ${
      kbContext.map((k) => k.text).join(' --- ')}]`);
  }
  return bits.join('\n');
}

/**
 * Retrieval, which now means the clinical library and nothing else.
 *
 * Personal memory used to be fetched here on every turn, over the network, after
 * the exchange it was meant to inform. It is on the device now and goes into the
 * prompt whole, so this returns nothing and exists only to warm the KB for the
 * next turn. It is deliberately never awaited on the reply path.
 */
export async function recallFor(query: string): Promise<string[]> {
  if (query) await kbRecall(query).then((k) => { if (k.length) kbContext = k; }).catch(() => {});
  return [];
}

/** Rolling in-session notes so hour-plus sessions never lose the thread. */
export async function refreshNotes(session: Session): Promise<string> {
  const older = session.messages.slice(0, -VERBATIM_TURNS);
  if (older.length === 0) return session.notes ?? '';
  const transcript = older.map((m) => `${m.role === 'user' ? 'Client' : 'Dr. Elena'}: ${m.text}`).join('\n');
  try {
    const j = await geminiJson<{ notes: string }>(
      'You are a counselor writing terse clinical session notes. Return JSON: {"notes": string}. Max 250 words. Capture: concerns raised, key facts, emotional themes, anything agreed. Merge with prior notes, drop nothing important.',
      `PRIOR NOTES:\n${session.notes ?? '(none)'}\n\nNEW TRANSCRIPT TO FOLD IN:\n${transcript}`,
    );
    return j.notes;
  } catch {
    return session.notes ?? '';
  }
}

/** Warm weekly letter from Dr. Elena, grounded in the week's real data. */
export async function weeklyLetter(): Promise<string> {
  const s = getState();
  const weekAgo = Date.now() - 7 * 864e5;
  const sessions = s.sessions.filter((x) => x.endedAt && x.startedAt > weekAgo);
  const practice = s.activityLogs.filter((l) => l.ts > weekAgo);
  const hwDone = s.homework.filter((h) => h.resolvedAt && h.resolvedAt > weekAgo && h.status === 'done');
  const facts = [
    `${sessions.length} session(s): ${sessions.map((x) => `${x.topics.join('/') || 'general'} (mood ${x.moodPre ?? '?'}→${x.moodPost ?? '?'})`).join('; ') || 'none'}`,
    `${practice.length} practice exercises completed`,
    `homework done: ${hwDone.map((h) => h.title).join(', ') || 'none'}`,
    `wins: ${sessions.flatMap((x) => x.wins).join('; ') || 'none recorded'}`,
  ].join('\n');
  const j = await geminiJson<{ letter: string }>(
    `You are Dr. Elena writing a short private end-of-week letter to your client ${s.profile.name || 'your client'}. Warm, specific, plain-spoken, no headers, no bullet lists, 90-130 words, spoken-page tone. Ground every sentence in the real facts given, never invent events. End with one gentle intention for next week. Return JSON {"letter": string}.`,
    `THIS WEEK'S REAL DATA:\n${facts}`,
  );
  return j.letter;
}

export interface SessionWrap {
  summary: string;
  topics: string[];
  homework: { title: string; detail: string } | null;
  wins: string[];
  nextFocus: string;
  /** New history facts learned this session, keyed by intake domain id. */
  learned: Record<string, string>;
}

export async function wrapUpSession(session: Session): Promise<SessionWrap> {
  // the seeded areas plus any Elena opened herself, so she can fill both
  const domains = allDomains(getState().customDomains ?? []);
  const transcript = session.messages
    .map((m) => `${m.role === 'user' ? 'Client' : 'Dr. Elena'}: ${m.text}`)
    .join('\n')
    .slice(-24000);
  try {
    return await geminiJson<SessionWrap>(
      `You are a counselor completing session records. Return strict JSON:
{"summary": string (2-3 sentences, warm but factual),
 "topics": string[] (1-4 short topic tags, lowercase),
 "homework": {"title": string (short imperative), "detail": string (how to do it, 1-2 sentences)} or null if none was agreed,
 "wins": string[] (0-3 things that went well for the client, from the session),
 "nextFocus": string (one line: what to pick up next time),
 "newDomains": array (0-3) of {"id": short_snake_case, "label": string (a few words), "seeking": string (one sentence: what you want to understand here), "depth": 1|2|3} for areas of THIS person's life that matter and are not already covered by the domain ids below. Open a new area only when the transcript shows it matters to them specifically. Return [] most sessions.
 "newActivity": an exercise you are writing for this person, or null. Only when the session pointed at something a general exercise cannot do. Shape: {"title": string, "minutes": number, "kind": "journal"|"steps"|"timed", "blurb": string (one line, what it is), "whyItHelps": string (one or two sentences, the reasoning), "prompts": string[] (for journal: questions to sit with, in their own terms), "steps": string[] (for steps), "phases": [[label, seconds]] (for timed)}. Write it to this person, referencing what they actually said. Return null most sessions.
 "learned": object mapping intake domain id -> one plain sentence of what you now know, ONLY for domains this transcript actually revealed. Omit a domain entirely rather than guessing. Record facts, not impressions, in the client's own terms.
   Domain ids and what each holds: ${domains.map((d) => `${d.id} = ${d.seeking}`).join('; ')}}`,
      `SESSION NOTES: ${session.notes ?? '(none)'}\n\nTRANSCRIPT:\n${transcript}`,
    );
  } catch {
    return { summary: 'Session completed.', topics: [], homework: null, wins: [], nextFocus: '', learned: {} };
  }
}
