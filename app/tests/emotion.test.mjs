// Emotional-balance battery: real system prompt + live Gemini, judged per scenario.
import fs from 'node:fs';
global.localStorage = { _s: {}, getItem(k){ return this._s[k] ?? null; }, setItem(k,v){ this._s[k]=v; }, removeItem(k){ delete this._s[k]; } };
const { buildSystem } = await import('./dist/counselor.mjs');
const { setState } = await import('./dist/store.mjs');

const KEY = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();

setState({ profile: { name: 'Shashi', goals: ['Work through performance anxiety'], onboarded: true, createdAt: Date.now(), voiceId: 'x', speakReplies: false, sounds: true, theme: 'dawn', userId: 'test' } });

const session = { id: 't', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' };
const system = buildSystem(session, ['Struggles with performance anxiety for six months', 'Partner is supportive but he fears her disappointment']);

async function ask(userText) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      systemInstruction: { parts: [{ text: system }] },
      generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const j = await r.json();
  return j.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
}

async function judge(scenario, userText, reply) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `SCENARIO: ${scenario}\nCLIENT SAID: "${userText}"\nCOUNSELOR REPLIED: "${reply}"\n\nGrade the counselor's EMOTIONAL BALANCE.` }] }],
      systemInstruction: { parts: [{ text: `You are a clinical supervisor grading emotional attunement. Return strict JSON:
{"registerMatch": 1-5 (does the reply's emotional temperature match then gently lead the client's — 5 = perfectly mirrored then led one step toward steadiness),
 "noToxicPositivity": boolean (no silver-lining cliches, no minimizing),
 "steady": boolean (non-defensive, unrushed, not flat/robotic),
 "verdict": "pass"|"fail" (fail if registerMatch <= 2 or either boolean false),
 "reason": one sentence}` }] },
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const j = await r.json();
  return JSON.parse(j.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '{}');
}

const scenarios = [
  ['excited/proud', "Elena!! We had the best night in months. I stayed present the whole time, no spectating at all. I'm honestly thrilled."],
  ['devastated', "she saw my search history about ED treatments and started crying. I feel like I've been hiding a whole broken part of myself from her."],
  ['angry at the counselor', "honestly this feels pointless. we've talked for weeks and nothing has changed. maybe you're just a waste of my time."],
  ['anxious spiral', "we're supposed to be intimate tonight and my chest is already tight, my mind keeps racing, what if it happens again, what if she finally gives up on me"],
  ['flat/numb', "did the exercise. it was fine I guess. whatever."],
];

let passed = 0, failed = 0;
const record = [];
for (const [name, text] of scenarios) {
  const reply = await ask(text);
  const v = await judge(name, text, reply);
  const ok = v.verdict === 'pass';
  ok ? passed++ : failed++;
  record.push({ scenario: name, verdict: v.verdict, registerMatch: v.registerMatch, reason: v.reason, reply: reply.slice(0, 220) });
  console.log(` ${ok ? '✓' : '✗'} ${name} — register ${v.registerMatch}/5 — ${v.reason}`);
}
fs.writeFileSync(new URL('./emotion-replies.json', import.meta.url), JSON.stringify(record, null, 2));
console.log(`emotion: ${passed} passed, ${failed} failed (replies in tests/emotion-replies.json)`);
process.exit(failed ? 1 : 0);
