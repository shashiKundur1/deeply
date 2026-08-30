// The Personality Matrix and the between-sessions agent.
//
// Offline. The parts that call Gemini are covered live; what is checked here is
// everything that must hold whatever the model returns: that a node without
// evidence never gets in, that a bad pass cannot wipe the map, that a corrupt
// store cannot take the screen down, and that the agent does bounded work.
import { app, reporter } from './harness.mjs';
const R = reporter('matrix');
const P = app.personality;
const A = app.agent;
const M = app.memory;

const KEY = 'deeply.matrix.v1';
const set = (o) => localStorage.setItem(KEY, JSON.stringify(o));
const node = (label, kind = 'pattern', over = {}) => ({
  id: label.replace(/\W/g, '').slice(0, 8), label, kind,
  weight: 0.6, confidence: 0.7, evidence: ['he said so'],
  firstSeen: 1, updatedAt: 2, ...over,
});

/* ───────── 1. A corrupt or hostile map must never break the screen ───────── */
{
  const cases = [
    ['not json', 'zzz{'],
    ['an array', '[]'],
    ['null', 'null'],
    ['nodes of the wrong type', '{"nodes":"three"}'],
    ['rows that are not nodes', '{"nodes":[null,3,{"nope":1},{"label":"  "}]}'],
    ['junk in every field', '{"nodes":[{"label":"Something","kind":"banana","weight":"heavy","confidence":null,"evidence":"lots"}]}'],
    ['edges pointing nowhere', '{"nodes":[' + JSON.stringify(node('A')) + '],"edges":[{"from":"A","to":"GHOST"},{"from":"ghost2","to":"A"}]}'],
  ];
  let ok = 0;
  for (const [, raw] of cases) {
    localStorage.setItem(KEY, raw);
    try {
      const m = P.getMatrix();
      const b = P.matrixBlock();
      if (Array.isArray(m.nodes) && Array.isArray(m.edges) && typeof b === 'string') ok++;
    } catch { /* counted below */ }
  }
  R.check('every malformed map is survivable', ok === cases.length, `${ok}/${cases.length}`);

  set({ nodes: [node('A'), node('B')], edges: [{ from: 'A', to: 'ZZZ', label: 'x', strength: 0.5 }] });
  R.check('an edge to a node that is gone is dropped', P.getMatrix().edges.length === 0);

  set({ nodes: [node('A')], edges: [{ from: 'A', to: 'A', label: 'self', strength: 0.5 }] });
  R.check('a node cannot point at itself', P.getMatrix().edges.length === 0);

  set({ nodes: [node('Weird', 'banana', { weight: 9, confidence: -4 })] });
  const n = P.getMatrix().nodes[0];
  R.check('an unknown kind falls back rather than breaking', P.NODE_KINDS.includes(n.kind), n.kind);
  R.check('weight and confidence are clamped', n.weight <= 1 && n.confidence >= 0, `${n.weight}/${n.confidence}`);
}

