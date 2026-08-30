/**
 * The Personality Matrix: a living map of who this person is, built only out of
 * things he actually said.
 *
 * WHAT THE EVIDENCE ACTUALLY SUPPORTS, because this matters for how it is used.
 * LLM-inferred Big Five scores correlate with self-report at about r = 0.29
 * (range 0.22-0.33) — roughly what supervised models trained for the job manage
 * (Peters & Matz, PNAS Nexus / arXiv:2405.13052). That is a real signal and it is
 * a weak one. Worse, models score people toward the socially desirable end of every
 * dimension — more extraverted, less neurotic — across GPT-4, Claude 3, Llama 3 and
 * PaLM-2 (PNAS Nexus 3(12) pgae533). A number produced this way is a lens, never a
 * measurement, and it will flatter him if left unchecked.
 *
 * So the design puts the weight where the ground is firm:
 *
 *  - The graph is made of EVIDENCE-LINKED nodes. A node without something he said
 *    behind it is dropped on the way in. That part is not inference, it is citation.
 *  - The five trait dials exist, are marked as a lens, and are never spoken aloud to
 *    him as fact. They shape how Elena approaches him, not what she claims about him.
 *  - Confidence is carried and shown, so a guess never reads like a finding.
 *
 * The graph is what an agent uses to work between sessions, and what Settings draws.
 */
import { geminiJson } from './gemini';
import { allFacts } from './memory';
import { getState } from './store';

const KEY = 'deeply.matrix.v1';

export type NodeKind =
  | 'trait'        // a disposition: how he tends to be
  | 'value'        // what he holds to
  | 'fear'         // what he moves away from
  | 'strength'     // what he already does well, and can be built on
  | 'pattern'      // a loop he repeats
  | 'relationship' // a person and the shape of that bond
  | 'wound'        // something that happened and still costs him
  | 'desire'       // what he is moving toward
  | 'body';        // the physical: sleep, health, arousal, medication

export const NODE_KINDS: NodeKind[] = ['trait', 'value', 'fear', 'strength', 'pattern', 'relationship', 'wound', 'desire', 'body'];

export interface PNode {
  id: string;
  label: string;      // short, in his own framing
  kind: NodeKind;
  /** How central this is to him, 0-1. Drives size in the visual. */
  weight: number;
  /** How sure we are, 0-1, given the evidence. Drives opacity in the visual. */
  confidence: number;
  /** What he actually said. A node with nothing here does not get in. */
  evidence: string[];
  firstSeen: number;
  updatedAt: number;
}

export interface PEdge {
  from: string;
  to: string;
  /** How one leads to the other, in a few words. */
  label: string;
  strength: number; // 0-1
}

/**
 * The five dials. Held loosely on purpose: see the note at the top of this file.
 * Each is 0-1 where 0.5 means "no reason to think either way".
 */
export interface Traits {
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  /** Named plainly rather than "neuroticism", which is not a word to show a person. */
  emotionalVolatility: number;
}

export const TRAIT_LABELS: Record<keyof Traits, { name: string; low: string; high: string }> = {
  openness: { name: 'Openness', low: 'Prefers the familiar', high: 'Drawn to the new' },
  conscientiousness: { name: 'Follow-through', low: 'Moves by impulse', high: 'Finishes what he starts' },
  extraversion: { name: 'Outwardness', low: 'Refuels alone', high: 'Refuels around people' },
  agreeableness: { name: 'Accommodation', low: 'Holds his own line', high: 'Bends toward others' },
  emotionalVolatility: { name: 'Emotional weather', low: 'Even-keeled', high: 'Feels things hard' },
};

export interface Matrix {
  nodes: PNode[];
  edges: PEdge[];
  traits: Traits | null;
  /** Plain sentences on what is still unknown. Drives what Elena gets curious about. */
  gaps: string[];
  updatedAt: number;
  /** How many facts existed last time this was built, so it is not rebuilt for nothing. */
  builtFromFacts: number;
}

const EMPTY: Matrix = { nodes: [], edges: [], traits: null, gaps: [], updatedAt: 0, builtFromFacts: 0 };
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp01 = (n: unknown, dflt = 0.5) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n as number)) : dflt);

