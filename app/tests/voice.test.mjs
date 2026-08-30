// The voice: plain text to Rime, nothing in between.
// Rime carries its own expression, so these tests prove the app sends the words
// exactly as written and adds no markup, timing, or shaping of its own.
import { app, KEYS, gem, text, reporter } from './harness.mjs';
const R = reporter('voice');
const { voice: V, env, store, counselor } = app;
// always exercise what the app actually ships, never a hand-picked voice
const EN = env.LANGUAGES.en, HI = env.LANGUAGES.hi;
const SPK = EN.voices[0].id;

/* ───────── 1. Text is sent exactly as written ───────── */
{
  const line = 'You have been carrying this alone. What is the hardest part right now?';
  const parts = V.splitForRime(line);
  R.check('a short reply is one request', parts.length === 1, `${parts.length}`);
  R.check('the words are untouched', parts[0] === line, parts[0]);
  R.check('no pause tags are added', !/<\d+>/.test(parts.join(' ')));
  R.check('no emphasis brackets are added', !/\[[^\]]+\]/.test(parts.join(' ')));

  const long = 'This is a sentence about the way the pressure builds in the evening. '.repeat(40);
  const many = V.splitForRime(long);
  R.check('long replies split under the request limit', many.length > 1 && many.every((p) => p.length <= 1000),
    `${many.length} parts, max ${Math.max(...many.map((p) => p.length))}`);
  R.check('splitting loses no words',
    many.join(' ').replace(/\s+/g, ' ').trim() === long.replace(/\s+/g, ' ').trim());
  R.check('empty input produces no request', V.splitForRime('   ').length === 0);
}

/* ───────── 2. The engine has no emotion surface left ───────── */
{
  const v = new V.Voice({ apiKey: KEYS.RIME_API_KEY, speaker: SPK, lang: 'en' });
  const gone = ['setContext', 'setRegister', 'currentRegister', 'sayTagged', 'describeRegister', 'setListener'];
  const found = gone.filter((m) => typeof v[m] === 'function');
  R.check('no register or tag methods remain', found.length === 0, found.join(', '));
  R.check('the speaker exposes only what a speaker needs',
    ['say', 'beginUtterance', 'waitUntilDone', 'stop', 'warmup', 'selfTest'].every((m) => typeof v[m] === 'function'));
  R.check('the emotion module is gone from the bundle', app.emotion === undefined);
  v.destroy();
}

/* ───────── 3. Real audio, in both languages ───────── */
{
  const SR = { en: EN.sampleRate, hi: HI.sampleRate };
  const say = async (lang, speaker, textIn) => {
    const cfg = env.LANGUAGES[lang];
    const t0 = Date.now();
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: textIn, speaker, modelId: cfg.model, lang: cfg.rimeLang, samplingRate: cfg.sampleRate,
      }),
    });
    const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
    return { status: res.status, ms: Date.now() - t0, sec: bytes / (SR[lang] * 2), bytes };
  };

  const en = await say('en', SPK, 'You have been carrying this alone. What is the hardest part right now?');
  R.check('english speaks', en.status === 200 && en.bytes > 20000, `${en.status}, ${en.bytes} bytes`);
  R.metric('english latency', en.ms);
  R.metric('english duration', Number(en.sec.toFixed(2)), 's');

  const hi = await say('hi', HI.voices[0].id, 'मैं समझ सकती हूँ, ये बहुत heavy feel होता है. कब से ऐसा लग रहा है?');
  R.check('hinglish speaks', hi.status === 200 && hi.bytes > 20000, `${hi.status}, ${hi.bytes} bytes`);
  R.metric('hinglish latency', hi.ms);
  R.metric('hinglish duration', Number(hi.sec.toFixed(2)), 's');

  // No shaping means no artificial stretching: duration should track the words.
  R.check('english duration is natural for the text', en.sec > 2.5 && en.sec < 8, `${en.sec.toFixed(2)}s`);
  R.check('hinglish duration is natural for the text', hi.sec > 3 && hi.sec < 12, `${hi.sec.toFixed(2)}s`);
}

