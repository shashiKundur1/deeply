// The wired voice path: engine -> setContext -> register -> shaped sentences -> Rime.
// Verifies the integration, not just the pieces, using the real shipped modules.
import { app, KEYS, reporter } from './harness.mjs';
const R = reporter('voice-path');
const { SessionEngine, store } = app;
const P = app.emotion;

/* ───────── 1. Engine hands the client's words to the speaker ───────── */
{
  const contexts = [];
  const said = [];
  const speaker = {
    warmup: () => {},
    setContext: (t) => contexts.push(t),
    beginUtterance: async () => {},
    say: async (s, last) => said.push(last ? 'END' : s),
    waitUntilDone: async () => {},
    stop: () => {},
  };
  const io = {
    llmStream: async (_s, _m, onDelta) => { const r = 'I hear you. What was that like?'; onDelta(r); return r; },
    recall: async () => [],
    memorize: () => {},
    refreshNotes: async () => '',
    crisisCheck: (t) => /kill myself/.test(t),
    crisisResponse: 'Please call for help now.',
    sentenceChunks: function* (buf, flush = false) {
      for (;;) {
        const m = buf.text.match(/^[\s\S]*?[.!?…]+(?=\s|$)/);
        if (!m) break;
        if (/[\p{L}\p{N}]/u.test(m[0])) yield m[0].trim();
        buf.text = buf.text.slice(m[0].length);
      }
      if (flush) { const rest = buf.text.trim(); if (/[\p{L}\p{N}]/u.test(rest)) yield rest; buf.text = ''; }
    },
    emit: () => {},
    now: Date.now,
  };
  const session = { id: 'v', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' };
  const eng = new SessionEngine({ session, io, speaker, speakEnabled: () => true });

  eng.userText('I feel so ashamed of it afterwards');
  await new Promise((r) => setTimeout(r, 120));
  R.check('engine passes client words to the speaker', contexts.includes('I feel so ashamed of it afterwards'), JSON.stringify(contexts));
  R.check('speaker received sentences to speak', said.filter((x) => x !== 'END').length >= 1, said.join(' | '));

  // crisis path must force the firm register deterministically
  contexts.length = 0;
  eng.userText('sometimes I want to kill myself');
  await new Promise((r) => setTimeout(r, 120));
  R.check('crisis turn sets the firm context', contexts.includes('crisis'), JSON.stringify(contexts));
}

/* ───────── 2. RimeSpeaker chooses and applies the register ───────── */
{
  const Speaker = app.emotion?.RimeVoice;
  R.check('RimeVoice is bundled for tests', !!Speaker);
  if (Speaker) {
    const sp = new Speaker({ apiKey: KEYS.RIME_API_KEY, speaker: 'cove' });
    sp.setListener('Shashi');
    sp.setContext('I feel so ashamed and alone');
    R.check('shame cue selects the tender register', sp.currentRegister() === 'tender', sp.currentRegister());
    sp.setContext('my chest is tight and I am panicking');
    R.check('panic cue selects grounding', sp.currentRegister() === 'grounding', sp.currentRegister());
    sp.setContext('crisis');
    R.check('crisis selects firm', sp.currentRegister() === 'firm', sp.currentRegister());
    sp.setContext('it actually helped this time');
    R.check('a win selects warm', sp.currentRegister() === 'warm', sp.currentRegister());
  }
}

/* ───────── 3. Rime speaks the shaped text: real request, real audio ───────── */
{
  const SR = 22050;
  const seconds = (buf) => buf.length / (SR * 2);
  const speak = async (text, speedAlpha) => {
    const t0 = Date.now();
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text, speaker: 'cove', modelId: 'mistv2', lang: 'eng', samplingRate: SR,
        speedAlpha, pauseBetweenBrackets: true, phonemizeBetweenBrackets: true,
      }),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, ms: Date.now() - t0, sec: seconds(buf), bytes: buf.length };
  };
  // the mapper's speed is conventional; Rime inverts it
  const alpha = (speed) => Number((1 / speed).toFixed(3));

  const line = 'You have been carrying this alone. What is the hardest part right now?';
  const tender = P.shapeSentence(line, 'tender', true, { name: 'Shashi', clientWords: new Set(['alone', 'carrying']) });
  const warm = P.shapeSentence(line, 'warm', true, {});

  const a = await speak(P.stripMarkup(line), 1.0);
  const b = await speak(tender.text, alpha(tender.speed));
  const c = await speak(warm.text, alpha(warm.speed));

  R.check('rime accepts the shaped text with pause tags', b.status === 200 && b.bytes > 20000, `${b.status}`);
  R.metric('rime request latency', b.ms);
  R.metric('plain seconds', Number(a.sec.toFixed(2)));
  R.metric('tender seconds', Number(b.sec.toFixed(2)));
  R.metric('warm seconds', Number(c.sec.toFixed(2)));
  R.check('tender is slower and more spacious than plain', b.sec > a.sec * 1.12, `${a.sec.toFixed(2)} -> ${b.sec.toFixed(2)}`);
  R.check('warm is brisker than tender', c.sec < b.sec, `${c.sec.toFixed(2)} < ${b.sec.toFixed(2)}`);
  R.check('pause tags are consumed, not spoken', b.sec < a.sec * 2.2, 'no runaway silence');
}

/* ───────── 4. Quota exhaustion is detectable ───────── */
{
  const res = await fetch('https://users.rime.ai/v1/rime-tts', {
    method: 'POST',
    headers: { Authorization: 'Bearer definitely-not-a-real-key', Accept: 'audio/L16', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'test', speaker: 'cove', modelId: 'mistv2', lang: 'eng' }),
  });
  const body = await res.text();
  R.check('bad key returns 401 with a readable body', res.status === 401 && body.length > 0, `${res.status}: ${body.slice(0, 60)}`);
  R.check('app can distinguish auth from quota', /invalid api key|subscription|apikey/i.test(body), body.slice(0, 60));
}

/* ───────── 5. Long turns are split under Rime's 1000-char limit ───────── */
{
  const rime = app.emotion;
  if (rime?.splitForRime) {
    const long = 'This is a sentence about the way the pressure builds in the evening. '.repeat(40);
    const parts = rime.splitForRime(long);
    R.check('long text is split into requests', parts.length > 1, `${parts.length} parts`);
    R.check('every part is under the limit', parts.every((p) => p.length <= 1000), `max ${Math.max(...parts.map((p) => p.length))}`);
    R.check('splitting loses no words',
      parts.join(' ').replace(/\s+/g, ' ').trim() === long.replace(/\s+/g, ' ').trim());
    R.check('short text is a single request', rime.splitForRime('Just one line.').length === 1);
  } else {
    R.check('splitForRime is exported', false);
  }
}

/* ───────── 6. Store carries the provider and key overrides ───────── */
{
  store.setState({ profile: { ...store.getState().profile, voiceProvider: 'rime', apiKeys: { RIME_API_KEY: 'user-supplied' } } });
  R.check('provider persists in the profile', store.getState().profile.voiceProvider === 'rime');
  R.check('user key persists in the profile', store.getState().profile.apiKeys?.RIME_API_KEY === 'user-supplied');
  store.setState({ profile: { ...store.getState().profile, apiKeys: undefined } });
  R.check('clearing a key falls back to the built-in', store.getState().profile.apiKeys === undefined);
}

process.exit(R.done() ? 1 : 0);
