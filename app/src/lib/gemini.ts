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

/**
 * Nothing truncates her.
 *
 * The persona already tells her that length is hers to choose and that going long
 * is often exactly right. What did not match that was this layer: no output ceiling
 * was ever set, so the request took whatever default the API felt like, and when a
 * reply did hit the ceiling the stream simply stopped mid-thought and `MAX_TOKENS`
 * was read only to build an error string. She would stop talking in the middle of a
 * sentence and nothing noticed.
 *
 * So the ceiling is now set explicitly to the model's real maximum, and if she still
 * reaches it, she is handed her own unfinished words back and asked to carry on from
 * exactly where she stopped. To the listener it is one continuous answer, because the
 * deltas from every round go to the same place.
 */
const MAX_OUTPUT_TOKENS = 65536;
/** A bound on the carrying-on, so a model stuck in a loop cannot bill forever. */
const MAX_CONTINUATIONS = 4;
const CONTINUE = 'Carry on from exactly where you stopped, mid-sentence if that is where you stopped. '
  + 'Do not repeat any words you have already said, do not start again, do not summarise what you just said, '
  + 'and do not mention this instruction or that you were interrupted. Just keep talking.';

function body(opts: StreamOpts) {
  return JSON.stringify({
    contents: opts.messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    systemInstruction: { parts: [{ text: opts.system }] },
    generationConfig: {
      temperature: opts.temperature ?? 0.85,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // dynamic thinking: sharper clinical reasoning for ~0.6s more latency
      thinkingConfig: { thinkingBudget: -1 },
    },
  });
}

interface StreamResult { text: string; finish?: string }

async function streamOnce(model: string, opts: StreamOpts): Promise<StreamResult> {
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
  return { text: full, finish: finishReason };
}

/** She ran out of room, rather than running out of things to say. */
const truncated = (finish?: string) => /MAX_TOKENS|LENGTH/i.test(finish ?? '');

export async function geminiStream(opts: StreamOpts): Promise<string> {
  // Only fall back when nothing was emitted yet — a mid-stream retry would
  // re-speak/re-show the start of the reply from a different model.
  let sawDelta = false;
  const wrapped: StreamOpts = { ...opts, onDelta: (t) => { sawDelta = true; opts.onDelta(t); } };

  let res: StreamResult;
  try {
    res = await streamOnce(GEMINI_MODEL, wrapped);
  } catch (e) {
    if (opts.signal?.aborted || sawDelta) throw e;
    res = await streamOnce(GEMINI_FALLBACK_MODEL, wrapped);
  }

  let full = res.text;
  // She hit the ceiling mid-thought: give her back what she has said and let her
  // finish it. Every round streams into the same onDelta, so the caller, the screen
  // and the voice all see one unbroken answer.
  for (let round = 0; round < MAX_CONTINUATIONS && truncated(res.finish); round++) {
    if (opts.signal?.aborted) break;
    try {
      res = await streamOnce(GEMINI_MODEL, {
        ...wrapped,
        messages: [...opts.messages, { role: 'model', text: full }, { role: 'user', text: CONTINUE }],
      });
    } catch {
      break; // a failed continuation still leaves everything she did say
    }
    if (!res.text) break;
    full += res.text;
  }
  return full;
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
        // a truncated JSON reply does not parse, so give it room it will not need
        maxOutputTokens: MAX_OUTPUT_TOKENS,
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
