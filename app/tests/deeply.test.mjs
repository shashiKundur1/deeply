// End to end, against the real APIs, with a real-shaped client.
//
// This is the suite that answers the actual complaints: does she remember, does she
// stop asking the same things, does she arrive with a plan, and does the first word
// come back fast. Everything runs the shipped modules; only the client is invented.
import { app, KEYS, reporter, gem, text } from './harness.mjs';
const R = reporter('deeply-e2e');
const { store, counselor, memory: M, personality: P, agent: A, liveVoice: L } = app;

const DAY = 86400000;
const now = Date.now();
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/* ── a client with a month behind him ── */
localStorage.clear();
M.clearMemory();
P.clearMatrix();
store.setState({
  profile: {
    ...store.getState().profile,
    name: 'Shashi', onboarded: true, userId: 'shashi', lang: 'en',
    goals: ['Feel wanted by my wife again', 'Stop freezing when it matters'],
  },
  sessions: [
    { id: 's1', startedAt: now - 26 * DAY, endedAt: now - 26 * DAY + 2.4e6, kind: 'intake', topics: ['intimacy', 'shame'], wins: [], messages: [],
      summary: 'First session. Described eight months of avoiding sex with Priya after one night he could not perform. Traced the avoidance to a fear of her disappointment rather than to desire.',
      nextFocus: 'What he believes her silence afterwards meant', moodPre: 3, moodPost: 5 },
    { id: 's2', startedAt: now - 19 * DAY, endedAt: now - 19 * DAY + 2.6e6, kind: 'regular', topics: ['performance', 'father'], wins: ['Told Priya he was scared'], messages: [],
      summary: 'Connected the freezing to his father calling him soft as a boy. First time he said out loud that he expects to be found wanting.',
      nextFocus: 'The gap between what he wants to say to Priya and what he says', moodPre: 4, moodPost: 6 },
    { id: 's3', startedAt: now - 11 * DAY, endedAt: now - 11 * DAY + 2.1e6, kind: 'regular', topics: ['communication'], wins: [], messages: [],
      summary: 'Rehearsed telling Priya what he needs. He got two sentences in and changed the subject, then noticed himself doing it.',
      nextFocus: 'Finishing the sentence he keeps abandoning', moodPre: 5, moodPost: 5 },
  ],
  homework: [{ id: 'h1', title: 'Say one unfinished sentence to Priya', detail: 'The one you keep stopping halfway through.', assignedAt: now - 11 * DAY, sessionId: 's3', status: 'pending' }],
  activityLogs: [{ id: 'a1', activityId: 'breathing', ts: now - 9 * DAY, note: 'calmer after' }],
});