export function getMatrix(): Matrix {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw);
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return EMPTY;
    const nodes: PNode[] = (Array.isArray(p.nodes) ? p.nodes : [])
      .filter((n: unknown) => !!n && typeof (n as PNode).label === 'string' && !!(n as PNode).label.trim())
      .map((n: PNode) => ({
        id: String(n.id ?? uid()),
        label: String(n.label).slice(0, 90),
        kind: (NODE_KINDS.includes(n.kind) ? n.kind : 'pattern') as NodeKind,
        weight: clamp01(n.weight, 0.5),
        confidence: clamp01(n.confidence, 0.5),
        evidence: (Array.isArray(n.evidence) ? n.evidence : []).filter((e: unknown) => typeof e === 'string').slice(0, 6),
        firstSeen: Number.isFinite(n.firstSeen) ? n.firstSeen : Date.now(),
        updatedAt: Number.isFinite(n.updatedAt) ? n.updatedAt : Date.now(),
      }));
    const ids = new Set(nodes.map((n) => n.id));
    const edges: PEdge[] = (Array.isArray(p.edges) ? p.edges : [])
      // an edge to a node that is gone would draw a line into empty space
      .filter((e: PEdge) => e && ids.has(e.from) && ids.has(e.to) && e.from !== e.to)
      .map((e: PEdge) => ({ from: e.from, to: e.to, label: String(e.label ?? '').slice(0, 60), strength: clamp01(e.strength, 0.5) }));
    const t = p.traits;
    const traits: Traits | null = t && typeof t === 'object' ? {
      openness: clamp01(t.openness), conscientiousness: clamp01(t.conscientiousness),
      extraversion: clamp01(t.extraversion), agreeableness: clamp01(t.agreeableness),
      emotionalVolatility: clamp01(t.emotionalVolatility),
    } : null;
    return {
      nodes, edges, traits,
      gaps: (Array.isArray(p.gaps) ? p.gaps : []).filter((g: unknown) => typeof g === 'string').slice(0, 8),
      updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
      builtFromFacts: Number.isFinite(p.builtFromFacts) ? p.builtFromFacts : 0,
    };
  } catch {
    return EMPTY;
  }
}

function save(m: Matrix) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* the graph is rebuildable; never fight for the write */ }
}

export function clearMatrix() { save(EMPTY); }

/* ─────────────── building it ─────────────── */

const BUILD_SYSTEM = `You are a counselor drawing a map of one client, to be used only by yourself.

You are given your own notes about him and the summaries of your sessions. Return strict JSON:
{"nodes":[{"label":string,"kind":string,"weight":number,"confidence":number,"evidence":[string]}],
 "edges":[{"from":string,"to":string,"label":string,"strength":number}],
 "traits":{"openness":number,"conscientiousness":number,"extraversion":number,"agreeableness":number,"emotionalVolatility":number},
 "gaps":[string]}

NODES. kind is one of: trait, value, fear, strength, pattern, relationship, wound, desire, body.
- label: at most eight words, in HIS framing, not clinical language. "Being seen as not enough" — not "Inadequacy schema".
- weight 0-1: how central this is to who he is.
- confidence 0-1: how sure you are. Be honest and be willing to be unsure.
- evidence: one to three short things from the notes that support it. THIS IS REQUIRED. A node you cannot evidence must not be returned at all. Do not invent a quote; paraphrase the note.
- 12 to 30 nodes. Include his strengths, not only his difficulties: a map made only of wounds is a false map and useless for building anything.

EDGES. from and to are node LABELS, exactly as written above. label says how one feeds the other, at most six words: "makes him withdraw", "he protects by joking". Only draw an edge you could explain out loud. 10 to 30 edges.

TRAITS. 0-1, where 0.5 means you genuinely have no reason to lean either way. Be honest rather than kind: research shows models like you systematically score people toward the flattering end of every dimension, so if the notes show low follow-through or high emotional weather, say so. Use 0.5 where the notes are silent — a guess dressed as a reading is worse than an admission.

GAPS. Up to six plain sentences about what you still do not know about him and would want to.

Never invent anything the notes do not support. Fewer, well-evidenced nodes beat a full-looking map.`;

