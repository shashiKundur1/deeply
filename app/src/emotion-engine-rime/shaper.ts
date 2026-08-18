/**
 * The shaper: turns plain text plus an emotional register into delivery
 * instructions the TTS engine understands.
 *
 * It never adds, removes, or reorders a word.
 *
 * Method note. English does not mark importance with silence BEFORE a word; it
 * marks it with a pitch accent and extra duration on the already-stressed
 * syllable. So weight words are LENGTHENED by default, and only pre-paused where
 * a phrase boundary already licenses a pause. Pausing after a determiner, a
 * preposition, an auxiliary, or inside a fixed phrase is the single most reliable
 * way to make synthetic speech sound broken, so those positions are blocked.
 */
import {
  EMOTION_MAP, CAPS, CUES, WEIGHT_WORDS, COLLOCATIONS, NO_PAUSE_AFTER, STOP_WORDS,
  PRONUNCIATIONS, type Register, type RegisterSpec,
} from './emotion-map';

export interface Delivery {
  /** Text with <ms> pause tags and [bracketed] words for per-word lengthening. */
  text: string;
  /** Conventional speed multiplier; below 1.0 is slower. Adapters may invert. */
  speed: number;
  register: Register;
  /** One multiplier per [bracketed] span, in order, for inline speed control. */
  speedAlphas: number[];
  marks: { weight: number; echo: number; name: number; number: number; lengthened: number };
}

export interface ShapeOptions {
  /** Content words the speaker used, so echoing them back can be marked. */
  clientWords?: Set<string>;
  /** The listener's name, given a beat before it when addressed mid-sentence. */
  name?: string;
  /** Echo budget shared across a whole turn. */
  echoBudget?: { left: number };
}

const WEIGHT_SET = new Set(WEIGHT_WORDS);
const PAUSE_RE = /<\d{2,4}>/g;
const BRACKET_RE = /\[([^\]]+)\]/g;

/** Remove pause tags and lengthening brackets, leaving the plain words. */
export const stripMarkup = (s: string): string =>
  s.replace(PAUSE_RE, '').replace(BRACKET_RE, '$1').replace(/\s{2,}/g, ' ').trim();

/** Collapse runs of adjacent pause tags into one tag of the longest duration. */
function mergeTags(s: string): string {
  return s.replace(/(?:<(\d{2,4})>\s*){2,}/g, (run) => {
    const longest = Math.max(...[...run.matchAll(/<(\d{2,4})>/g)].map((m) => Number(m[1])));
    return `<${longest}> `;
  });
}

/** Choose a register from what the speaker said, falling back to the reply's own tone. */
export function pickRegister(clientText: string, replyText = ''): Register {
  for (const { register, re } of CUES) if (re.test(clientText)) return register;
  for (const { register, re } of CUES) if (re.test(replyText)) return register;
  return 'steady';
}

/** Content words worth echoing back, drawn from what the speaker said. */
export function contentWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/\b[a-z']{4,}\b/g) ?? []) {
    if (!STOP_WORDS.has(w)) out.add(w);
  }
  return out;
}

/** Respell words a TTS commonly mangles. Apply before any pause pass. */
export function applyPronunciations(text: string): string {
  return text.replace(/\b[A-Za-z]{4,}\b/g, (w) => PRONUNCIATIONS[w.toLowerCase()] ?? w);
}

const collocationSpans = (s: string): [number, number][] => {
  const spans: [number, number][] = [];
  for (const c of COLLOCATIONS) {
    for (const m of s.matchAll(new RegExp(c.replace(/ /g, '\\s+'), 'gi'))) {
      spans.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
    }
  }
  return spans;
};

/** A pause is licensed only where English permits a phrase boundary. */
function pauseLicensed(left: string, offset: number, spans: [number, number][], wordIndex: number): boolean {
  if (wordIndex < 2) return false;                                    // nothing to hold silence against
  if (spans.some(([a, b]) => offset > a && offset < b)) return false; // inside a fixed phrase
  if (/<\d{2,4}>\s*$/.test(left)) return false;                       // already a boundary
  return !NO_PAUSE_AFTER.some((re) => re.test(left));
}

