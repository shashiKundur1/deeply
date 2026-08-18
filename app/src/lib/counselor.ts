import { geminiStream, geminiJson, type GemMsg } from './gemini';
import { recall, remember } from './mem0';
import { kbRecall, type KbHit } from './kb';
import { getState } from './store';
import type { Session } from './types';
import { TONE_GUIDE, PERSONA, SESSION_STRUCTURE, SEXUAL_PSYCH, TECHNIQUES, CLINICAL_REASONING, EMOTION_BALANCE, SAFETY } from './knowledge';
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

export function buildSystem(session: Session, memories: string[]): string {
  const s = getState();
  const name = s.profile.name || 'there';
  const done = s.sessions.filter((x) => x.endedAt && x.id !== session.id);
  const recent = done.slice(-4);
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
    `EXERCISES BUILT INTO THIS APP (the Practice tab). When you suggest something to try, prefer one of these by name, because ${name} can open it and be guided through it right here. Say it plainly, for example "there is a short breathing exercise in your Practice tab, would you try it before bed". Never invent an exercise the app does not have.\n${ACTIVITIES
      .map((a) => `- ${a.title} (${a.minutes} min): ${a.blurb}`)
      .join('\n')}`,
  );

  if (memories.length) {
    parts.push(
      `WHAT YOU REMEMBER ABOUT ${name.toUpperCase()} (long-term memory, weave in naturally, never recite):\n- ${memories.join('\n- ')}`,
    );
  }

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

/** Long-term memory: store each exchange, fire-and-forget. */
export function memorizeExchange(userText: string, assistantText: string) {
  const s = getState();
  remember(s.profile.userId, [
    { role: 'user', content: userText },
    { role: 'assistant', content: assistantText },
  ]);
}

let kbContext: KbHit[] = [];

/** Test hook: prime retrieved clinical context directly (program-level tests). */
export function primeKb(hits: KbHit[]) {
  kbContext = hits;
}

export async function recallFor(query: string): Promise<string[]> {
  const s = getState();
  const [hits] = await Promise.all([
    recall(s.profile.userId, query || 'client background, concerns, goals, preferences, relationships', 16),
    query
      ? kbRecall(query).then((k) => { if (k.length) kbContext = k; }).catch(() => {})
      : Promise.resolve(),
  ]);
  // mem0 v3 hybrid scores run low (a direct hit can score ~0.2); it already ranks
  // by relevance, so trust the ranking and only drop pure noise.
  return hits.filter((h) => h.score > 0.05).map((h) => h.memory);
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
}

export async function wrapUpSession(session: Session): Promise<SessionWrap> {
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
 "nextFocus": string (one line: what to pick up next time)}`,
      `SESSION NOTES: ${session.notes ?? '(none)'}\n\nTRANSCRIPT:\n${transcript}`,
    );
  } catch {
    return { summary: 'Session completed.', topics: [], homework: null, wins: [], nextFocus: '' };
  }
}
