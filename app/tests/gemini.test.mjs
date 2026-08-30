// Reply length: nothing truncates her, and if she runs out of room she carries on.
//
// Entirely offline. fetch is replaced with a scripted server so the truncation path
// can be driven exactly, which is the only way to test a branch that depends on the
// model happening to hit its ceiling.
import { app, reporter } from './harness.mjs';
const R = reporter('gemini');
const G = app.gemini;

/** Build a fake SSE stream body from chunks, ending with a finishReason. */
function sse(chunks, finish) {
  const lines = chunks.map((t, i) => `data: ${JSON.stringify({
    candidates: [{ content: { parts: [{ text: t }] }, ...(i === chunks.length - 1 ? { finishReason: finish } : {}) }],
  })}\n`);
  const body = lines.join('');
  return {
    ok: true, status: 200,
    body: {
      getReader() {
        let sent = false;
        return {
          read: async () => (sent ? { done: true } : (sent = true, { done: false, value: new TextEncoder().encode(body) })),
        };
      },
    },
  };
}

const withServer = async (script, fn) => {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const step = script[Math.min(calls.length - 1, script.length - 1)];
    return sse(step.chunks, step.finish);
  };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
};

/* ───────── 1. Nothing caps her ───────── */
await withServer([{ chunks: ['All of it.'], finish: 'STOP' }], async (calls) => {
  await G.geminiStream({ system: 'S', messages: [{ role: 'user', text: 'hi' }], onDelta: () => {} });
  const cfg = calls[0].generationConfig;
  R.check('an output ceiling is set explicitly, not left to a default', cfg.maxOutputTokens > 0, `${cfg.maxOutputTokens}`);
  R.check('and it is the model\'s real maximum', cfg.maxOutputTokens >= 65536, `${cfg.maxOutputTokens}`);
});

/* ───────── 2. Running out of room is not the end of the sentence ───────── */
await withServer([
  { chunks: ['The thing about that night is that your body', ' had already decided before you'], finish: 'MAX_TOKENS' },
  { chunks: [' did, and that is not a failure of', ' will.'], finish: 'STOP' },
], async (calls) => {
  let streamed = '';
  const full = await G.geminiStream({ system: 'S', messages: [{ role: 'user', text: 'why' }], onDelta: (d) => { streamed += d; } });
  R.check('she carries on rather than stopping mid-thought', calls.length === 2, `${calls.length} requests`);
  R.check('the answer is one continuous piece',
    full === 'The thing about that night is that your body had already decided before you did, and that is not a failure of will.', full);
  R.check('what was streamed matches what was returned', streamed === full);
  R.check('nothing is repeated at the join', (full.match(/before you/g) ?? []).length === 1);

  const second = calls[1].contents;
  R.check('she is handed back her own unfinished words',
    second.some((c) => c.role === 'model' && /already decided before you$/.test(c.parts[0].text)));
  R.check('and told to carry on without restarting',
    /Carry on from exactly where you stopped/.test(second.at(-1).parts[0].text));
  R.check('and told not to mention it', /do not mention this instruction/.test(second.at(-1).parts[0].text));
});

/* ───────── 3. A model that never stops cannot bill forever ───────── */
await withServer([{ chunks: ['and then '], finish: 'MAX_TOKENS' }], async (calls) => {
  const full = await G.geminiStream({ system: 'S', messages: [{ role: 'user', text: 'go' }], onDelta: () => {} });
  R.check('carrying on is bounded', calls.length <= 6, `${calls.length} requests`);
  R.check('everything said along the way is still kept', full.length > 0 && /and then/.test(full));
});

/* ───────── 4. Stopping her stops the carrying on too ───────── */
await withServer([{ chunks: ['going'], finish: 'MAX_TOKENS' }], async (calls) => {
  const ac = new AbortController();
  const p = G.geminiStream({ system: 'S', messages: [{ role: 'user', text: 'go' }], onDelta: () => { ac.abort(); }, signal: ac.signal });
  await p.catch(() => {});
  R.check('an aborted turn does not keep generating', calls.length <= 2, `${calls.length} requests`);
});

/* ───────── 5. A failed continuation keeps what she did say ───────── */
{
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (url, init) => {
    n++;
    if (n === 1) return sse(['She said this much'], 'MAX_TOKENS');
    throw new Error('network gone');
  };
  const full = await G.geminiStream({ system: 'S', messages: [{ role: 'user', text: 'x' }], onDelta: () => {} });
  globalThis.fetch = real;
  R.check('a broken continuation does not throw away the first half', full === 'She said this much', full);
}

process.exit(R.done() ? 1 : 0);
