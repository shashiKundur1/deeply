/**
 * Long-term memory, on the phone.
 *
 * This replaces mem0. Three reasons, in order of weight:
 *
 *  1. It is a psychosexual history. It belongs on his device, not on a vendor's
 *     server behind an API token that ships inside the APK.
 *  2. It sat on the hot path. Every turn paid a network round trip to search it,
 *     and the search ran *after* the exchange, so what came back was always one
 *     turn stale.
 *  3. It grew without bound and was billed for.
 *
 * The design choice that makes all of this simple: there is exactly ONE user, with
 * about a month of history. A few hundred facts is on the order of 60 KB of text,
 * which fits inside a 128k-token context many times over. So nothing is retrieved
 * per turn — the whole memory is handed to Elena when the session opens, and the
 * retrieval latency becomes zero because there is no retrieval. Embeddings are not
 * stored either: 768 floats per fact as JSON is ~9 KB each, which is what actually
 * makes a local store heavy, and searching is pointless when everything fits.
 *
 * Facts are extracted by Gemini, merged locally, and pruned by confidence and age.
 */
import { geminiJson } from './gemini';

const KEY = 'deeply.memory.v1';
/** Above this many facts, the weakest and stalest are folded away by compaction. */
const MAX_FACTS = 400;
/** How much memory text Elena is handed at the start of a session. */
const PROMPT_BUDGET = 14000;

export type FactKind =
  | 'identity'      // who he is: work, age, living situation, faith, family
  | 'relationship'  // partner, family, friends, and the shape of each
  | 'history'       // what happened to him, especially early and sexual history
  | 'pattern'       // what he does repeatedly, the loops he gets stuck in
  | 'feeling'       // what he feels and about what
  | 'goal'          // what he wants
  | 'preference'    // how he likes to be talked to, what helps, what does not
  | 'body';         // physical, medical, sleep, substances, medication

export interface Fact {
  id: string;
  text: string;
  kind: FactKind;
  /** 0-1. Raised when repeated or confirmed, lowered when contradicted. */
  confidence: number;
  firstSeen: number;
  lastSeen: number;
  /** How many separate times this has come up. Repetition is signal. */
  hits: number;
}

interface Store { facts: Fact[]; migratedFromMem0?: boolean; lastCompacted?: number }

let store: Store = { facts: [] };
let loaded = false;

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { facts: [] };
    const p = JSON.parse(raw);
    if (typeof p !== 'object' || p === null || !Array.isArray(p.facts)) return { facts: [] };
    // a hand-edited or half-written store must not take the app down
    const facts = (p.facts as unknown[]).filter(
      (f): f is Fact => !!f && typeof f === 'object' && typeof (f as Fact).text === 'string' && !!(f as Fact).text.trim(),
    ).map((f) => ({
      id: String(f.id ?? uid()),
      text: String(f.text).slice(0, 400),
      kind: (KINDS.includes(f.kind) ? f.kind : 'pattern') as FactKind,
      confidence: Number.isFinite(f.confidence) ? Math.min(1, Math.max(0, f.confidence)) : 0.6,
      firstSeen: Number.isFinite(f.firstSeen) ? f.firstSeen : Date.now(),
      lastSeen: Number.isFinite(f.lastSeen) ? f.lastSeen : Date.now(),
      hits: Number.isFinite(f.hits) ? f.hits : 1,
    }));
    return { ...p, facts };
  } catch {
    return { facts: [] };
  }
}

const KINDS: string[] = ['identity', 'relationship', 'history', 'pattern', 'feeling', 'goal', 'preference', 'body'];
const uid = () => Math.random().toString(36).slice(2, 10);

function ensure(): Store {
  if (!loaded) { store = read(); loaded = true; }
  return store;
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // out of quota: drop the weakest quarter and try once more, rather than
    // losing the write and silently forgetting everything from here on
    store.facts = rank(store.facts).slice(0, Math.floor(store.facts.length * 0.75));
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* nothing more to do */ }
  }
}

/** Strongest first: confirmed often, believed firmly, heard recently. */
function rank(facts: Fact[]): Fact[] {
  const now = Date.now();
  const DAY = 86400000;
  return [...facts].sort((a, b) => score(b) - score(a));
  function score(f: Fact) {
    const ageDays = (now - f.lastSeen) / DAY;
    // a fact fades slowly; a fact repeated five times barely fades at all
    return f.confidence * (1 + Math.log1p(f.hits)) - ageDays * 0.004;
  }
}

/* ─────────────── deduplication ─────────────── */

const STOP = new Set('a an the and or but of to in on at for with is are was were be been being i he she it they them his her my me you your that this as if so not no do does did have has had can could would should will'.split(' '));
function tokens(t: string): Set<string> {
  return new Set(
    t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)),
  );
}
/**
 * Is this note a restatement of that one?
 *
 * Set overlap alone is the wrong question, and getting it wrong loses facts. "He goes
 * quiet when his wife brings up money" and "...brings up children" differ by exactly
 * one word out of six and score 0.83 by Dice, so any threshold loose enough to catch a
 * genuine retelling was also loose enough to merge two different triggers into one and
 * silently delete a fact.
 *
 * Containment asks the right question instead: one note is a restatement of another
 * when it says everything the other said and possibly more. A single differing topic
 * word breaks containment in both directions, so money and children can never collapse
 * together, while "...money" and "...money, and stays quiet for hours" still do. Dice
 * is kept only as a near-identity backstop for pure reorderings.
 *
 * Anything subtler than this is left to compact(), which has a model that understands
 * meaning. A duplicate surviving until compaction costs nothing; a false merge costs a
 * fact, and this store exists to not lose facts.
 */
