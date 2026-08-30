/**
 * The history Dr. Elena is quietly building.
 *
 * A real sex therapist does not learn a client in one sitting. They take a
 * psychosexual history across many sessions: who this person is, how they grew
 * up, what they were taught about bodies and sex, what their health and habits
 * are, who they love and how, and what they actually do with their days. Each
 * answer changes what the next question should be.
 *
 * These domains follow the standard clinical shape (presenting concern, then
 * developmental, sexual, relational, medical and psychosocial history). Elena
 * fills them in conversation, never as a form, and the coverage number is for
 * her own sense of what she still does not know.
 */

export interface IntakeDomain {
  id: string;
  /** What Elena is trying to understand. */
  label: string;
  /** Written to her, in her own clinical voice: what a good picture here contains. */
  seeking: string;
  /** How early to reach for this. 1 = first sessions, 3 = only once trust is real. */
  depth: 1 | 2 | 3;
}

export const INTAKE_DOMAINS: IntakeDomain[] = [
  // ── who they are, day to day
  { id: 'basics', depth: 1, label: 'Everyday life',
    seeking: 'age, where they live and who with, work or study, what a normal weekday actually looks like' },
  { id: 'concern', depth: 1, label: 'What brought them here',
    seeking: 'the problem in their own words, when it started, how often, how it has changed, what they have already tried' },
  { id: 'goals', depth: 1, label: 'What better looks like',
    seeking: 'what they want to be true in three months, and how they would know it had happened' },
  { id: 'activities', depth: 1, label: 'What they actually do',
    seeking: 'hobbies, exercise, what they do to unwind, what they are good at, what they enjoy and have stopped enjoying, so practices can be built out of their real life instead of generic exercises' },
  { id: 'routine', depth: 1, label: 'Sleep, food, substances',
    seeking: 'sleep hours and quality, meals and appetite, caffeine, alcohol, tobacco, cannabis or other substances, and any recent change in these' },

  // ── health
  { id: 'medical', depth: 2, label: 'Physical health',
    seeking: 'diagnoses, medications and doses (especially SSRIs, blood pressure and diabetes medication, finasteride), surgeries, injuries, and when they last saw a doctor' },
  { id: 'mental', depth: 2, label: 'Mental health',
    seeking: 'anxiety, depression, OCD traits, past therapy or diagnosis, current medication, and how their mood runs across a week' },
  { id: 'body', depth: 2, label: 'Body and self-image',
    seeking: 'how they feel about their own body, comparisons they make, anything they avoid because of it' },

  // ── the sexual history proper
  { id: 'upbringing', depth: 2, label: 'What they were taught',
    seeking: 'family attitude to sex and nudity, religion or culture around it, whether it was ever discussed at home, school education, the first messages they absorbed about bodies and desire' },
  { id: 'childhood', depth: 3, label: 'Childhood and family',
    seeking: 'who raised them and what that felt like, warmth or its absence, parents\' relationship as a model, moves, losses, bullying, how safe childhood felt' },
  { id: 'firsts', depth: 3, label: 'Early sexual experience',
    seeking: 'first awareness of desire, when self-touch began and what they felt about it then, first partnered experience, age and circumstances, whether it felt wanted' },
  { id: 'current_sex', depth: 2, label: 'Sex life now',
    seeking: 'frequency alone and with a partner, what they do, what works, what does not, arousal, orgasm, pain, erection or lubrication difficulty, and whether it differs alone versus partnered' },
  { id: 'porn', depth: 3, label: 'Fantasy and pornography',
    seeking: 'use and frequency, escalation, whether it is used to cope, how it sits against real intimacy, and what they fantasise about without shame attached' },
  { id: 'orientation', depth: 3, label: 'Orientation and identity',
    seeking: 'who they are drawn to, how settled that feels, anything unspoken about identity' },

  // ── relationships
  { id: 'relationship', depth: 1, label: 'Partner and relationship',
    seeking: 'single or partnered, how long, how it is going, how conflict goes, how affection is expressed outside of sex' },
  { id: 'communication', depth: 2, label: 'Talking about sex',
    seeking: 'whether they can say what they want to a partner, what happens when they try, what is never said out loud' },
  { id: 'history_rel', depth: 3, label: 'Past relationships',
    seeking: 'significant past partners, how those ended, patterns across them, anything still unresolved' },

  // ── the heavy ground, only when trust is real
  { id: 'trauma', depth: 3, label: 'Difficult experiences',
    seeking: 'any coercion, assault, or experience they would call not okay, at any age; approached gently, never pressed, and always with the offer to leave it' },
  { id: 'shame', depth: 3, label: 'Secrets and shame',
    seeking: 'what they have never told anyone, what they fear is wrong with them, what they expect to be judged for' },
  { id: 'support', depth: 2, label: 'Support and risk',
    seeking: 'who they can talk to, how alone they feel, and any history of self-harm or hopelessness' },
];

export type IntakeFacts = Record<string, string>;

