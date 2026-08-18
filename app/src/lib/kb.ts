/**
 * Clinical knowledge base retrieval — 92 open-licensed counseling/sex-therapy
 * documents (SAMHSA TIPs, PMC clinical papers, OER texts), pre-chunked and
 * pre-embedded (gemini-embedding-001, 768d, L2-normalized) at build time.
 */
import { ENV } from './env';

const DIM = 768;
const FLOOR = 0.55;

const chunksUrl = new URL('../assets/kb/chunks.json', import.meta.url).href;
const vectorsUrl = new URL('../assets/kb/vectors.bin', import.meta.url).href;

interface Chunk { d: string; t: string }
let loaded: Promise<{ chunks: Chunk[]; vectors: Float32Array }> | null = null;

function load() {
  if (!loaded) {
    loaded = (async () => {
      const [cRes, vRes] = await Promise.all([fetch(chunksUrl), fetch(vectorsUrl)]);
      const chunks = (await cRes.json()) as Chunk[];
      const vectors = new Float32Array(await vRes.arrayBuffer());
      return { chunks, vectors };
    })();
  }
  return loaded;
}

async function embedQuery(text: string): Promise<Float32Array | null> {
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${ENV.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: { parts: [{ text: text.slice(0, 4000) }] },
          taskType: 'RETRIEVAL_QUERY',
          outputDimensionality: DIM,
        }),
      },
    );
    if (!r.ok) return null;
    const v = (await r.json()).embedding?.values as number[] | undefined;
    if (!v) return null;
    let n = 0;
    for (const x of v) n += x * x;
    n = Math.sqrt(n) || 1;
    return Float32Array.from(v, (x) => x / n);
  } catch {
    return null;
  }
}

export interface KbHit { doc: string; text: string; score: number }

/** Top-k passages for a query; empty array on any failure (KB must never break a session). */
export async function kbRecall(query: string, k = 4, maxChars = 1600): Promise<KbHit[]> {
  try {
    const [{ chunks, vectors }, q] = await Promise.all([load(), embedQuery(query)]);
    if (!q) return [];
    const scores = new Float32Array(chunks.length);
    for (let i = 0; i < chunks.length; i++) {
      let dot = 0;
      const off = i * DIM;
      for (let d = 0; d < DIM; d++) dot += vectors[off + d] * q[d];
      scores[i] = dot;
    }
    const idx = [...scores.keys()].sort((a, b) => scores[b] - scores[a]);
    const out: KbHit[] = [];
    const seenDocs = new Set<string>();
    let chars = 0;
    for (const i of idx) {
      if (out.length >= k || scores[i] < FLOOR) break;
      const c = chunks[i];
      if (seenDocs.has(c.d)) continue; // one passage per document
      seenDocs.add(c.d);
      const text = c.t.slice(0, 700);
      if (chars + text.length > maxChars) continue;
      chars += text.length;
      out.push({ doc: c.d, text, score: scores[i] });
    }
    return out;
  } catch {
    return [];
  }
}
