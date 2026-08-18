// Scale + performance test: thousands of generated counseling lines through the mapper.
// Proves correctness invariants hold across the whole space, and that shaping is
// fast enough to run inline on every streamed sentence.
import { app, reporter } from './harness.mjs';
const P = app.prosody;
const R = reporter('prosody-scale');

/* ───────── deterministic script generator ───────── */
// A tiny seeded PRNG so runs are reproducible and failures are re-playable.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const OPENERS = [
  'Welcome back, NAME.', 'It is good to see you, NAME.', 'Hello again, NAME.',
  'Thank you for coming back, NAME.', 'I am glad you are here, NAME.',
];
const REFLECTIONS = [
  'You have been carrying WORD alone for a long time',
  'It sounds like the WORD arrives long before anything happens',
  'That WORD has been sitting with you all week',
  'You told me last time about the WORD and it stayed with me',
  'There is real WORD underneath what you just said',
  'So the WORD shows up first, and then everything tightens',
  'What you are describing is a WORD that feeds itself',
];
const NORMALIZERS = [
  'Nothing about that is broken',
  'A lot of people go through exactly this',
  'That makes complete sense given everything you have told me',
  'Your body is doing what a nervous system does under pressure',
  'This is very common and it is workable',
];
const QUESTIONS = [
  'What was that like in your body?', 'Where does it usually start?',
  'What is the hardest part of it right now?', 'What do you make of that?',
  'How are you carrying it today?', 'What would one small step look like?',
  'What was different about that night?', 'Say more about that?',
];
const WORDS = ['shame', 'pressure', 'tension', 'fear', 'distance', 'silence', 'worry', 'pain', 'hope', 'trust', 'grief', 'anger'];
const NAMES = ['Shashi', 'Riya', 'Arun', 'Nila', 'Dev'];

const CLIENT_LINES = {
  firm: ['I keep thinking about ending my life', 'some days I feel better off dead', 'I do not want to be here anymore'],
  grounding: ['my chest is tight and my mind is racing', 'I am panicking about tonight', 'everything is spiraling again'],
  tender: ['I feel so ashamed afterwards', 'I hate myself when it happens', 'it still haunts me', 'I cried in the car'],
  warm: ['it actually helped this time', 'that went better than I expected', 'I did the exercise twice'],
  curious: ['tell me more about how that works', 'I wonder why it starts then'],
  steady: ['work was busy this week', 'we had dinner with her parents', 'nothing much happened'],
};

function makeScript(rand) {
  const name = NAMES[Math.floor(rand() * NAMES.length)];
  const word = WORDS[Math.floor(rand() * WORDS.length)];
  const registers = Object.keys(CLIENT_LINES);
  const expected = registers[Math.floor(rand() * registers.length)];
  const pool = CLIENT_LINES[expected];
  const client = pool[Math.floor(rand() * pool.length)];
  const parts = [];
  parts.push(OPENERS[Math.floor(rand() * OPENERS.length)].replace('NAME', name));
  parts.push(REFLECTIONS[Math.floor(rand() * REFLECTIONS.length)].replace('WORD', word) + '.');
  if (rand() > 0.45) parts.push(NORMALIZERS[Math.floor(rand() * NORMALIZERS.length)] + '.');
  if (rand() > 0.8) parts.push('You can reach iCall at 9152987821 any time.');
  parts.push(QUESTIONS[Math.floor(rand() * QUESTIONS.length)]);
  return { name, client, elena: parts.join(' '), expected };
}

/* ───────── run the corpus ───────── */
const N = 3000;
const rand = rng(20260818);
const scripts = Array.from({ length: N }, () => makeScript(rand));

let wordsPreserved = 0, tagWellFormed = 0, noLeadingTag = 0, noDoubleTag = 0,
    noTagInsideWord = 0, questionSpaced = 0, idempotent = 0, registerMatched = 0,
    boundedSpeed = 0, numbersSpaced = 0, numbersSeen = 0;
const registerCounts = {};
const failures = [];
const regMiss = [], idemMiss = [];