/**
 * The seeded list is a starting point, not the whole map. Elena opens new areas as
 * she meets this particular person: a specific fear, a job that eats their evenings,
 * a faith they were raised in. Those live alongside the seeded ones and count the
 * same, so the picture she is building is shaped by who they actually are.
 */
export function allDomains(custom: IntakeDomain[] = []): IntakeDomain[] {
  const seen = new Set(INTAKE_DOMAINS.map((d) => d.id));
  return [...INTAKE_DOMAINS, ...custom.filter((d) => d?.id && !seen.has(d.id))];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Accept only well-formed new domains, so a bad model reply cannot corrupt the map. */
export function cleanDomains(raw: unknown, existing: IntakeDomain[] = []): IntakeDomain[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set(allDomains(existing).map((d) => d.id));
  const out: IntakeDomain[] = [];
  for (const d of raw as Partial<IntakeDomain>[]) {
    const label = String(d?.label ?? '').trim();
    const seeking = String(d?.seeking ?? '').trim();
    if (label.length < 3 || seeking.length < 10) continue;
    const id = slug(String(d?.id ?? label));
    if (!id || taken.has(id)) continue;
    const depth = d?.depth === 1 || d?.depth === 2 || d?.depth === 3 ? d.depth : 2;
    taken.add(id);
    out.push({ id, label: label.slice(0, 60), seeking: seeking.slice(0, 300), depth });
  }
  return out.slice(0, 4); // a few per session, never a flood
}

/** Domains still unknown, easiest ground first. */
export function missingDomains(facts: IntakeFacts, custom: IntakeDomain[] = []): IntakeDomain[] {
  return allDomains(custom)
    .filter((d) => !(facts[d.id] ?? '').trim())
    .sort((a, b) => a.depth - b.depth);
}

/** How much of the picture Elena has, 0 to 100. */
export function coverage(facts: IntakeFacts, custom: IntakeDomain[] = []): number {
  const all = allDomains(custom);
  const known = all.filter((d) => (facts[d.id] ?? '').trim()).length;
  return all.length ? Math.round((known / all.length) * 100) : 0;
}

/** Merge newly learned facts, keeping the longer version when both exist. */
export function mergeFacts(prev: IntakeFacts, next: IntakeFacts, custom: IntakeDomain[] = []): IntakeFacts {
  const known = new Set(allDomains(custom).map((d) => d.id));
  const out: IntakeFacts = { ...prev };
  for (const [k, v] of Object.entries(next ?? {})) {
    const clean = (v ?? '').trim();
    if (!clean || !known.has(k)) continue;
    const old = (out[k] ?? '').trim();
    out[k] = clean.length >= old.length ? clean : old;
  }
  return out;
}

/* ─────────────────────────── exercises Elena writes ─────────────────────────── */

import type { ActivityDef, ActivityKind } from './activities';

/**
 * Elena can write an exercise for this one person: a memory to sit with, a
 * conversation to rehearse, a breathing pattern paced to their evening. The built-in
 * library is general; these are not. They appear in the Practice tab beside the
 * others and are run by the same player, so the shape has to be exactly right.
 */
export function cleanActivity(raw: unknown, existingIds: string[] = []): ActivityDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<ActivityDef>;
  const title = String(a.title ?? '').trim();
  const blurb = String(a.blurb ?? '').trim();
  if (title.length < 3 || blurb.length < 10) return null;

  const kind: ActivityKind = a.kind === 'timed' || a.kind === 'steps' || a.kind === 'journal' ? a.kind : 'journal';
  const strings = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : []).map((x) => String(x ?? '').trim()).filter((x) => x.length > 2).slice(0, max);

  const steps = strings(a.steps, 8);
  const prompts = strings(a.prompts, 8);
  const phases = (Array.isArray(a.phases) ? a.phases : [])
    .map((p) => (Array.isArray(p) ? p : []))
    .filter((p) => typeof p[0] === 'string' && Number(p[1]) > 0 && Number(p[1]) <= 120)
    .map((p) => [String(p[0]).slice(0, 40), Math.round(Number(p[1]))] as [string, number])
    .slice(0, 6);

  // a player with nothing to show would be a dead screen
  if (kind === 'journal' && !prompts.length) return null;
  if (kind === 'steps' && !steps.length) return null;
  if (kind === 'timed' && !phases.length) return null;

  const base = slug(title) || 'practice';
  const taken = new Set(existingIds);
  let id = `own_${base}`;
  for (let n = 2; taken.has(id); n++) id = `own_${base}_${n}`;

  const minutes = Math.min(60, Math.max(1, Math.round(Number(a.minutes) || 5)));
  return {
    id, title: title.slice(0, 60), minutes, kind,
    blurb: blurb.slice(0, 200),
    whyItHelps: String(a.whyItHelps ?? '').trim().slice(0, 300) || undefined,
    ...(steps.length ? { steps } : {}),
    ...(prompts.length ? { prompts } : {}),
    ...(phases.length ? { phases } : {}),
  };
}

/** Exercises Elena wrote are hers; the built-in ones are not. */
export const isOwnActivity = (id: string): boolean => id.startsWith('own_');
