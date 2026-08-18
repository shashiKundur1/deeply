/**
 * Inline emotion tags, in the ElevenLabs style.
 *
 *   "[sad] I have been carrying this alone. [sigh] [hopeful] But today felt lighter."
 *
 * Rime has no inbuilt emotion tags, so every tag here is expressed through the
 * acoustics Rime actually exposes: rate, pause structure, per-word lengthening,
 * and a lead-in silence. Tags that Rime genuinely cannot perform (accents,
 * character voices, true loudness changes) are marked unsupported: they still
 * receive the nearest honest approximation, and the parser reports them so the
 * app can surface what was dropped rather than pretending.
 *
 * A tag applies from where it appears until the next tag or the end of the text.
 */
import { EMOTION_MAP, type Register, type RegisterSpec } from './emotion-map';

export interface TagSpec extends RegisterSpec {
  /** Silence inserted before the tagged span begins, in milliseconds. */
  lead: number;
  /** Text actually voiced for a body sound, or null when silence is better. */
  literal: string | null;
  /** False when Rime cannot honestly perform this tag. */
  supported: boolean;
}

/** Written by the tag-map build step; see tag-table.ts. */
export type TagTable = Record<string, TagSpec>;

const norm = (tag: string): string => tag.toLowerCase().replace(/[[\]]/g, '').trim();

export interface TaggedSpan {
  /** Text with tags removed. */
  text: string;
  /** Spec to speak it with. */
  spec: TagSpec;
  /** Tags that produced this spec, in order of appearance. */
  tags: string[];
}

export interface ParseResult {
  spans: TaggedSpan[];
  /** Tags found that the table does not know. */
  unknown: string[];
  /** Tags that Rime cannot honestly perform. */
  unsupported: string[];
}

const TAG_RE = /\[([a-z][a-z0-9 '\-]{1,44})\]/gi;

/** Does this text contain any inline tags? */
export const hasTags = (text: string): boolean => {
  TAG_RE.lastIndex = 0;
  return TAG_RE.test(text);
};

/** Remove every tag, leaving the words that will actually be spoken. */
export const stripTags = (text: string): string =>
  text.replace(TAG_RE, ' ').replace(/\s{2,}/g, ' ').trim();

const baseSpec = (register: Register): TagSpec => ({
  ...EMOTION_MAP[register],
  lead: 0,
  literal: null,
  supported: true,
});

/**
 * Later tags in a run refine earlier ones rather than replacing them outright, so
 * "[sad] [whispering]" is sad AND hushed. Numeric fields take the later value;
 * pauses take the longer; leads and literals accumulate.
 */
function combine(a: TagSpec, b: TagSpec): TagSpec {
  return {
    speed: Number(((a.speed + b.speed) / 2).toFixed(3)),
    sentence: Math.max(a.sentence, b.sentence),
    clause: Math.max(a.clause, b.clause),
    beforeQuestion: Math.max(a.beforeQuestion, b.beforeQuestion),
    afterOpening: Math.max(a.afterOpening, b.afterOpening),
    weight: Math.max(a.weight, b.weight),
    echo: Math.max(a.echo, b.echo),
    lengthen: Math.max(a.lengthen, b.lengthen),
    lead: a.lead + b.lead,
    literal: [a.literal, b.literal].filter(Boolean).join(' ') || null,
    supported: a.supported && b.supported,
    why: b.why || a.why,
  };
}

/**
 * Split tagged text into spans. Text before the first tag uses `fallback`.
 */
export function parseTags(text: string, table: TagTable, fallback: Register = 'steady'): ParseResult {
  const spans: TaggedSpan[] = [];
  const unknown: string[] = [];
  const unsupported: string[] = [];

  let cursor = 0;
  let current: TagSpec = baseSpec(fallback);
  let currentTags: string[] = [];
  let pending: { spec: TagSpec; tags: string[] } | null = null;

  const push = (raw: string, spec: TagSpec, tags: string[]) => {
    const body = raw.replace(/\s{2,}/g, ' ').trim();
    if (body) spans.push({ text: body, spec, tags: [...tags] });
  };

  TAG_RE.lastIndex = 0;
  for (const m of text.matchAll(TAG_RE)) {
    const at = m.index ?? 0;
    const before = text.slice(cursor, at);
    if (before.trim()) {
      push(before, current, currentTags);
      // once text has been emitted, a pending run of tags becomes the active spec
      if (pending) { current = pending.spec; currentTags = pending.tags; pending = null; }
    }
    cursor = at + m[0].length;

    const key = norm(m[1]);
    const spec = table[key];
    if (!spec) { unknown.push(m[1]); continue; }
    if (!spec.supported) unsupported.push(m[1]);

    // consecutive tags with no text between them combine
    if (pending) {
      pending = { spec: combine(pending.spec, spec), tags: [...pending.tags, m[1]] };
    } else if (before.trim()) {
      pending = { spec, tags: [m[1]] };
    } else {
      pending = { spec: currentTags.length ? combine(current, spec) : spec, tags: [...currentTags, m[1]] };
    }
  }

  if (pending) { current = pending.spec; currentTags = pending.tags; }
  const tail = text.slice(cursor);
  if (tail.trim()) push(tail, current, currentTags);
  if (!spans.length) push(stripTags(text), current, currentTags);

  return { spans, unknown, unsupported };
}

/** Every tag the table knows, for docs and settings screens. */
export const knownTags = (table: TagTable): string[] => Object.keys(table).map((t) => `[${t}]`).sort();

/** Tags the table knows but Rime cannot honestly perform. */
export const unsupportedTags = (table: TagTable): string[] =>
  Object.entries(table).filter(([, v]) => !v.supported).map(([k]) => `[${k}]`).sort();
