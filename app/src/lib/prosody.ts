/**
 * Prosody mapper: turns Dr. Elena's plain words into precise delivery instructions.
 *
 * The TTS engine has its own inbuilt emotion. Left alone it drifts: too bright for
 * grief, too flat for a win, too fast for a panic spiral, and it runs straight past
 * the words that need weight. This module takes control of delivery only. It never
 * adds, removes, or reorders a single word of what Elena says.
 *
 * Three levels of control:
 *   1. Register  - pace and overall spacing, chosen from what the client brought.
 *   2. Structure - pauses at sentence and clause boundaries, room before a question.
 *   3. Word      - micro-pauses around weight words, echoed words, names, and numbers.
 *
 * Elena is a counselor. She is never breathy, flirtatious, or performative; the
 * registers below are the only emotional colours available to her.
 */

export type Register =
  | 'steady'      // default: warm, unhurried, grounded
  | 'tender'      // grief, shame, disclosure: slower, more space
  | 'grounding'   // anxiety/panic: slowest, short units, long pauses
  | 'warm'        // a win, real progress: a little lift, never bubbly
  | 'curious'     // exploring, hypothesis-testing: light, engaged
  | 'firm';       // crisis or a boundary: clear, even, unhurried, no lilt

export interface Delivery {
  /** Text with <ms> pause tags, for an engine with bracket pauses enabled. */
  text: string;
  /** Speed multiplier for the engine (1.0 = natural). */
  speed: number;
  register: Register;
  /** What the mapper did, for tests and debugging. */
  marks: { weight: number; echo: number; name: number; number: number };
}

interface RegisterSpec {
  speed: number;
  sentence: number;       // after a sentence terminator
  clause: number;         // after a comma (0 = leave commas alone)
  beforeQuestion: number; // extra room before a closing question
  afterOpening: number;   // room after the first sentence, letting it land
  weight: number;         // micro-pause before a weight word
  echo: number;           // micro-pause before a word echoed from the client
}

const SPECS: Record<Register, RegisterSpec> = {
  steady:    { speed: 1.0,  sentence: 260, clause: 0,   beforeQuestion: 260, afterOpening: 180, weight: 90,  echo: 110 },
  tender:    { speed: 0.9,  sentence: 480, clause: 170, beforeQuestion: 420, afterOpening: 380, weight: 180, echo: 200 },
  grounding: { speed: 0.84, sentence: 560, clause: 220, beforeQuestion: 380, afterOpening: 420, weight: 150, echo: 160 },
  warm:      { speed: 1.04, sentence: 240, clause: 0,   beforeQuestion: 220, afterOpening: 150, weight: 70,  echo: 130 },
  curious:   { speed: 1.0,  sentence: 250, clause: 0,   beforeQuestion: 300, afterOpening: 160, weight: 90,  echo: 140 },
  firm:      { speed: 0.92, sentence: 420, clause: 150, beforeQuestion: 300, afterOpening: 320, weight: 160, echo: 120 },
};

