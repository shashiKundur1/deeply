// Run the KB team's 24 probe queries against the real embedded corpus.
import fs from 'node:fs';
const KEY = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const DIM = 768;
const chunks = JSON.parse(fs.readFileSync(new URL('../src/assets/kb/chunks.json', import.meta.url)));
const vecBuf = fs.readFileSync(new URL('../src/assets/kb/vectors.bin', import.meta.url));
const vectors = new Float32Array(vecBuf.buffer, vecBuf.byteOffset, chunks.length * DIM);
const { probes } = JSON.parse(fs.readFileSync(new URL('./probes.json', import.meta.url)));

async function embedBatch(texts) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: texts.map((t) => ({ model: 'models/gemini-embedding-001', content: { parts: [{ text: t }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: DIM })) }),
  });
  return (await r.json()).embeddings.map((e) => {
    const v = e.values; const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
    return v.map((x) => x / n);
  });
}

function top(q, k = 4) {
  const scored = [];
  for (let i = 0; i < chunks.length; i++) {
    let dot = 0; for (let d = 0; d < DIM; d++) dot += vectors[i * DIM + d] * q[d];
    scored.push([dot, i]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, k).map(([s, i]) => ({ score: s, doc: chunks[i].d, text: chunks[i].t }));
}

// Judge RELEVANCE semantically: could a counselor answer this query from the retrieved context?
async function judge(query, hits) {
  const ctx = hits.map((h) => `[${h.doc}] ${h.text.slice(0, 900)}`).join('\n---\n');
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `QUERY: ${query}\n\nRETRIEVED CONTEXT:\n${ctx}` }] }],
      systemInstruction: { parts: [{ text: 'You judge retrieval quality for a counseling assistant. Return JSON {"sufficient": boolean (could a counselor give a substantively correct, useful answer to the QUERY using ONLY this context?), "reason": one short sentence}.' }] },
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const j = await r.json();
  return JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '{"sufficient":false,"reason":"judge error"}');
}

const qs = await embedBatch(probes.map((p) => p.query));
const verdicts = await Promise.all(probes.map(async (p, i) => ({ p, hits: top(qs[i]), v: await judge(p.query, top(qs[i])) })));
let passed = 0, failed = 0;
for (const { p, hits, v } of verdicts) {
  v.sufficient ? passed++ : failed++;
  if (!v.sufficient) console.log(` ✗ #${p.id} "${p.query.slice(0, 56)}" top=${hits[0].doc.slice(0, 34)}@${hits[0].score.toFixed(2)} — ${v.reason}`);
}
console.log(`kb-probes: ${passed}/${probes.length} sufficient`);
process.exit(failed > Math.ceil(probes.length * 0.15) ? 1 : 0); // allow <=15% misses