function subset(a: Set<string>, b: Set<string>): boolean {
  for (const w of a) if (!b.has(w)) return false;
  return true;
}
function isRestatement(a: string, b: string): boolean {
  const A = tokens(a); const B = tokens(b);
  if (!A.size || !B.size) return false;
  if (subset(A, B) || subset(B, A)) return true;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return (2 * shared) / (A.size + B.size) >= 0.9; // reordering of the same words
}

/**
 * Fold newly-heard facts into what is already known.
 *
 * A restatement is not a new fact: it is evidence for an old one, so it raises
 * confidence and hit count instead of adding a row. This is the whole reason the
 * store does not grow without bound.
 */
export function mergeFacts(incoming: { text: string; kind: FactKind; confidence?: number }[]): number {
  const s = ensure();
  const now = Date.now();
  let added = 0;
  for (const f of incoming) {
    const text = (f.text ?? '').trim();
    if (!text || text.length < 4) continue;
    const hit = s.facts.find((e) => isRestatement(e.text, text));
    if (hit) {
      hit.hits++;
      hit.lastSeen = now;
      hit.confidence = Math.min(1, hit.confidence + 0.08);
      // keep the fuller wording; detail tends to accumulate as trust does
      if (text.length > hit.text.length * 1.25) hit.text = text.slice(0, 400);
    } else {
      s.facts.push({
        id: uid(), text: text.slice(0, 400), kind: f.kind,
        confidence: Math.min(1, Math.max(0.1, f.confidence ?? 0.6)),
        firstSeen: now, lastSeen: now, hits: 1,
      });
      added++;
    }
  }
  if (s.facts.length > MAX_FACTS) s.facts = rank(s.facts).slice(0, MAX_FACTS);
  persist();
  return added;
}

export function allFacts(): Fact[] {
  return rank(ensure().facts);
}

export function factCount(): number {
  return ensure().facts.length;
}

export function clearMemory() {
  store = { facts: [] };
  loaded = true;
  persist();
}

/**
 * The block handed to Elena when a session opens.
 *
 * Grouped by kind rather than listed flat, because a counselor holds a person as
 * areas of a life, not as a ranked list, and the grouping is what stops her
 * reciting it back.
 */
export function memoryBlock(budget = PROMPT_BUDGET): string {
  const facts = allFacts();
  if (!facts.length) return '';
  const order: FactKind[] = ['identity', 'relationship', 'history', 'body', 'pattern', 'feeling', 'goal', 'preference'];
  const label: Record<FactKind, string> = {
    identity: 'Who he is', relationship: 'The people in his life', history: 'What he has lived through',
    body: 'Body, health and sleep', pattern: 'Patterns you have noticed', feeling: 'How he feels',
    goal: 'What he wants', preference: 'How he likes to be worked with',
  };
  const out: string[] = [];
  let chars = 0;
  for (const k of order) {
    const rows = facts.filter((f) => f.kind === k);
    if (!rows.length) continue;
    const lines: string[] = [];
    for (const f of rows) {
      // an uncertain fact must be readable as uncertain, or she will assert it back
      const hedge = f.confidence < 0.45 ? ' (you are not sure of this)' : '';
      const line = `- ${f.text}${hedge}`;
      if (chars + line.length > budget) break;
      chars += line.length;
      lines.push(line);
    }
    if (lines.length) out.push(`${label[k]}:\n${lines.join('\n')}`);
  }
  return out.join('\n\n');
}

/* ─────────────── learning ─────────────── */

const EXTRACT_SYSTEM = `You keep a counselor's private notes on one client. Return strict JSON:
{"facts": [{"text": string, "kind": string, "confidence": number}]}

Record only DURABLE things about the client that would still matter in six months: who he is, the people in his life, what he has lived through, his body and health, the patterns he repeats, what he wants, and how he likes to be worked with.

kind is one of: identity, relationship, history, pattern, feeling, goal, preference, body.
confidence is 0-1: 0.9 if he stated it plainly, 0.5 if implied, 0.3 if you are inferring.

Write each fact as one short third-person sentence in HIS words and HIS framing, not clinical language. "He goes quiet when his wife raises money" — not "Client exhibits avoidance behaviour in financial discussions".

Return {"facts": []} when nothing durable was said. Most small talk yields nothing; that is the normal case and an empty list is a correct answer. Never record what the counselor said, never record passing moods, never invent detail that was not said.`;

interface Extracted { facts: { text: string; kind: string; confidence: number }[] }

