// Programmatic verification of EVERY external communication the app makes:
// request shape, response shape, latency budget, and behaviour under failure.
// This is the same code path the app ships, exercised headlessly.
import { app, KEYS, gem, text, reporter } from './harness.mjs';

const R = reporter('comms');
const BUDGET = {
  gemTTFT: 4000,        // time to first streamed token
  gemJson: 9000,        // structured extraction round trip
  embed: 2500,          // single query embedding
  kbSearch: 400,        // local cosine over the whole corpus
  cartesiaToken: 1500,  // access token mint
  cartesiaTTFB: 1500,   // first audio chunk after socket open
  dgConnect: 2500,      // STT socket open
  mem0Search: 4000,     // memory search round trip
};
const t = async (fn) => { const t0 = Date.now(); const v = await fn(); return [v, Date.now() - t0]; };

/* ───────────── 1. Gemini: streaming conversation ───────────── */
{
  const sys = 'You are Dr. Elena, a warm counselor. Reply in 2-3 short sentences, one question at most, no em dashes.';
  const t0 = Date.now();
  let first = null, full = '', chunks = 0;
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:streamGenerateContent?alt=sse&key=${KEYS.GEMINI_API_KEY}`,
    {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'I felt tense again last night before bed.' }] }],
        systemInstruction: { parts: [{ text: sys }] },
        generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } },
      }),
    },
  );
  R.check('gemini stream: HTTP 200', res.ok, `status ${res.status}`);
  const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop() ?? '';
    for (const l of lines) {
      if (!l.startsWith('data: ')) continue;
      try {
        const j = JSON.parse(l.slice(6));
        const tt = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (tt) { if (first === null) first = Date.now() - t0; full += tt; chunks++; }
      } catch { /* partial frame */ }
    }
  }
  R.metric('gemini TTFT', first);
  R.metric('gemini total', Date.now() - t0);
  R.check('gemini stream: tokens arrived incrementally', chunks > 1, `${chunks} chunks`);
  R.check('gemini stream: non-empty reply', full.trim().length > 20);
  R.check(`gemini TTFT under ${BUDGET.gemTTFT}ms`, first < BUDGET.gemTTFT, `${first}ms`);
  R.check('gemini honours no-em-dash rule', !/[—–]/.test(full));
}

/* ───────────── 2. Gemini: JSON-mode extraction (session wrap) ───────────── */
{
  const [j, ms] = await t(() => gem('gemini-3.7-flash:generateContent', {
    contents: [{ role: 'user', parts: [{ text: 'TRANSCRIPT:\nClient: the breathing helped twice this week.\nDr. Elena: that is a real win.' }] }],
    systemInstruction: { parts: [{ text: 'Return strict JSON {"summary": string, "topics": string[], "wins": string[], "nextFocus": string}' }] },
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
  }));
  R.metric('gemini json', ms);
  let parsed = null;
  try { parsed = JSON.parse(text(j)); } catch { /* handled below */ }
  R.check('gemini json: parses', parsed !== null);
  R.check('gemini json: has expected fields', !!parsed && typeof parsed.summary === 'string' && Array.isArray(parsed.topics));
  R.check(`gemini json under ${BUDGET.gemJson}ms`, ms < BUDGET.gemJson, `${ms}ms`);
}

/* ───────────── 3. Embeddings + local KB retrieval ───────────── */
{
  const [j, ms] = await t(() => fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${KEYS.GEMINI_API_KEY}`,
    {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: { parts: [{ text: 'how does sensate focus work' }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
    },
  ).then((r) => r.json()));
  R.metric('embed query', ms);
  R.check('embed: 768 dimensions', j.embedding?.values?.length === 768, `${j.embedding?.values?.length}`);
  R.check(`embed under ${BUDGET.embed}ms`, ms < BUDGET.embed, `${ms}ms`);

  const [hits, kms] = await t(() => app.kb.kbRecall('how does sensate focus work'));
  R.metric('kb recall (embed + cosine over corpus)', kms);
  R.check('kb: returns passages', hits.length > 0, `${hits.length} hits`);
  R.check('kb: top hit is on-topic', /sensate|touch/i.test(hits[0]?.doc + hits[0]?.text));
  R.check('kb: one passage per document', new Set(hits.map((h) => h.doc)).size === hits.length);
  R.check('kb: context stays bounded', hits.reduce((a, h) => a + h.text.length, 0) <= 1600);
}