interface BuildResult {
  nodes: { label: string; kind: string; weight: number; confidence: number; evidence: string[] }[];
  edges: { from: string; to: string; label: string; strength: number }[];
  traits: Record<string, number>;
  gaps: string[];
}

/**
 * Rebuild the map from everything currently known.
 *
 * Existing nodes keep their identity and their first-seen date when their label
 * survives, so the visual does not reshuffle every time and "known since" stays true.
 */
export async function rebuildMatrix(): Promise<Matrix> {
  const facts = allFacts();
  const s = getState();
  const sessions = s.sessions.filter((x) => x.endedAt);
  if (facts.length < 6) return getMatrix(); // nothing to draw a person out of yet

  const notes = facts.map((f) => `[${f.kind}] ${f.text}`).join('\n').slice(0, 24000);
  const history = sessions.slice(-14)
    .map((x) => `- ${x.summary ?? 'no summary'}${x.topics.length ? ` (${x.topics.join(', ')})` : ''}`)
    .join('\n').slice(0, 6000);
  const goals = s.profile.goals.length ? `\n\nWHAT HE SAID HE WANTS:\n- ${s.profile.goals.join('\n- ')}` : '';

  const prev = getMatrix();
  try {
    const j = await geminiJson<BuildResult>(BUILD_SYSTEM, `YOUR NOTES ON HIM:\n${notes}\n\nYOUR SESSION SUMMARIES:\n${history || '(none yet)'}${goals}`);
    const now = Date.now();
    const byLabel = new Map(prev.nodes.map((n) => [n.label.toLowerCase(), n]));

    const nodes: PNode[] = (j.nodes ?? [])
      .filter((n) => n && typeof n.label === 'string' && n.label.trim())
      // evidence is the whole point; an unevidenced node is an opinion
      .filter((n) => Array.isArray(n.evidence) && n.evidence.filter(Boolean).length > 0)
      .slice(0, 40)
      .map((n) => {
        const old = byLabel.get(n.label.trim().toLowerCase());
        return {
          id: old?.id ?? uid(),
          label: n.label.trim().slice(0, 90),
          kind: (NODE_KINDS.includes(n.kind as NodeKind) ? n.kind : 'pattern') as NodeKind,
          weight: clamp01(n.weight, 0.5),
          confidence: clamp01(n.confidence, 0.5),
          evidence: n.evidence.filter(Boolean).map((e) => String(e).slice(0, 220)).slice(0, 4),
          firstSeen: old?.firstSeen ?? now,
          updatedAt: now,
        };
      });

    const idOf = new Map(nodes.map((n) => [n.label.toLowerCase(), n.id]));
    const edges: PEdge[] = (j.edges ?? [])
      .map((e) => ({
        from: idOf.get(String(e.from ?? '').trim().toLowerCase()) ?? '',
        to: idOf.get(String(e.to ?? '').trim().toLowerCase()) ?? '',
        label: String(e.label ?? '').slice(0, 60),
        strength: clamp01(e.strength, 0.5),
      }))
      .filter((e) => e.from && e.to && e.from !== e.to)
      .slice(0, 60);

    const t = j.traits ?? {};
    const built: Matrix = {
      nodes,
      edges,
      traits: {
        openness: clamp01(t.openness), conscientiousness: clamp01(t.conscientiousness),
        extraversion: clamp01(t.extraversion), agreeableness: clamp01(t.agreeableness),
        emotionalVolatility: clamp01(t.emotionalVolatility),
      },
      gaps: (j.gaps ?? []).filter((g) => typeof g === 'string' && g.trim()).slice(0, 6),
      updatedAt: now,
      builtFromFacts: facts.length,
    };
    // a pass that came back near-empty is a failed pass, not a person who vanished
    if (built.nodes.length < 4 && prev.nodes.length >= 4) return prev;
    save(built);
    return built;
  } catch {
    return prev; // a failed rebuild leaves the map exactly as it was
  }
}