function coerce(raw: Extracted | null | undefined) {
  return (raw?.facts ?? [])
    .filter((f) => f && typeof f.text === 'string' && f.text.trim())
    .map((f) => ({
      text: f.text.trim(),
      kind: (KINDS.includes(f.kind) ? f.kind : 'pattern') as FactKind,
      confidence: Number.isFinite(f.confidence) ? f.confidence : 0.6,
    }));
}

/**
 * Learn from a finished exchange. Fire-and-forget: memory must never be able to
 * break, slow, or delay a session.
 */
export function learnFromExchange(said: string, reply: string) {
  if (!said || said.trim().length < 12) return; // "yeah", "mm", "ok" carry nothing
  void geminiJson<Extracted>(EXTRACT_SYSTEM, `CLIENT SAID:\n${said}\n\nCOUNSELOR REPLIED:\n${reply}`)
    .then((j) => { const f = coerce(j); if (f.length) mergeFacts(f); })
    .catch(() => {});
}

/**
 * Learn while he is still talking.
 *
 * This is the part that runs in parallel with speech. The socket already sends an
 * incremental transcript of the client as he speaks, so once enough has arrived to
 * be worth anything, extraction starts on it — off the reply path entirely, so it
 * costs the conversation nothing and the memory is current by the time the turn ends.
 */
let liveBuf = '';
let liveTimer: ReturnType<typeof setTimeout> | null = null;
let liveInFlight = false;

export function noteWhileSpeaking(delta: string, minWords = 18, quietMs = 900) {
  liveBuf += delta;
  if (liveTimer) clearTimeout(liveTimer);
  if (liveBuf.trim().split(/\s+/).length < minWords) return;
  // wait for a breath before spending a call, so a long sentence is not extracted
  // five times as it is being said
  liveTimer = setTimeout(() => {
    if (liveInFlight) return;
    const text = liveBuf.trim();
    liveBuf = '';
    liveInFlight = true;
    void geminiJson<Extracted>(EXTRACT_SYSTEM, `CLIENT SAID:\n${text}`)
      .then((j) => { const f = coerce(j); if (f.length) mergeFacts(f); })
      .catch(() => {})
      .finally(() => { liveInFlight = false; });
  }, quietMs);
}

/** Drop anything half-collected, e.g. when a session ends mid-sentence. */
export function resetLiveBuffer() {
  liveBuf = '';
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = null;
}

/**
 * Compaction: merge near-duplicates that slipped past the local check, resolve
 * contradictions, and retire what no longer holds. Runs in the background between
 * sessions, never during one.
 */
export async function compact(): Promise<{ before: number; after: number }> {
  const s = ensure();
  const before = s.facts.length;
  if (before < 24) return { before, after: before };
  const listed = rank(s.facts).map((f, i) => `${i}|${f.kind}|${f.text}`).join('\n');
  try {
    const j = await geminiJson<{ merged: { text: string; kind: string; confidence: number }[]; dropped: number[] }>(
      `You are tidying a counselor's private notes on one client. Return strict JSON:
{"merged": [{"text": string, "kind": string, "confidence": number}], "dropped": number[]}

"merged" is the FULL corrected set of notes, rewritten. Combine notes that say the same thing in different words into one fuller note. When two notes contradict, keep the one that is more recent or more specific and drop the other. Keep every distinct fact — losing information is worse than keeping a duplicate. Never invent anything not present in the input.
"dropped" is the indices you removed as duplicates or as no longer true.`,
      `NOTES (index|kind|text):\n${listed}`,
    );
    const merged = coerce({ facts: j.merged });
    // never let a bad tidy-up destroy the store: a result that lost most of the
    // facts is treated as a failed pass, not as the new truth
    if (merged.length >= Math.floor(before * 0.5)) {
      const now = Date.now();
      const old = new Map(s.facts.map((f) => [f.text, f]));
      s.facts = merged.map((f) => {
        const prev = old.get(f.text);
        return {
          id: prev?.id ?? uid(), text: f.text, kind: f.kind, confidence: f.confidence,
          firstSeen: prev?.firstSeen ?? now, lastSeen: prev?.lastSeen ?? now, hits: prev?.hits ?? 1,
        };
      });
      s.lastCompacted = now;
      persist();
    }
  } catch { /* a failed tidy-up leaves the notes exactly as they were */ }
  return { before, after: s.facts.length };
}

/* ─────────────── one-time migration off mem0 ─────────────── */

/**
 * Pull everything mem0 holds, once, then never call it again. Nothing is deleted
 * there; it is simply no longer read from or written to.
 */
export async function migrateFromMem0(fetchAll: () => Promise<string[]>): Promise<number> {
  const s = ensure();
  if (s.migratedFromMem0) return 0;
  try {
    const rows = await fetchAll();
    // mem0 stored a bare sentence with no kind, so everything lands as a pattern
    // and is re-sorted by the next compaction pass
    const added = mergeFacts(rows.filter(Boolean).map((text) => ({ text, kind: 'pattern' as FactKind, confidence: 0.6 })));
    s.migratedFromMem0 = true;
    persist();
    return added;
  } catch {
    return 0; // try again next launch
  }
}
