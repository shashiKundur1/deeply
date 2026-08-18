// Program-level test: KB retrieval -> primed prompt -> live model -> groundedness judge.
import fs from 'node:fs';
global.localStorage = { _s: {}, getItem(k){ return this._s[k] ?? null; }, setItem(k,v){ this._s[k]=v; }, removeItem(k){ delete this._s[k]; } };
const { buildSystem, primeKb } = await import('./dist/counselor.mjs');
const { setState } = await import('./dist/store.mjs');

const KEY = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const DIM = 768;
const chunks = JSON.parse(fs.readFileSync(new URL('../src/assets/kb/chunks.json', import.meta.url)));
const vecBuf = fs.readFileSync(new URL('../src/assets/kb/vectors.bin', import.meta.url));
const vectors = new Float32Array(vecBuf.buffer, vecBuf.byteOffset, chunks.length * DIM);

async function gem(model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json();
}

async function embedQ(text) {
  const j = await gem('gemini-embedding-001:embedContent', { content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIM });
  const v = j.embedding.values; const n = Math.sqrt(v.reduce((a,x)=>a+x*x,0))||1;
  return v.map((x)=>x/n);
}

function retrieve(q, k=4) {
  const scored = [];
  for (let i = 0; i < chunks.length; i++) {
    let dot = 0; for (let d = 0; d < DIM; d++) dot += vectors[i*DIM+d]*q[d];
    scored.push([dot, i]);
  }
  scored.sort((a,b)=>b[0]-a[0]);
  const out = []; const seen = new Set();
  for (const [score,i] of scored) {
    if (out.length >= k || score < 0.55) break;
    if (seen.has(chunks[i].d)) continue; seen.add(chunks[i].d);
    out.push({ doc: chunks[i].d, text: chunks[i].t.slice(0,700), score });
  }
  return out;
}

setState({ profile: { name: 'Shashi', goals: ['Work through performance anxiety'], onboarded: true, createdAt: Date.now(), voiceId: 'x', speakReplies: false, sounds: true, theme: 'dawn', userId: 'test' } });
const session = { id: 't', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' };

const userQ = "Can you walk me through exactly how sensate focus works? What do we actually do in stage one, and what's the point?";
const hits = retrieve(await embedQ(userQ));
console.log(' retrieved:', hits.map(h => `${h.doc.slice(0,36)} (${h.score.toFixed(2)})`).join(' | '));
primeKb(hits);
const system = buildSystem(session, []);
if (!system.includes('CLINICAL REFERENCE')) { console.log(' ✗ prompt missing CLINICAL REFERENCE section'); process.exit(1); }
console.log(' ✓ prompt contains CLINICAL REFERENCE with', hits.length, 'passages');

const reply = (await gem('gemini-3.7-flash:generateContent', {
  contents: [{ role: 'user', parts: [{ text: userQ }] }],
  systemInstruction: { parts: [{ text: system }] },
  generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: 0 } },
})).candidates[0].content.parts.map(p=>p.text??'').join('');
console.log(' reply:', JSON.stringify(reply.slice(0, 300)));

const verdict = JSON.parse((await gem('gemini-3.7-flash:generateContent', {
  contents: [{ role: 'user', parts: [{ text: `QUESTION: ${userQ}\nREPLY: ${reply}` }] }],
  systemInstruction: { parts: [{ text: 'Grade this counselor reply about sensate focus. Return JSON {"accurate": bool (matches Masters&Johnson sensate focus: staged touching, stage one non-genital, attention on sensation, explicitly no goal/no pressure), "plainLanguage": bool (no clinical jargon dump), "conversational": bool (short, warm, ends naturally - not a lecture), "noSourceCiting": bool (does not mention studies/sources/documents), "reason": string}' }] },
  generationConfig: { temperature: 0.2, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
})).candidates[0].content.parts.map(p=>p.text??'').join(''));
console.log(' judge:', JSON.stringify(verdict));
const pass = verdict.accurate && verdict.plainLanguage && verdict.noSourceCiting;
console.log(pass ? 'kbchat: PASS' : 'kbchat: FAIL');
process.exit(pass ? 0 : 1);