/** Word-level pass: lengthening, licensed pauses, echoes, names, and digit grouping. */
function wordPass(
  sentence: string,
  spec: RegisterSpec,
  opts: ShapeOptions,
  marks: Delivery['marks'],
  alphas: number[],
): string {
  // helpline numbers in readable groups; ten isolated digits read as a countdown
  const withNumbers = sentence.replace(/\b(\d{7,12})\b/g, (m) => {
    marks.number++;
    return (m.match(/.{1,4}/g) ?? [m]).join(' ');
  });

  const spans = collocationSpans(withNumbers);
  const tokens = withNumbers.split(/(\s+)/);
  let weightUsed = 0;
  let echoUsed = 0;
  let wordIndex = 0;
  const out: string[] = [];

  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) { out.push(tok); continue; }
    const bare = tok.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase();
    const left = out.join('');
    const offset = left.length;
    let piece = tok;

    if (bare) {
      const insideCollocation = spans.some(([a, b]) => offset >= a && offset < b);
      const isWeight = WEIGHT_SET.has(bare) && !insideCollocation;
      const isEcho = !!opts.clientWords?.has(bare) && !STOP_WORDS.has(bare) && bare.length >= 4;
      const isName = !!opts.name && bare === opts.name.toLowerCase();

      if (isWeight && weightUsed < CAPS.weightPerSentence) {
        // primary emphasis: lengthen the word
        piece = piece.replace(/[\p{L}\p{N}']+/u, (w) => `[${w}]`);
        alphas.push(spec.lengthen);
        marks.lengthened++;
        weightUsed++;
        // secondary: a breath before it, only where a boundary allows
        if (spec.weight > 0 && pauseLicensed(left, offset, spans, wordIndex)) {
          piece = `<${spec.weight}> ${piece}`;
          marks.weight++;
        }
      } else if (isName && wordIndex > 0 && pauseLicensed(left, offset, spans, wordIndex)) {
        piece = `<${spec.echo}> ${piece}`;
        marks.name++;
      } else if (
        isEcho && spec.echo > 0 &&
        echoUsed < CAPS.echoPerSentence &&
        (opts.echoBudget?.left ?? CAPS.echoPerTurn) > 0 &&
        pauseLicensed(left, offset, spans, wordIndex)
      ) {
        piece = `<${spec.echo}> ${piece}`;
        marks.echo++;
        echoUsed++;
        if (opts.echoBudget) opts.echoBudget.left--;
      }
      wordIndex++;
    }
    out.push(piece);
  }
  return out.join('').replace(/\s{2,}/g, ' ');
}

/** Shape a complete turn using an explicit spec (any tag or register spec). */
export function shapeWithSpec(
  text: string,
  spec: RegisterSpec & { lead?: number },
  opts: ShapeOptions = {},
  register: Register = 'steady',
): Delivery {
  const marks = { weight: 0, echo: 0, name: 0, number: 0, lengthened: 0 };
  const speedAlphas: number[] = [];
  const clean = stripMarkup(text).replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', speed: spec.speed, register, marks, speedAlphas };

  const budget = opts.echoBudget ?? { left: CAPS.echoPerTurn };
  const sentences = clean.match(/[^.!?…]+[.!?…]*/g) ?? [clean];
  const out: string[] = [];
  if (spec.lead) out.push(`<${Math.round(spec.lead)}>`);

  sentences.forEach((raw, i) => {
    let s = raw.trim();
    if (!s) return;
    const isLast = i === sentences.length - 1;
    const isQuestion = /\?$/.test(s);
    if (spec.clause > 0) s = s.replace(/,\s+/g, `, <${spec.clause}> `);
    s = wordPass(s, spec, { ...opts, echoBudget: budget }, marks, speedAlphas);
    if (isQuestion && i > 0) out.push(`<${spec.beforeQuestion}>`);
    out.push(s);
    if (!isLast) out.push(`<${i === 0 ? spec.afterOpening : spec.sentence}>`);
  });

  return {
    text: mergeTags(out.join(' ')).replace(/\s{2,}/g, ' ').trim(),
    speed: spec.speed, register, marks, speedAlphas,
  };
}

/** Shape a complete turn. */
export function shape(text: string, register: Register, opts: ShapeOptions = {}): Delivery {
  const spec = EMOTION_MAP[register];
  const marks = { weight: 0, echo: 0, name: 0, number: 0, lengthened: 0 };
  const speedAlphas: number[] = [];
  const clean = stripMarkup(text).replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', speed: spec.speed, register, marks, speedAlphas };

  const budget = opts.echoBudget ?? { left: CAPS.echoPerTurn };
  const sentences = clean.match(/[^.!?…]+[.!?…]*/g) ?? [clean];
  const out: string[] = [];

  sentences.forEach((raw, i) => {
    let s = raw.trim();
    if (!s) return;
    const isLast = i === sentences.length - 1;
    const isQuestion = /\?$/.test(s);

    if (spec.clause > 0) s = s.replace(/,\s+/g, `, <${spec.clause}> `);
    s = wordPass(s, spec, { ...opts, echoBudget: budget }, marks, speedAlphas);

    if (isQuestion && i > 0) out.push(`<${spec.beforeQuestion}>`);
    out.push(s);
    if (!isLast) out.push(`<${i === 0 ? spec.afterOpening : spec.sentence}>`);
  });

  return {
    text: mergeTags(out.join(' ')).replace(/\s{2,}/g, ' ').trim(),
    speed: spec.speed, register, marks, speedAlphas,
  };
}

/** Pick the register from context and shape in one call. */
export function shapeForContext(clientText: string, replyText: string, name?: string): Delivery {
  return shape(replyText, pickRegister(clientText, replyText), {
    clientWords: contentWords(clientText),
    name,
  });
}

/** Streaming variant: shape one sentence as it arrives during live speech. */
export function shapeSentence(
  sentence: string,
  register: Register,
  isFirst: boolean,
  opts: ShapeOptions = {},
): Delivery {
  const spec = EMOTION_MAP[register];
  const marks = { weight: 0, echo: 0, name: 0, number: 0, lengthened: 0 };
  const speedAlphas: number[] = [];
  const clean = stripMarkup(sentence).trim();
  if (!clean) return { text: '', speed: spec.speed, register, marks, speedAlphas };
  let s = clean;
  if (spec.clause > 0) s = s.replace(/,\s+/g, `, <${spec.clause}> `);
  s = wordPass(s, spec, opts, marks, speedAlphas);
  return {
    text: mergeTags(`${s} <${isFirst ? spec.afterOpening : spec.sentence}>`).trim(),
    speed: spec.speed, register, marks, speedAlphas,
  };
}