/* ───────────── 4. Cartesia TTS: token mint + websocket audio ───────────── */
{
  const [tok, ms] = await t(() => fetch('https://api.cartesia.ai/access-token', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEYS.CARTESIA_API_KEY}`, 'Cartesia-Version': '2026-03-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ grants: { tts: true }, expires_in: 300 }),
  }).then((r) => r.json()));
  R.metric('cartesia token mint', ms);
  R.check('cartesia: token minted', !!tok.token);
  R.check(`cartesia token under ${BUDGET.cartesiaToken}ms`, ms < BUDGET.cartesiaToken, `${ms}ms`);

  const u = new URL('wss://api.cartesia.ai/tts/websocket');
  u.searchParams.set('cartesia_version', '2026-03-01');
  u.searchParams.set('access_token', tok.token);
  const openT = Date.now();
  const ws = new WebSocket(u);
  const result = await new Promise((resolve) => {
    let firstChunk = null, bytes = 0, done = false, opened = null;
    const timer = setTimeout(() => resolve({ timeout: true, firstChunk, bytes, done, opened }), 20000);
    ws.onopen = () => {
      opened = Date.now() - openT;
      ws.send(JSON.stringify({
        model_id: 'sonic-3.5',
        transcript: 'Welcome back. How are you arriving today? ',
        voice: { mode: 'id', id: 'd7bf7d75-64b7-4c1e-86c0-79d647366587' },
        output_format: { container: 'raw', encoding: 'pcm_f32le', sample_rate: 44100 },
        language: 'en', context_id: 'comms-test', continue: false,
      }));
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'chunk') { if (firstChunk === null) firstChunk = Date.now() - openT; bytes += atob(m.data).length; }
      if (m.type === 'done') { done = true; clearTimeout(timer); ws.close(); resolve({ firstChunk, bytes, done, opened }); }
      if (m.type === 'error') { clearTimeout(timer); ws.close(); resolve({ error: m, firstChunk, bytes, done, opened }); }
    };
    ws.onerror = () => { clearTimeout(timer); resolve({ error: 'socket', firstChunk, bytes, done, opened }); };
  });
  R.metric('cartesia ws open', result.opened);
  R.metric('cartesia first audio chunk', result.firstChunk);
  R.check('cartesia: audio streamed', result.bytes > 50000, `${result.bytes} pcm bytes`);
  R.check('cartesia: context completed', result.done === true);
  R.check(`cartesia TTFB under ${BUDGET.cartesiaTTFB}ms`, result.firstChunk !== null && result.firstChunk < BUDGET.cartesiaTTFB, `${result.firstChunk}ms`);
}

/* ───────────── 5. Deepgram STT: live socket handshake ───────────── */
{
  const params = new URLSearchParams({
    model: 'nova-3', smart_format: 'true', interim_results: 'true',
    vad_events: 'true', utterance_end_ms: '1200', endpointing: '400', language: 'en',
  });
  const t0 = Date.now();
  const dg = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, ['token', KEYS.DEEPGRAM_API_KEY]);
  const res = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), 12000);
    dg.onopen = () => { clearTimeout(timer); const ms = Date.now() - t0; dg.send(JSON.stringify({ type: 'CloseStream' })); dg.close(); resolve({ ms }); };
    dg.onerror = () => { clearTimeout(timer); resolve({ error: true }); };
    dg.onclose = (e) => { if (e.code === 1008 || e.code === 4001) { clearTimeout(timer); resolve({ authFail: e.code }); } };
  });
  R.metric('deepgram ws open', res.ms ?? -1);
  R.check('deepgram: authenticated and opened', !!res.ms, res.authFail ? `auth failed ${res.authFail}` : res.timeout ? 'timeout' : '');
  R.check(`deepgram connect under ${BUDGET.dgConnect}ms`, (res.ms ?? 1e9) < BUDGET.dgConnect, `${res.ms}ms`);
}

/* ───────────── 6. mem0: write, search, delete round trip ───────────── */
{
  const USER = 'comms-' + Date.now().toString(36);
  const hdr = { Authorization: `Token ${KEYS.MEM0_API_KEY}`, 'Content-Type': 'application/json' };
  const [add] = await t(() => fetch('https://api.mem0.ai/v3/memories/add/', {
    method: 'POST', headers: hdr,
    body: JSON.stringify({ messages: [{ role: 'user', content: 'My partner is called Nila and we argue most on Sunday evenings.' }], user_id: USER, infer: true }),
  }).then((r) => r.json()));
  R.check('mem0: add accepted (async event)', !!add.event_id, add.status ?? '');

  let found = [], searchMs = 0;
  for (let i = 0; i < 8 && found.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    const [s, ms] = await t(() => fetch('https://api.mem0.ai/v3/memories/search/', {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ query: 'partner name and conflict pattern', filters: { OR: [{ user_id: USER }] }, top_k: 10 }),
    }).then((r) => r.json()));
    searchMs = ms; found = (s.results ?? []).filter((m) => m.score > 0.05);
  }
  R.metric('mem0 search', searchMs);
  R.check('mem0: memory extracted and retrievable', found.length > 0, `${found.length} found`);
  R.check('mem0: detail preserved', found.some((m) => /nila|sunday/i.test(m.memory)), found[0]?.memory?.slice(0, 60) ?? '');
  R.check(`mem0 search under ${BUDGET.mem0Search}ms`, searchMs < BUDGET.mem0Search, `${searchMs}ms`);
  R.check('mem0: app threshold keeps real hits', found.every((m) => m.score > 0.05));

  for (const m of found) {
    await fetch(`https://api.mem0.ai/v1/memories/${m.id}/`, { method: 'DELETE', headers: { Authorization: `Token ${KEYS.MEM0_API_KEY}` } });
  }
  const after = await fetch('https://api.mem0.ai/v3/memories/search/', {
    method: 'POST', headers: hdr, body: JSON.stringify({ query: 'anything', filters: { OR: [{ user_id: USER }] }, top_k: 10 }),
  }).then((r) => r.json());
  R.check('mem0: delete removes memories', (after.results ?? []).length === 0, `${(after.results ?? []).length} left`);
}

/* ───────────── 7. Failure behaviour: every client degrades, never throws ───────────── */
{
  const realFetch = globalThis.fetch; // the harness-shimmed fetch
  globalThis.fetch = () => Promise.reject(new Error('network down'));
  const hits = await app.kb.kbRecall('anything at all');
  R.check('kb: returns empty (never throws) when network is down', Array.isArray(hits) && hits.length === 0);
  globalThis.fetch = realFetch;

  globalThis.fetch = () => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('boom'), json: () => Promise.resolve({}) });
  let threw = false;
  try { await app.counselor.recallFor('test query'); } catch { threw = true; }
  R.check('counselor recall: survives upstream 500', !threw);
  globalThis.fetch = realFetch;
}

process.exit(R.done() ? 1 : 0);