/* ───────── 1. She learns durable things from real speech ───────── */
{
  const said = "I've been married to Priya for nine years. Last Sunday she reached for me and I made a joke and got out of bed. I do that every single time now. My father used to call me soft when I cried, and I think I still hear him.";
  await new Promise((resolve) => {
    M.mergeFacts([]); // ensure loaded
    counselor.memorizeExchange(said, 'That sounds like it costs you something every time.');
    setTimeout(resolve, 9000); // fire-and-forget by design; wait for the real call
  });
  const facts = M.allFacts();
  R.check('she learned something from what he actually said', facts.length >= 2, `${facts.length} notes`);
  const blob = facts.map((f) => f.text).join(' | ').toLowerCase();
  R.check('she caught the marriage', /priya|married|nine years|wife/.test(blob));
  R.check('she caught the pattern of deflecting', /joke|deflect|avoid|get out of bed|withdraw|humou?r/.test(blob), blob.slice(0, 200));
  R.check('she caught the father', /father|soft|cried/.test(blob));
  R.check('nothing she said was recorded as a fact about him',
    !/costs you something every time/i.test(blob));
  R.check('the notes are about him, in the third person', !/\bI am\b|\bI've\b/i.test(blob), blob.slice(0, 160));
}

/* ───────── 2. The working picture builds, and every point is evidenced ───────── */
//
// One exchange yields a handful of notes, and the map deliberately refuses to draw a
// person from fewer than six. A month of sessions is dozens, so the rest of that month
// is seeded here rather than paid for as thirty live extraction calls.
{
  M.mergeFacts([
    { text: 'He is 34 and works as a data engineer, mostly from home', kind: 'identity', confidence: 0.9 },
    { text: 'He and Priya have not had sex in about eight months', kind: 'relationship', confidence: 0.95 },
    { text: 'It started the night he could not perform and she said nothing afterwards', kind: 'history', confidence: 0.9 },
    { text: 'He reads her silence as disappointment rather than asking her', kind: 'pattern', confidence: 0.8 },
    { text: 'He expects to be found wanting, and said so out loud for the first time', kind: 'fear', confidence: 0.85 },
    { text: 'He told Priya he was scared, which he had never done before', kind: 'strength', confidence: 0.9 },
    { text: 'He sleeps badly the week before anything is reviewed at work', kind: 'body', confidence: 0.7 },
    { text: 'He stays with a hard conversation once he has started it', kind: 'strength', confidence: 0.75 },
    { text: 'He wants to feel wanted by his wife again', kind: 'desire', confidence: 0.95 },
    { text: 'He goes quiet rather than argue, then resents having gone quiet', kind: 'pattern', confidence: 0.8 },
    { text: 'He plays cricket on Sunday mornings and it is the one thing he protects', kind: 'identity', confidence: 0.8 },
    { text: 'He believes asking for what he wants makes him a burden', kind: 'value', confidence: 0.7 },
  ]);
  const m = await P.rebuildMatrix();
  R.check('a picture of him is drawn', m.nodes.length >= 6, `${m.nodes.length} nodes`);
  R.check('the points are joined up', m.edges.length >= 3, `${m.edges.length} edges`);
  R.check('EVERY point is built on something, none is an opinion',
    m.nodes.every((n) => n.evidence.length > 0), `${m.nodes.filter((n) => !n.evidence.length).length} unevidenced`);
  R.check('it is not made only of wounds',
    m.nodes.some((n) => n.kind === 'strength' || n.kind === 'value'),
    m.nodes.map((n) => n.kind).join(','));
  R.check('it notices what it still does not know', m.gaps.length >= 1, `${m.gaps.length} gaps`);
  R.check('the trait dials are populated', m.traits !== null);
  const labels = m.nodes.map((n) => n.label).join(' | ');
  R.check('the labels are in his language, not clinical jargon',
    !/schema|maladaptive|dysfunction|patholog|comorbid/i.test(labels), labels.slice(0, 220));
  R.metric('nodes drawn', m.nodes.length, '');
}

/* ───────── 3. She arrives with a plan she made on her own ───────── */
{
  const res = await A.runAgentPass({ force: true });
  R.check('the between-sessions pass did real work', res.ran.includes('brief'), `ran: ${res.ran.join(',') || 'nothing'}`);
  const b = A.getBrief();
  R.check('she decided what next session is for', !!b?.focus, b?.focus ?? '(none)');
  R.check('and why, from the evidence', !!b?.because && b.because.length > 15, b?.because ?? '');
  R.check('the plan is about HIM, not a generic counselling goal',
    /priya|father|sentence|joke|freez|soft|sunday|bed/i.test(`${b?.focus} ${b?.because} ${b?.opening}`),
    b?.focus ?? '');
  R.check('she has something she is still curious about', !!b?.curiousAbout, b?.curiousAbout ?? '');
}

/* ───────── 4. The prompt she actually runs on ───────── */
{
  const session = { id: 's4', startedAt: Date.now(), kind: 'regular', topics: [], wins: [], messages: [], topic: counselor.pickTopic() };
  const sys = counselor.buildSystem(session, []);
  R.check('her notes on him are in the prompt', /WHAT YOU REMEMBER ABOUT SHASHI/.test(sys));
  R.check('so is her working picture', /YOUR WORKING PICTURE OF HIM/.test(sys));
  R.check('so is the plan she made', /WHAT YOU DECIDED, BEFORE THIS SESSION/.test(sys));
  R.check('previous sessions are carried forward', /RECENT SESSIONS/.test(sys) && /eight months of avoiding/.test(sys));
  R.check('the open homework is there', /Say one unfinished sentence/.test(sys));
  R.check('the trait warning travels with the traits',
    !/HOW HE TENDS TO BE/.test(sys) || /r=0\.29/.test(sys));
  R.metric('system prompt', Math.round(sys.length / 1000), 'k chars');
  R.check('the prompt is nowhere near the context limit', sys.length < 90000, `${sys.length} chars`);
  globalThis.__sys = sys;
}

/* ───────── 5. Does she actually sound like she knows him? ───────── */
{
  const sys = globalThis.__sys;
  const opening = "Hi. Yeah, I don't know, same as always I guess.";
  const j = await gem('gemini-3.7-flash:generateContent', {
    contents: [{ role: 'user', parts: [{ text: opening }] }],
    systemInstruction: { parts: [{ text: sys }] },
    generationConfig: { temperature: 0.85 },
  });
  const reply = text(j).trim();
  R.check('she replies at all', reply.length > 20, reply.slice(0, 80));
  R.check('she does not open by re-asking what she already knows',
    !/what brings you here|tell me about yourself|what would you like to (talk about|work on) today\?*$/i.test(reply),
    reply.slice(0, 120));
  R.check('she shows she remembers something specific',
    /priya|father|sunday|sentence|joke|soft|freez|bed/i.test(reply), reply.slice(0, 160));
  R.check('she asks at most one thing', (reply.match(/\?/g) ?? []).length <= 1, `${(reply.match(/\?/g) ?? []).length} questions`);
  R.check('she never mentions having notes or a model of him',
    !/my notes|your (profile|matrix|graph)|the system|i have recorded|according to my/i.test(reply), reply.slice(0, 160));

  // an independent judge, because the checks above only catch the obvious failures
  const verdict = text(await gem('gemini-3.7-flash:generateContent', {
    contents: [{ role: 'user', parts: [{ text:
      `A counselor has seen this client for a month. He opened today with: "${opening}"\nShe replied: "${reply}"\n\n`
      + 'Judge her reply on three things, strictly:\n'
      + '1. CONTINUITY: does it show she remembers him specifically, rather than greeting a stranger?\n'
      + '2. NOT INTERROGATING: is it a human turn rather than a stack of questions or a checklist?\n'
      + '3. NOT REPETITIVE: does it move somewhere, rather than restating what he said back at him?\n'
      + 'Answer with exactly one line: PASS or FAIL, then a semicolon, then ten words of reason.' }] }],
    generationConfig: { temperature: 0 },
  })).trim();
  R.check('an independent judge passes the reply', /^PASS/i.test(verdict), verdict.slice(0, 120));
}

/* ───────── 6. The first word, on the real socket ───────── */
{
  const v = new L.LiveVoice({ apiKey: KEYS.GEMINI_API_KEY, speaker: L.LIVE_VOICES[0].id });
  v.setSystemPrompt(globalThis.__sys);
  const t0 = Date.now();
  const problem = await v.selfTest();
  R.check('the voice connects on the real key', problem === null, problem ?? '');
  R.metric('socket ready', Date.now() - t0);

  const runs = [];
  for (const q of ['I did the thing you asked. It went badly.', 'She just looked at me.']) {
    let first = null;
    const t1 = Date.now();
    v.onStateChange = (on) => { if (on && first === null) first = Date.now() - t1; };
    v.onText = () => {};
    const turn = v.ask(q).catch(() => {});
    while (first === null && Date.now() - t1 < 12000) await tick(30);
    await tick(400);
    v.interrupt();
    await turn;
    if (first !== null) runs.push(first);
    await tick(300);
  }
  const worst = Math.max(...runs);
  R.metric('first word (turn 1)', runs[0]);
  R.metric('first word (turn 2)', runs[1]);
  R.check('every turn starts speaking in under 2s', runs.length === 2 && worst < 2000, `worst ${worst}ms`);
  v.destroy();
}

process.exit(R.done() ? 1 : 0);