/* ───────── 4. Failures are visible, never silent ───────── */
{
  const bad = new V.Voice({ apiKey: 'definitely-not-a-real-key', speaker: SPK, lang: 'en' });
  const problem = await bad.selfTest();
  R.check('a bad key is reported in plain words', typeof problem === 'string' && /key|reject/i.test(problem), problem ?? 'null');

  const wrongVoice = new V.Voice({ apiKey: KEYS.RIME_API_KEY, speaker: 'not-a-real-speaker', lang: 'en' });
  const problem2 = await wrongVoice.selfTest();
  R.check('an invalid voice is reported, not swallowed', typeof problem2 === 'string', problem2 ?? 'null');

  const good = new V.Voice({ apiKey: KEYS.RIME_API_KEY, speaker: SPK, lang: 'en' });
  R.check('a working setup reports no problem', (await good.selfTest()) === null);

  let sawError = null;
  const noisy = new V.Voice({ apiKey: KEYS.RIME_API_KEY, speaker: 'not-a-real-speaker', lang: 'en' });
  noisy.onError = (m) => { sawError = m; };
  await noisy.beginUtterance();
  await noisy.say('Hello there.', true);
  R.check('a failed request raises onError', sawError !== null, sawError ?? 'nothing raised');
  noisy.destroy(); good.destroy(); bad.destroy(); wrongVoice.destroy();
}

/* ───────── 5. Every shipped voice still works ───────── */
{
  const failures = [];
  for (const [code, cfg] of Object.entries(env.LANGUAGES)) {
    for (const v of cfg.voices) {
      const res = await fetch('https://users.rime.ai/v1/rime-tts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: code === 'hi' ? 'मैं यहाँ हूँ.' : 'I am here.',
          speaker: v.id, modelId: cfg.model, lang: cfg.rimeLang, samplingRate: cfg.sampleRate,
        }),
      });
      if (res.status !== 200) failures.push(`${code}/${v.id} -> ${res.status}`);
    }
  }
  R.check('every voice offered in Settings works', failures.length === 0, failures.join(', '));
}

/* ───────── 6. Elena no longer writes tags into her replies ───────── */
{
  store.setState({ profile: { ...store.getState().profile, name: 'Shashi', lang: 'en', onboarded: true } });
  const sys = counselor.buildSystem(
    { id: 't', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' }, [],
  );
  R.check('the prompt no longer mentions emotion tags', !/\[gentle\]|\[warm\]|ONE tag/.test(sys));

  const probes = [
    'I felt so ashamed afterwards that I could not look at her.',
    'I actually did the exercise twice this week and it really helped.',
  ];
  const withTags = [];
  for (const q of probes) {
    const j = await gem('gemini-3.7-flash:generateContent', {
      contents: [{ role: 'user', parts: [{ text: q }] }],
      systemInstruction: { parts: [{ text: sys }] },
      generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } },
    });
    const reply = text(j).trim();
    if (/\[[a-z][a-z ]{2,}\]/i.test(reply)) withTags.push(reply.slice(0, 80));
  }
  R.check('replies contain no bracket tags', withTags.length === 0, withTags.join(' | '));
}


/* ───────── 7. Sentences are spoken in order, never on top of each other ─────────
   The engine fires say() per sentence without awaiting, so two requests are in
   flight at once. If a later sentence's audio comes back first it must still be
   scheduled after the earlier one, not before it and not over it. */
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

  // first sentence is slow to synthesize, second is fast: the race the app hits
  const FIRST = 'This is the first thing she says.';
  const SECOND = 'And this is the second.';
  const PLAN = { [FIRST]: { ms: 260, samples: EN.sampleRate }, [SECOND]: { ms: 20, samples: EN.sampleRate / 2 } };

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, opts) => {
    const plan = PLAN[JSON.parse(opts.body).text];
    await new Promise((r) => setTimeout(r, plan.ms));
    const bytes = new Uint8Array(new Int16Array(plan.samples).buffer);
    let sent = false;
    return {
      ok: true, status: 200,
      body: { getReader: () => ({
        read: async () => (sent ? { done: true } : ((sent = true), { done: false, value: bytes })),
        cancel: async () => {},
      }) },
    };
  };

  const v = new V.Voice({ apiKey: 'x', speaker: SPK, lang: 'en' });
  await v.beginUtterance();
  v.say(FIRST, false);            // exactly how engine.ts calls it: not awaited
  v.say(SECOND, false);
  await new Promise((r) => setTimeout(r, 1500));

  globalThis.fetch = realFetch;
  globalThis.AudioContext = BaseCtx;

  R.check('both sentences were scheduled', events.length === 2, `${events.length}`);
  R.check('the first sentence is scheduled first',
    events[0]?.dur === 1, `first scheduled clip is ${events[0]?.dur}s (1 = first sentence, 0.5 = second)`);
  const gap = (events[1]?.when ?? 0) - ((events[0]?.when ?? 0) + (events[0]?.dur ?? 0));
  R.check('the second starts only after the first finishes', gap >= -0.001,
    `second starts ${(-gap).toFixed(2)}s before the first ends`);
  v.destroy();
}

process.exit(R.done() ? 1 : 0);
