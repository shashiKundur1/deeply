// Deeply KB pipeline: chunk corpus -> embed (gemini-embedding-001, 768d) -> app assets.
import fs from 'node:fs';
import path from 'node:path';

const KB_DIR = '/private/tmp/claude-501/-Users-shashi-Documents-projects-deeply/a562e350-b30f-4a94-b1c2-7369ce9bba85/scratchpad/kb';
const OUT_DIR = new URL('../app/src/assets/kb/', import.meta.url).pathname;
const KEY = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const DIM = 768, CHUNK = 1600, OVERLAP = 200;

fs.mkdirSync(OUT_DIR, { recursive: true });

// ---- chunk ----
const files = fs.readdirSync(KB_DIR).filter((f) => f.endsWith('.txt'));
const chunks = [];
for (const f of files) {
  const title = f.replace(/\.txt$/, '').replace(/-/g, ' ');
  const raw = fs.readFileSync(path.join(KB_DIR, f), 'utf8').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (raw.length < 400) continue;
  let pos = 0;
  while (pos < raw.length) {
    let end = Math.min(pos + CHUNK, raw.length);
    if (end < raw.length) {
      const brk = raw.lastIndexOf('\n\n', end);
      if (brk > pos + CHUNK * 0.5) end = brk;
      else {
        const dot = raw.lastIndexOf('. ', end);
        if (dot > pos + CHUNK * 0.5) end = dot + 1;
      }
    }
    const text = raw.slice(pos, end).trim();
    if (/[\p{L}]/u.test(text) && text.length > 200) chunks.push({ doc: title, text });
    if (end >= raw.length) break;
    pos = Math.max(end - OVERLAP, pos + 1);
  }
}
console.log(`chunked: ${chunks.length} chunks from ${files.length} docs`);

// ---- embed in batches ----
async function embedBatch(texts, task) {
  const body = {
    requests: texts.map((t) => ({
      model: 'models/gemini-embedding-001',
      content: { parts: [{ text: t.slice(0, 8000) }] },
      taskType: task,
      outputDimensionality: DIM,
    })),
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents?key=${KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (r.ok) {
      const j = await r.json();
      return j.embeddings.map((e) => e.values);
    }
    if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 2500 * (attempt + 1))); continue; }
    throw new Error(`embed ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  throw new Error('embed retries exhausted');
}

const B = 40;
const vectors = new Float32Array(chunks.length * DIM);
for (let i = 0; i < chunks.length; i += B) {
  const batch = chunks.slice(i, i + B);
  const embs = await embedBatch(batch.map((c) => `${c.doc}\n${c.text}`), 'RETRIEVAL_DOCUMENT');
  embs.forEach((v, k) => {
    // normalize for cosine-via-dot
    let n = 0;
    for (const x of v) n += x * x;
    n = Math.sqrt(n) || 1;
    for (let d = 0; d < DIM; d++) vectors[(i + k) * DIM + d] = v[d] / n;
  });
  process.stdout.write(`\rembedded ${Math.min(i + B, chunks.length)}/${chunks.length}`);
}
console.log();

// ---- write assets ----
fs.writeFileSync(path.join(OUT_DIR, 'chunks.json'), JSON.stringify(chunks.map((c) => ({ d: c.doc, t: c.text }))));
fs.writeFileSync(path.join(OUT_DIR, 'vectors.bin'), Buffer.from(vectors.buffer));
fs.writeFileSync(path.join(OUT_DIR, 'meta.json'), JSON.stringify({ dim: DIM, count: chunks.length, builtAt: new Date().toISOString(), docs: files.length }));
console.log(`assets: chunks.json ${(fs.statSync(path.join(OUT_DIR, 'chunks.json')).size / 1e6).toFixed(1)}MB, vectors.bin ${(fs.statSync(path.join(OUT_DIR, 'vectors.bin')).size / 1e6).toFixed(1)}MB`);