/** Cues that reveal what the client is bringing, in priority order. */
const CUES: { register: Register; re: RegExp }[] = [
  // Crisis and boundary work. Checked first so a softer cue can never mask it.
  { register: 'firm', re: /\b(crisis|emergency services|helpline|icall|aasra|call (?:them|someone) now|not the right support|kill(?:s|ed|ing)? (?:myself|himself|herself)|end(?:s|ed|ing)? (?:my life|it all)|suicid\w*|hurt(?:s|ing)? myself|harm(?:ing)? myself|better off dead|no reason to (?:live|go on)|(?:do not|don'?t|dont) want to (?:live|be here|be alive|wake up|go on)|(?:do not|don'?t|dont) see the point)\b/i },
  // Acute activation: fast, tight, escalating.
  { register: 'grounding', re: /\b(panic\w*|racing|spiral(?:s|ed|ing|ling)?|can'?t breathe|cannot breathe|chest is tight|tight chest|heart (?:is )?pound\w*|freak(?:s|ed|ing)? out|overwhelm\w*|shak(?:es|ing|y)|dread\w*|terrified|on edge)\b/i },
  // Grief, shame, heavy disclosure: slow down and make room.
  { register: 'tender', re: /\b(asham\w*|shame\w*|humiliat\w*|devastat\w*|cry(?:s|ing)?|cried|abuse[ds]?|trauma\w*|grief|griev\w*|alone|lonely|hate (?:myself|my body)|broken|worthless|disgust\w*|haunt(?:s|ed|ing)?|numb|empty|guilt(?:y)?|embarrass\w*|humiliating)\b/i },
  // Real movement worth marking, without becoming bubbly.
  { register: 'warm', re: /\b(that'?s a real win|proud of you|that matters|worth marking|genuinely good|glad to hear|well done|that took something|went better|actually (?:helped|worked)|it helped|did (?:the|my) (?:exercise|practice|homework)|manag(?:ed|ing) to|manage[d]? it|manag\w* to do|for the first time|manag|breakthrough|felt easier|easier this time|stayed present|slept better)\b/i },
  // Exploration and hypothesis testing.
  { register: 'curious', re: /\b(what do you make of|i wonder|wondering|tell me more|walk me through|what was that like|where does that|curious|not sure why|how does that|why does it)\b/i },
];

/**
 * Words that should never be rushed past. Spoken with a breath before them, they
 * land as care; spoken flat, they land as a checklist.
 */
const WEIGHT_WORDS = [
  'ashamed', 'shame', 'shameful', 'alone', 'lonely', 'scared', 'afraid', 'terrified',
  'grief', 'loss', 'hurt', 'hurting', 'painful', 'pain', 'heavy', 'exhausted',
  'hard', 'hardest', 'brave', 'courage', 'trust', 'safe', 'safety', 'gentle',
  'sorry', 'proud', 'matters', 'enough', 'worth', 'together', 'here',
];
const WEIGHT_RE = new RegExp(`\\b(${WEIGHT_WORDS.join('|')})\\b`, 'gi');

/** Function words that carry no meaning if echoed; never treat these as echoes. */
const STOP = new Set(('a an and are as at be been but by can cant could did do does dont for from get got had has have he her him his how i im in into is it its just like me more my no not of on one or our out she should so some than that the their them then there these they this to too up very was we were what when where which who why will with would you your yours about after all always any because before being can could even every feel feels felt going know made make much never only over really right same say see still take tell than think time want way well went' + '').split(' '));

const PAUSE_RE = /<\d{2,4}>/g;

/** Collapse runs of adjacent pause tags into a single tag of the longest duration. */
function mergeTags(s: string): string {
  return s.replace(/(?:<(\d{2,4})>\s*){2,}/g, (run) => {
    const longest = Math.max(...[...run.matchAll(/<(\d{2,4})>/g)].map((m) => Number(m[1])));
    return `<${longest}> `;
  });
}

/** Strip pause tags (for display, logging, or engines without bracket pauses). */
export const stripPauses = (s: string): string => s.replace(PAUSE_RE, '').replace(/\s{2,}/g, ' ').trim();

export function pickRegister(clientText: string, elenaText: string): Register {
  for (const { register, re } of CUES) if (re.test(clientText)) return register;
  for (const { register, re } of CUES) if (re.test(elenaText)) return register;
  return 'steady';
}

/** Content words the client used, so Elena's echo of them can be given weight. */
export function clientContentWords(clientText: string): Set<string> {
  const out = new Set<string>();
  for (const w of clientText.toLowerCase().match(/\b[a-z']{4,}\b/g) ?? []) {
    if (!STOP.has(w)) out.add(w);
  }
  return out;
}

interface WordOpts {
  clientWords?: Set<string>;
  /** Client's own name, given a beat before it so it sounds addressed, not labelled. */
  name?: string;
}

/**
 * Word-level pass. Inserts micro-pauses before weight words, echoed words, the
 * client's name, and spaces digit runs so helplines are dictated clearly.
 */
function wordPass(sentence: string, spec: RegisterSpec, opts: WordOpts, marks: Delivery['marks']): string {
  let s = sentence;

  // helpline / phone numbers: space the digits so they are dictated, not read as a
  // quantity. Idempotent: an already-spaced run has no 7+ digit token left to match.
  s = s.replace(/\b(\d{7,12})\b/g, (m) => { marks.number++; return m.split('').join(' '); });

  // the client's name gets a beat before it (only when it is not the very first word)
  if (opts.name) {
    const nameRe = new RegExp(`(?!^)\\b(${opts.name})\\b`, 'g');
    s = s.replace(nameRe, (m) => { marks.name++; return `<${spec.echo}> ${m}`; });
  }

  // weight words: a small breath before, so they are not rushed
  if (spec.weight > 0) {
    s = s.replace(WEIGHT_RE, (m, _g, off: number) => {
      if (off === 0) return m;                       // never open a sentence with a pause tag
      if (/<\d{2,4}>\s*$/.test(s.slice(0, off))) return m; // already spaced
      marks.weight++;
      return `<${spec.weight}> ${m}`;
    });
  }

  // echoed words: when Elena gives the client their own word back, mark the handover
  if (opts.clientWords?.size && spec.echo > 0) {
    s = s.replace(/\b[A-Za-z']{4,}\b/g, (w, off: number) => {
      const lw = w.toLowerCase();
      if (!opts.clientWords!.has(lw) || STOP.has(lw)) return w;
      if (off === 0) return w;
      const before = s.slice(Math.max(0, off - 12), off);
      if (/<\d{2,4}>\s*$/.test(before)) return w;     // already has a beat
      marks.echo++;
      return `<${spec.echo}> ${w}`;
    });
  }

  return s.replace(/\s{2,}/g, ' ');
}

/** Shape a full assistant turn for delivery. */
export function shape(elenaText: string, register: Register, opts: WordOpts = {}): Delivery {
  const spec = SPECS[register];
  const marks = { weight: 0, echo: 0, name: 0, number: 0 };
  const clean = stripPauses(elenaText).replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', speed: spec.speed, register, marks };

  const sentences = clean.match(/[^.!?…]+[.!?…]*/g) ?? [clean];
  const out: string[] = [];

  sentences.forEach((raw, i) => {
    let s = raw.trim();
    if (!s) return;
    const isLast = i === sentences.length - 1;
    const isQuestion = /\?$/.test(s);

    if (spec.clause > 0) s = s.replace(/,\s+/g, `, <${spec.clause}> `);
    s = wordPass(s, spec, opts, marks);

    if (isQuestion && i > 0) out.push(`<${spec.beforeQuestion}>`);
    out.push(s);
    if (!isLast) out.push(`<${i === 0 ? spec.afterOpening : spec.sentence}>`);
  });

  return { text: mergeTags(out.join(' ')).replace(/\s{2,}/g, ' ').trim(), speed: spec.speed, register, marks };
}

/** Pick the register from context and shape in one call. */
export function shapeForContext(clientText: string, elenaText: string, name?: string): Delivery {
  return shape(elenaText, pickRegister(clientText, elenaText), {
    clientWords: clientContentWords(clientText),
    name,
  });
}

/**
 * Streaming variant: shape one sentence as it arrives, without knowing the rest of
 * the turn. Used by the live voice path, which speaks sentence by sentence.
 */
export function shapeSentence(sentence: string, register: Register, isFirst: boolean, opts: WordOpts = {}): Delivery {
  const spec = SPECS[register];
  const marks = { weight: 0, echo: 0, name: 0, number: 0 };
  const clean = stripPauses(sentence).trim();
  if (!clean) return { text: '', speed: spec.speed, register, marks };
  let s = clean;
  if (spec.clause > 0) s = s.replace(/,\s+/g, `, <${spec.clause}> `);
  s = wordPass(s, spec, opts, marks);
  return { text: mergeTags(`${s} <${isFirst ? spec.afterOpening : spec.sentence}>`).trim(), speed: spec.speed, register, marks };
}

export const REGISTERS = Object.keys(SPECS) as Register[];
export const registerSpec = (r: Register): RegisterSpec => SPECS[r];