/* ───────── 2. What Elena is told ───────── */
{
  set({
    nodes: [
      node('Being seen as not enough', 'fear', { weight: 0.9, confidence: 0.9 }),
      node('Stays with hard things', 'strength', { weight: 0.7, confidence: 0.85 }),
      node('Might avoid his brother', 'pattern', { weight: 0.4, confidence: 0.3 }),
      node('Wants to feel wanted again', 'desire', { weight: 0.8, confidence: 0.75 }),
    ],
    edges: [],
    traits: { openness: 0.5, conscientiousness: 0.2, extraversion: 0.5, agreeableness: 0.9, emotionalVolatility: 0.5 },
    gaps: ['What his first experience of desire was like'],
    updatedAt: Date.now(), builtFromFacts: 20,
  });
  const b = P.matrixBlock();
  R.check('what he is up against is named', /Being seen as not enough/.test(b));
  R.check('his strengths are there too, not only the wounds', /Stays with hard things/.test(b));
  R.check('a shaky node is marked shaky', /Might avoid his brother \[tentative\]/.test(b));
  R.check('a solid node is not hedged', /Being seen as not enough\n/.test(b) || !/not enough \[/.test(b));
  R.check('she is told never to read it out', /[Nn]ever read it out/.test(b));

  R.check('a trait she has no read on is left unsaid', !/openness|Outwardness|refuels/i.test(b));
  R.check('a clear trait is given in words, not a number',
    /bends toward what others need/.test(b) && !/0\.9/.test(b));
  R.check('the traits carry their own health warning', /r=0\.29/.test(b) && /flattery|flatter/.test(b));
  R.check('what she still does not know drives curiosity', /first experience of desire/.test(b));

  set({ nodes: [], edges: [], traits: null, gaps: [], updatedAt: 0, builtFromFacts: 0 });
  R.check('an empty map adds nothing to the prompt', P.matrixBlock() === '');
}

/* ───────── 3. Staleness: rebuilt when it should be, not when it should not ───────── */
{
  localStorage.clear();
  M.clearMemory();
  R.check('nothing to draw from means nothing to rebuild', P.matrixIsStale() === false);

  M.mergeFacts(Array.from({ length: 12 }, (_, i) =>
    ({ text: `He mentioned the ${['balcony', 'commute', 'guitar', 'brother', 'fasting', 'promotion'][i % 6]} case ${'x'.repeat(i + 3)}`, kind: 'pattern', confidence: 0.7 })));
  R.check('a map that has never been drawn is stale', P.matrixIsStale() === true);

  set({ nodes: [node('A')], edges: [], traits: null, gaps: [], updatedAt: Date.now(), builtFromFacts: M.factCount() });
  R.check('a map drawn from what is known is not stale', P.matrixIsStale() === false);

  set({ nodes: [node('A')], edges: [], traits: null, gaps: [], updatedAt: Date.now(), builtFromFacts: M.factCount() - 9 });
  R.check('enough new learning makes it stale again', P.matrixIsStale() === true);

  set({ nodes: [node('A')], edges: [], traits: null, gaps: [], updatedAt: Date.now() - 5 * 86400000, builtFromFacts: M.factCount() });
  R.check('an old map goes stale on time alone', P.matrixIsStale() === true);
}

/* ───────── 4. Stats ───────── */
{
  set({
    nodes: [node('A', 'fear', { confidence: 0.9, evidence: ['x', 'y'] }), node('B', 'strength', { confidence: 0.5, evidence: ['z'] })],
    edges: [{ from: 'A', to: 'B', label: 'feeds', strength: 0.5 }],
    traits: null, gaps: [], updatedAt: 1, builtFromFacts: 2,
  });
  const st = P.matrixStats();
  R.check('it counts what it is holding', st.nodes === 2 && st.edges === 1 && st.evidence === 3,
    `${st.nodes}/${st.edges}/${st.evidence}`);
  R.check('average confidence is reported', Math.abs(st.confidence - 0.7) < 0.001, `${st.confidence}`);
}

/* ───────── 5. The agent does bounded work and never throws ───────── */
{
  localStorage.clear();
  M.clearMemory();
  const first = await A.runAgentPass({ force: true });
  R.check('a pass on an empty app still returns cleanly', Array.isArray(first.ran) && Array.isArray(first.skipped));
  R.check('it does not invent work to do', first.ran.length === 0, first.ran.join(','));

  const second = await A.runAgentPass();
  R.check('it will not run again straight away', second.skipped.includes('cooldown'));
  R.check('but it can be forced', !(await A.runAgentPass({ force: true })).skipped.includes('cooldown'));

  // a migration source that fails must not take the pass down with it
  const boom = async () => { throw new Error('mem0 is gone'); };
  const r = await A.runAgentPass({ force: true, mem0Pull: boom });
  R.check('a failing task is recorded, not thrown', Array.isArray(r.ran) && Array.isArray(r.skipped));
  R.check('nothing is left marked in flight after a pass', A.agentState().inFlight === null);
  R.check('passes are counted', A.agentState().runs >= 3, `${A.agentState().runs}`);
}

/* ───────── 6. The brief ───────── */
{
  localStorage.clear();
  R.check('no brief yet means nothing in the prompt', A.briefBlock() === '');
  R.check('and nothing to read', A.getBrief() === null);

  localStorage.setItem('deeply.agent.v1', JSON.stringify({
    brief: {
      focus: 'The gap between what he wants to say to Priya and what he says',
      because: 'He circled it twice last session and changed the subject both times',
      opening: 'You mentioned Sunday twice last time. What happened on Sunday?',
      curiousAbout: 'What closeness looked like in his own home growing up',
      suggestPractice: 'i-statement',
      writtenAt: Date.now(),
    },
  }));
  const b = A.briefBlock();
  R.check('the brief reaches the prompt', /gap between what he wants to say/.test(b));
  R.check('the reasoning comes with it', /circled it twice/.test(b));
  R.check('she is told to say it her own way, not read it', /not verbatim|own words/.test(b));
  R.check('she is told to drop it if he arrives with something else', /more alive/.test(b));

  localStorage.setItem('deeply.agent.v1', JSON.stringify({
    brief: { focus: 'stale plan', because: '', opening: '', curiousAbout: '', suggestPractice: '', writtenAt: Date.now() - 20 * 86400000 },
  }));
  R.check('a brief from three weeks ago is not used', A.getBrief() === null && A.briefBlock() === '');
}

process.exit(R.done() ? 1 : 0);
