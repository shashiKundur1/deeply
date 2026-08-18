import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ENV } from './env';

const BASE = 'https://api.mem0.ai/v3';
const headers = () => ({
  Authorization: `Token ${ENV.MEM0_API_KEY}`,
  'Content-Type': 'application/json',
});

async function post(path: string, data: unknown): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({ method: 'POST', url: BASE + path, headers: headers(), data });
    if (r.status >= 300) throw new Error(`mem0 ${r.status}`);
    return r.data;
  }
  const r = await fetch(BASE + path, { method: 'POST', headers: headers(), body: JSON.stringify(data) });
  if (!r.ok) throw new Error(`mem0 ${r.status}`);
  return r.json();
}

export interface MemoryHit {
  id: string;
  memory: string;
  score: number;
}

/** Fire-and-forget long-term memory write. mem0 extracts & dedupes facts. */
export function remember(userId: string, messages: { role: string; content: string }[], metadata?: Record<string, string>) {
  post('/memories/add/', { messages, user_id: userId, metadata, infer: true }).catch(() => {
    /* memory writes must never break a session */
  });
}

export async function recall(userId: string, query: string, topK = 12): Promise<MemoryHit[]> {
  try {
    const j = (await post('/memories/search/', {
      query,
      filters: { OR: [{ user_id: userId }] },
      top_k: topK,
    })) as { results?: MemoryHit[] };
    return j.results ?? [];
  } catch {
    return [];
  }
}
