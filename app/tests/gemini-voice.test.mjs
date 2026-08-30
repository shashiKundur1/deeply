// Gemini TTS as a voice: real audio, plain text in, and — the part that matters
// for long replies — sentences played in the order they were written even though
// synthesis is slow enough that later ones often finish first.
import { app, KEYS, reporter } from './harness.mjs';
const R = reporter('gemini-voice');
const G = app.geminiVoice;

/* ───────── 1. Nothing is added to the words ───────── */
{
  const line = 'I can hear how much that cost you to say.';
  const parts = G.splitForGemini(line);
  R.check('a sentence is one request', parts.length === 1 && parts[0] === line);
  R.check('no markup is added', !/<\d+>|\[[^\]]+\]/.test(parts.join(' ')));
  R.check('empty input produces no request', G.splitForGemini('   ').length === 0);
  R.check('a voice list is offered', G.GEMINI_VOICES.length >= 4);
  R.check('an unknown voice falls back instead of failing',
    new G.GeminiVoice({ apiKey: 'x', speaker: 'not-a-voice' }) instanceof G.GeminiVoice);
}

/* ───────── 2. Real audio from the live service ───────── */
{
  const v = new G.GeminiVoice({ apiKey: KEYS.GEMINI_API_KEY, speaker: G.GEMINI_VOICES[0].id });
  const t0 = Date.now();
  const problem = await v.selfTest();
  R.check('the default Gemini voice works', problem === null, problem ?? '');
  R.metric('self-test round trip', Date.now() - t0);
  v.destroy();

  const bad = new G.GeminiVoice({ apiKey: 'definitely-not-a-real-key', speaker: G.GEMINI_VOICES[0].id });
  const p2 = await bad.selfTest();
  R.check('a bad key is reported in plain words', typeof p2 === 'string' && /key|error/i.test(p2), p2 ?? 'null');
  bad.destroy();
}

/* ───────── 3. Every offered voice actually exists ───────── */
{
  const failures = [];
  for (const g of G.GEMINI_VOICES) {
    const v = new G.GeminiVoice({ apiKey: KEYS.GEMINI_API_KEY, speaker: g.id });
    const problem = await v.selfTest();
    if (problem) failures.push(`${g.id}: ${problem}`);
    v.destroy();
  }
  R.check('every voice offered in Settings works', failures.length === 0, failures.join(' | '));
}

/* ───────── 4. Order holds even when a later sentence synthesizes first ───────── */
{
  const events = [];
  const BaseCtx = globalThis.AudioContext;
  globalThis.AudioContext = class extends BaseCtx {
    createBufferSource() {
      const src = super.createBufferSource();
      const start = src.start.bind(src);
      src.start = (when) => { events.push({ when, dur: src.buffer?.duration ?? 0 }); start(when); };
      return src;
    }
  };

  const FIRST = 'This is the first thing she says.';
  const SECOND = 'And this is the second.';
  const PLAN = { [FIRST]: { ms: 600, samples: 24000 }, [SECOND]: { ms: 20, samples: 12000 } };
  const b64 = (n) => Buffer.from(new Uint8Array(new Int16Array(n).buffer)).toString('base64');

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, opts) => {
    const said = JSON.parse(opts.body).contents[0].parts[0].text;
    const key = Object.keys(PLAN).find((k) => said.includes(k));
    const plan = PLAN[key];
    await new Promise((r) => setTimeout(r, plan.ms));
    return {
      ok: true, status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: b64(plan.samples) } }] } }] }),
    };
  };

  const v = new G.GeminiVoice({ apiKey: 'x', speaker: G.GEMINI_VOICES[0].id });
  await v.beginUtterance();
  v.say(FIRST, false);   // not awaited, exactly how the engine calls it
  v.say(SECOND, true);
  await new Promise((r) => setTimeout(r, 2500));

  globalThis.fetch = realFetch;
  globalThis.AudioContext = BaseCtx;

  R.check('both sentences were scheduled', events.length === 2, `${events.length}`);
  R.check('the first sentence plays first',
    events[0]?.dur === 1, `first clip is ${events[0]?.dur}s (1 = first sentence, 0.5 = second)`);
  const gap = (events[1]?.when ?? 0) - ((events[0]?.when ?? 0) + (events[0]?.dur ?? 0));
  R.check('the second starts only after the first ends', gap >= -0.001,
    `overlaps by ${(-gap).toFixed(2)}s`);
  v.destroy();
}

/* ───────── 5. Slow synthesis is overlapped, not queued one at a time ───────── */
{
  const BaseCtx = globalThis.AudioContext;
  globalThis.AudioContext = class extends BaseCtx {};
  let peak = 0, live = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 300));
    live--;
    return {
      ok: true, status: 200,
      json: async () => ({ candidates: [{ content: { parts: [{ inlineData: {
        data: Buffer.from(new Uint8Array(new Int16Array(2400).buffer)).toString('base64') } }] } }] }),
    };
  };

  const v = new G.GeminiVoice({ apiKey: 'x', speaker: G.GEMINI_VOICES[0].id });
  await v.beginUtterance();
  for (let i = 0; i < 6; i++) v.say(`Sentence number ${i}.`, i === 5);
  await new Promise((r) => setTimeout(r, 2600));
  globalThis.fetch = realFetch;
  globalThis.AudioContext = BaseCtx;

  R.metric('peak concurrent synthesis', peak);
  R.check('several sentences synthesize at once so long replies do not run dry', peak > 1, `peak ${peak}`);
  R.check('but it does not fire everything at once', peak <= 3, `peak ${peak}`);
  v.destroy();
}

process.exit(R.done() ? 1 : 0);
