// KB retrieval quality — real embeddings, real corpus, terminal-level.
import fs from 'node:fs';
const KEY = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const DIM = 768;
const chunks = JSON.parse(fs.readFileSync(new URL('../src/assets/kb/chunks.json', import.meta.url)));
const vecBuf = fs.readFileSync(new URL('../src/assets/kb/vectors.bin', import.meta.url));
const vectors = new Float32Array(vecBuf.buffer, vecBuf.byteOffset, chunks.length * DIM);

async function embed(text) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: { parts: [{ text }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIM }),
  });
  const v = (await r.json()).embedding.values;
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

function top(q, k = 3) {
  const scored = [];
  for (let i = 0; i < chunks.length; i++) {
    let dot = 0;
    for (let d = 0; d < DIM; d++) dot += vectors[i * DIM + d] * q[d];
    scored.push([dot, i]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, k).map(([s, i]) => ({ score: s, doc: chunks[i].d, text: chunks[i].t }));
}

const probes = [
  ['how do I use open questions and reflective listening with a client', /oars|motivational|reflective|listening/i],
  ['what are the steps of the stop start technique for premature ejaculation', /stop.?start|ejaculat|semans/i],
  ['how does sensate focus work as a couples exercise', /sensate/i],
  ['my client is ambivalent about changing their behavior', /ambivalen|motivat|contemplat/i],
  ['structure of a brief cognitive behavioral therapy session', /cognitive|cbt/i],
  ['how to respond when a client resists or argues with the counselor', /resist|roll|discord|sustain talk|motivational/i],
  ['erectile problems caused by anxiety rather than physical issues', /erectile|anxiety|sexual/i],
  ['helping a client maintain change and prevent relapse', /maintenance|relapse|action/i],
];

let passed = 0, failed = 0;
for (const [query, expect] of probes) {
  const q = await embed(query);
  const hits = top(q);
  const ok = hits.some((h) => expect.test(h.doc) || expect.test(h.text));
  ok ? passed++ : failed++;
  console.log(` ${ok ? '✓' : '✗'} "${query.slice(0, 48)}…" → ${hits[0].doc.slice(0, 44)} (${hits[0].score.toFixed(2)})`);

}
console.log(`kb: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
