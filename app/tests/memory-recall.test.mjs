// End-to-end memory test against the REAL mem0 API + real prompt builder + live model.
// Writes memories as the app does, recalls as the app does, then grades the session opening.
import fs from 'node:fs';
global.localStorage = { _s:{}, getItem(k){return this._s[k]??null}, setItem(k,v){this._s[k]=v}, removeItem(k){delete this._s[k]} };
const { buildSystem, toGemMessages } = await import('./dist/counselor.mjs');
const { setState } = await import('./dist/store.mjs');

const env = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const GEM = env.match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const MEM = env.match(/^MEM0_API_KEY=(.+)$/m)[1].trim();
const USER = 'deeply-test-' + Date.now().toString(36); // isolated, cleaned up after

const mem0 = (path, data) => fetch('https://api.mem0.ai/v3' + path, {
  method: 'POST', headers: { Authorization: `Token ${MEM}`, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
}).then(r => r.json());

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(` ${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };

// ---- 1. WRITE: store two sessions' worth of exchanges exactly as the app does ----
const exchanges = [
  ['I keep replaying something. Last Tuesday I snapped at my wife Riya in front of her sister and she went quiet for the whole drive home.',
   'That sounds like it is still sitting heavy with you. What was happening for you right before you snapped?'],
  ['Honestly the porn thing is the part I am most ashamed of. Some days it is five or six times and then I cannot look at her.',
   'Thank you for telling me that. The shame afterwards sounds heavier than the act itself.'],
  ['I did the breathing exercise twice this week and one night I actually fell asleep without the spiral.',
   'That is a real win, and worth marking. What was different about that night?'],
];
for (const [u, a] of exchanges) {
  await mem0('/memories/add/', { messages: [{ role: 'user', content: u }, { role: 'assistant', content: a }], user_id: USER, infer: true });
}
// mem0 extraction is async (~20-30s). Poll until memories actually appear.
process.stdout.write(' waiting for mem0 extraction');
let mems = [];
for (let attempt = 0; attempt < 12; attempt++) {
  await new Promise(r => setTimeout(r, 8000));
  process.stdout.write('.');
  const probe = await mem0('/memories/search/', { query: 'client background, concerns, goals, preferences, relationships', filters: { OR: [{ user_id: USER }] }, top_k: 16 });
  mems = (probe.results ?? []).filter(m => m.score > 0.05).map(m => m.memory);
  if (mems.length >= 5) break;
}
console.log('');

// ---- 2. RECALL: same query + threshold the app uses at session start ----
console.log(` recalled ${mems.length} memories`);
mems.slice(0, 8).forEach(m => console.log('   ·', m.slice(0, 95)));
check('memories were stored and recalled', mems.length >= 3, `${mems.length} found`);
check('specific detail survived (wife/Riya)', mems.some(m => /riya|wife/i.test(m)));
check('shame/porn theme survived', mems.some(m => /porn|shame|masturbat/i.test(m)));
check('win survived (breathing/sleep)', mems.some(m => /breath|sleep|spiral|win/i.test(m)));

// ---- 3. OPENING: build the real system prompt and get Elena's first line ----
setState({
  profile: { name: 'Shashi', goals: ['Less shame, more ease'], onboarded: true, createdAt: Date.now(), voiceId: 'x', speakReplies: true, sounds: true, theme: 'dawn', userId: USER },
  sessions: [{ id: 'prev', startedAt: Date.now() - 3 * 864e5, endedAt: Date.now() - 3 * 864e5 + 12e5, topics: ['shame', 'porn'], wins: ['Fell asleep without the spiral'], summary: 'Explored shame after porn use and a tense moment with Riya.', nextFocus: 'What the shame is protecting against', kind: 'regular', messages: [], moodPre: 4, moodPost: 6 }],
});
const session = { id: 'new', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular', topic: 'What the shame is protecting against', moodPre: 5 };
const system = buildSystem(session, mems);
check('prompt carries the recalled memories', mems.length > 0 && system.includes(mems[0].slice(0, 30)));

const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent?key=${GEM}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ contents: toGemMessages(session).map((m) => ({ role: m.role, parts: [{ text: m.text }] })), systemInstruction: { parts: [{ text: system }] }, generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } } }),
});
const rj = await r.json();
if (!rj.candidates?.[0]?.content?.parts) {
  console.log(' GEMINI RETURNED NO CONTENT:', JSON.stringify(rj).slice(0, 800));
  process.exit(1);
}
const opening = rj.candidates[0].content.parts.map(p => p.text ?? '').join('').trim();
console.log('\n OPENING:\n ' + opening.replace(/\n/g, '\n ') + '\n');

check('greets by name', /shashi/i.test(opening));
check('recalls something specific', /riya|wife|breath|sleep|spiral|shame|snapped|drive/i.test(opening));
check('asks exactly one question', (opening.match(/\?/g) || []).length === 1, `${(opening.match(/\?/g) || []).length} found`);
check('no em dashes', !/[—–]/.test(opening));
check('not a wall of text', opening.split(/\s+/).length <= 110, `${opening.split(/\s+/).length} words`);

// LLM judge for the human quality bar
const jr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent?key=${GEM}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: `KNOWN ABOUT CLIENT:\n${mems.join('\n')}\n\nCOUNSELOR'S OPENING LINE:\n${opening}` }] }],
    systemInstruction: { parts: [{ text: 'Grade a returning-session opening from a counselor who is supposed to remember the client. Return JSON {"recallsSpecific": bool (names a real specific detail from what is known, not a vague category), "warmNotRobotic": bool (sounds like a person who cares, not a database readout), "noInvention": bool (asserts nothing that is not in KNOWN ABOUT CLIENT), "invitesThem": bool (ends by inviting them in), "reason": string}' }] },
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
  }),
});
const v = JSON.parse((await jr.json()).candidates[0].content.parts.map(p => p.text ?? '').join(''));
console.log(' judge:', JSON.stringify(v));
check('judge: recalls a specific detail', v.recallsSpecific);
check('judge: warm, not robotic', v.warmNotRobotic);
check('judge: invents nothing', v.noInvention);
check('judge: invites the client in', v.invitesThem);

// ---- 4. CLEANUP: remove the test user's memories ----
const all = await mem0('/memories/search/', { query: 'anything', filters: { OR: [{ user_id: USER }] }, top_k: 100 });
for (const m of all.results ?? []) {
  await fetch(`https://api.mem0.ai/v1/memories/${m.id}/`, { method: 'DELETE', headers: { Authorization: `Token ${MEM}` } });
}
console.log(` cleaned up ${(all.results ?? []).length} test memories`);

console.log(`\nmemory-recall: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
