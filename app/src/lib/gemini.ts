import { ENV, GEMINI_MODEL, GEMINI_FALLBACK_MODEL } from './env';

export interface GemMsg {
  role: 'user' | 'model';
  text: string;
}

interface StreamOpts {
  system: string;
  messages: GemMsg[];
  temperature?: number;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

function body(opts: StreamOpts) {
  return JSON.stringify({
    contents: opts.messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    systemInstruction: { parts: [{ text: opts.system }] },
    generationConfig: {
      temperature: opts.temperature ?? 0.85,
      // dynamic thinking: sharper clinical reasoning for ~0.6s more latency
      thinkingConfig: { thinkingBudget: -1 },
    },
  });
}

async function streamOnce(model: string, opts: StreamOpts): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${ENV.GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body(opts),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  let blockReason: string | undefined;
  let finishReason: string | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      try {
        const j = JSON.parse(line.slice(6));
        blockReason ??= j.promptFeedback?.blockReason;
        finishReason = j.candidates?.[0]?.finishReason ?? finishReason;
        const t = j.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
        if (t) {
          full += t;
          opts.onDelta(t);
        }
      } catch {
        /* partial json line, ignore */
      }
    }
  }
  if (!full) throw new Error(`gemini empty stream (block=${blockReason ?? 'none'}, finish=${finishReason ?? 'none'})`);
  return full;
}

export async function geminiStream(opts: StreamOpts): Promise<string> {
  // Only fall back when nothing was emitted yet — a mid-stream retry would
  // re-speak/re-show the start of the reply from a different model.
  let sawDelta = false;
  const wrapped: StreamOpts = { ...opts, onDelta: (t) => { sawDelta = true; opts.onDelta(t); } };
  try {
    return await streamOnce(GEMINI_MODEL, wrapped);
  } catch (e) {
    if (opts.signal?.aborted || sawDelta) throw e;
    return await streamOnce(GEMINI_FALLBACK_MODEL, wrapped);
  }
}

/** Non-streaming JSON-mode call for summaries / structured extraction. */
export async function geminiJson<T>(system: string, prompt: string): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${ENV.GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      systemInstruction: { parts: [{ text: system }] },
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });
  if (!res.ok) throw new Error(`gemini json ${res.status}`);
  const j = await res.json();
  const text = j.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
  if (!text) {
    throw new Error(
      `gemini json empty (${j.promptFeedback?.blockReason ?? j.candidates?.[0]?.finishReason ?? 'no candidates'})`,
    );
  }
  return JSON.parse(text) as T;
}