/** Whether enough has been learned since the last build to be worth rebuilding. */
export function matrixIsStale(): boolean {
  const m = getMatrix();
  const n = allFacts().length;
  if (n < 6) return false;
  if (!m.updatedAt) return true;
  return n - m.builtFromFacts >= 8 || Date.now() - m.updatedAt > 3 * 86400000;
}

/* ─────────────── what Elena is told ─────────────── */

/**
 * The map, written for the counselor reading it.
 *
 * The trait dials are deliberately rendered as leanings in words rather than as
 * numbers, because a number invites her to assert it and the number is not that
 * good. Weak signals are stated as weak signals.
 */
export function matrixBlock(): string {
  const m = getMatrix();
  if (!m.nodes.length) return '';
  const out: string[] = [
    'YOUR WORKING PICTURE OF HIM. This is your own formulation, built from your notes across every session. It is how you hold him in mind: it shapes what you ask, what you do not need to ask again, and where you tread carefully. Never read it out, never tell him you have a model of him, and never assert a low-confidence line as fact.',
  ];

  const byKind = (k: NodeKind) => m.nodes.filter((n) => n.kind === k).sort((a, b) => b.weight - a.weight);
  const section = (title: string, kinds: NodeKind[]) => {
    const rows = kinds.flatMap(byKind);
    if (!rows.length) return;
    out.push(`${title}:\n${rows.map((n) => {
      const hedge = n.confidence < 0.45 ? ' [tentative]' : n.confidence > 0.8 ? '' : ' [likely]';
      return `- ${n.label}${hedge}`;
    }).join('\n')}`);
  };
  section('What he is up against', ['fear', 'wound', 'pattern']);
  section('What he has to build on', ['strength', 'value']);
  section('What he is moving toward', ['desire']);
  section('The people in it', ['relationship']);
  section('Body and physical', ['body']);

  if (m.edges.length) {
    const label = (id: string) => m.nodes.find((n) => n.id === id)?.label ?? '';
    const lines = m.edges
      .sort((a, b) => b.strength - a.strength).slice(0, 14)
      .map((e) => `- ${label(e.from)} → ${e.label} → ${label(e.to)}`)
      .filter((l) => !l.startsWith('-  →'));
    if (lines.length) out.push(`How these feed each other (your formulation of the loop he is in):\n${lines.join('\n')}`);
  }

  if (m.traits) {
    const t = m.traits;
    const lean = (v: number, low: string, high: string) =>
      (v > 0.62 ? high : v < 0.38 ? low : null);
    const read = [
      lean(t.openness, 'prefers the familiar to the untried', 'goes toward new things readily'),
      lean(t.conscientiousness, 'starts more than he finishes', 'follows through once he commits'),
      lean(t.extraversion, 'refuels alone rather than in company', 'comes back to himself around people'),
      lean(t.agreeableness, 'holds his own line even when it costs him', 'bends toward what others need, often past his own'),
      lean(t.emotionalVolatility, 'stays fairly even when things move', 'feels things hard and fast'),
    ].filter(Boolean);
    if (read.length) {
      out.push(
        `HOW HE TENDS TO BE (a lens, not a measurement — inference of this kind runs about r=0.29 against what people say of themselves, and it errs toward flattery, so hold it loosely and drop it the moment he shows you otherwise):\n- ${read.join('\n- ')}`,
      );
    }
  }

  if (m.gaps.length) {
    out.push(`WHAT YOU STILL DO NOT KNOW, and would want to. Get curious about one of these only where it fits what he is already talking about, folded into the conversation, never as a question list:\n- ${m.gaps.join('\n- ')}`);
  }
  return out.join('\n\n');
}

export function matrixStats() {
  const m = getMatrix();
  return {
    nodes: m.nodes.length,
    edges: m.edges.length,
    evidence: m.nodes.reduce((a, n) => a + n.evidence.length, 0),
    updatedAt: m.updatedAt,
    confidence: m.nodes.length ? m.nodes.reduce((a, n) => a + n.confidence, 0) / m.nodes.length : 0,
  };
}