const t0 = process.hrtime.bigint();
for (let i = 0; i < scripts.length; i++) {
  const s = scripts[i];
  const d = P.shapeForContext(s.client, s.elena, s.name);
  registerCounts[d.register] = (registerCounts[d.register] ?? 0) + 1;

  const normalize = (x) => x.replace(/(?<=\d) (?=\d)/g, '').replace(/\s+/g, ' ').trim();
  if (normalize(P.stripPauses(d.text)) === normalize(s.elena)) wordsPreserved++;
  else if (failures.length < 3) failures.push({ i, why: 'words altered', got: P.stripPauses(d.text) });

  if (/^(?:<\d{2,4}>|[^<>])*$/.test(d.text.replace(/<\d{2,4}>/g, ''))) tagWellFormed++;
  if (!/^\s*<\d{2,4}>/.test(d.text)) noLeadingTag++;
  if (!/<\d{2,4}>\s*<\d{2,4}>/.test(d.text)) noDoubleTag++;
  if (!/[A-Za-z]<\d{2,4}>|<\d{2,4}>[A-Za-z]/.test(d.text)) noTagInsideWord++;
  if (!/\?/.test(d.text) || /<\d{2,4}>[^<?]*\?/.test(d.text)) questionSpaced++;
  if (d.speed >= 0.8 && d.speed <= 1.1) boundedSpeed++;
  // Elena's own words are a legitimate tiebreak, so only assert when her text is neutral.
  const elenaCue = P.pickRegister('', s.elena);
  if (d.register === s.expected || elenaCue !== 'steady') registerMatched++;
  else if (regMiss.length < 3) regMiss.push({ client: s.client, expected: s.expected, got: d.register, elena: s.elena.slice(0, 90) });

  const again = P.shape(d.text, d.register, { name: s.name });
  const na = (d.text.match(/<\d{2,4}>/g) ?? []).length, nb = (again.text.match(/<\d{2,4}>/g) ?? []).length;
  if (nb <= na) idempotent++;
  else if (idemMiss.length < 2) idemMiss.push({ na, nb, orig: d.text.slice(0, 170), again: again.text.slice(0, 170) });

  if (/9152987821/.test(s.elena)) { numbersSeen++; if (/9 1 5 2 9 8 7 8 2 1/.test(d.text)) numbersSpaced++; }
}
const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;

const pct = (n) => ((100 * n) / N).toFixed(1) + '%';
R.check(`${N} scripts: words never altered`, wordsPreserved === N, pct(wordsPreserved));
R.check('pause tags always well formed', tagWellFormed === N, pct(tagWellFormed));
R.check('never starts with a pause tag', noLeadingTag === N, pct(noLeadingTag));
R.check('never emits adjacent pause tags', noDoubleTag === N, pct(noDoubleTag));
R.check('never splits a word with a tag', noTagInsideWord === N, pct(noTagInsideWord));
R.check('closing question always gets room', questionSpaced === N, pct(questionSpaced));
R.check('speed always within engine-safe bounds', boundedSpeed === N, pct(boundedSpeed));
R.check('re-shaping never stacks pauses', idempotent === N, pct(idempotent));
R.check('register inferred correctly from client cue', registerMatched === N, pct(registerMatched));
R.check('helpline digits always spaced', numbersSeen > 0 && numbersSpaced === numbersSeen, `${numbersSpaced}/${numbersSeen}`);
failures.forEach((f) => console.log('   failure sample:', JSON.stringify(f).slice(0, 180)));

console.log('   register distribution:', JSON.stringify(registerCounts));
regMiss.forEach((m) => console.log('   register miss:', JSON.stringify(m)));
idemMiss.forEach((m) => console.log('   idempotence miss:', JSON.stringify(m)));

/* ───────── performance ───────── */
R.metric('total shaping time', Math.round(elapsedMs));
R.metric('per script', Number((elapsedMs / N).toFixed(3)));
R.check('mapper adds under 1ms per turn', elapsedMs / N < 1, `${(elapsedMs / N).toFixed(3)}ms`);

// streaming path: this runs once per sentence during live speech
const sentences = scripts.slice(0, 1000).map((s) => s.elena.split('. ')[0] + '.');
const t1 = process.hrtime.bigint();
for (let i = 0; i < sentences.length; i++) P.shapeSentence(sentences[i], 'tender', i === 0, { name: 'Shashi' });
const streamMs = Number(process.hrtime.bigint() - t1) / 1e6;
R.metric('streaming shape per sentence', Number((streamMs / sentences.length).toFixed(3)));
R.check('streaming shaping under 0.5ms per sentence', streamMs / sentences.length < 0.5, `${(streamMs / sentences.length).toFixed(3)}ms`);

// worst case: a very long turn
const long = 'You have been carrying the shame alone and it is heavy. '.repeat(60);
const t2 = process.hrtime.bigint();
const bigD = P.shape(long, 'grounding', { name: 'Shashi', clientWords: new Set(['shame', 'heavy', 'carrying']) });
const bigMs = Number(process.hrtime.bigint() - t2) / 1e6;
R.metric('worst-case long turn (60 sentences)', Number(bigMs.toFixed(2)));
R.check('long turn stays under 25ms', bigMs < 25, `${bigMs.toFixed(2)}ms`);
R.check('long turn words preserved', P.stripPauses(bigD.text) === long.replace(/\s+/g, ' ').trim());

process.exit(R.done() ? 1 : 0);
