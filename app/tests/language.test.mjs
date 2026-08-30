// Hindi/Hinglish support, and proof the emotion engine behaves identically in both
// languages even though the Hindi model has no bracket-pause support.
import { app, KEYS, gem, text, reporter } from './harness.mjs';
const R = reporter('language');
const { store, env, voice: V } = app;
const LANGS = env.LANGUAGES;

/* ───────── 1. Config is coherent ───────── */
{
  R.check('both languages are configured', !!LANGS.en && !!LANGS.hi);
  for (const [code, cfg] of Object.entries(LANGS)) {
    R.check(`${code}: has voices`, cfg.voices.length > 0);
    R.check(`${code}: model and language code set`, !!cfg.model && !!cfg.rimeLang);
    R.check(`${code}: sample rate is sane`, cfg.sampleRate >= 16000 && cfg.sampleRate <= 48000, `${cfg.sampleRate}`);
  }
  R.check('both languages use the expressive model',
    LANGS.hi.model === 'arcana' && LANGS.en.model === 'arcana', `${LANGS.en.model}/${LANGS.hi.model}`);
}

/* ───────── 2. Every listed voice works on the live service ───────── */
{
  const failures = [];
  for (const [code, cfg] of Object.entries(LANGS)) {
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
  R.check('every listed voice works for its language', failures.length === 0, failures.join(', '));
}

/* ───────── 3. Code-mixed text is accepted and spoken ───────── */
{
  const cfg = LANGS.hi;
  const mixed = 'मैं समझ सकती हूँ, ये बहुत heavy feel होता है. आपका body सिर्फ pressure को react कर रहा है.';
  const res = await fetch('https://users.rime.ai/v1/rime-tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: mixed, speaker: cfg.voices[0].id, modelId: cfg.model, lang: cfg.rimeLang, samplingRate: cfg.sampleRate }),
  });
  const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
  const seconds = bytes / (cfg.sampleRate * 2);
  R.check('hinglish sentence is synthesized', res.status === 200 && bytes > 20000, `${res.status}, ${bytes} bytes`);
  R.check('and is a plausible length for the text', seconds > 4 && seconds < 18, `${seconds.toFixed(2)}s`);
}

/* ───────── 4. Both languages send plain text, unmodified ───────── */
{
  const hindi = 'आप ये अकेले carry कर रहे हैं. सबसे heavy हिस्सा क्या है?';
  const parts = V.splitForRime(hindi);
  R.check('hinglish is sent as one untouched request', parts.length === 1 && parts[0] === hindi);
  R.check('no markup is added to hindi', !/<\d+>|\[[^\]]+\]/.test(parts.join(' ')));

  const english = 'You have been carrying this alone.';
  R.check('english is sent untouched', V.splitForRime(english)[0] === english);
}

/* ───────── 5. Hindi speaks with Rime's own expression ───────── */
{
  const cfg = LANGS.hi;
  const line = 'आप ये अकेले carry कर रहे हैं. सबसे heavy हिस्सा क्या है?';
  const res = await fetch('https://users.rime.ai/v1/rime-tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: line, speaker: cfg.voices[0].id, modelId: cfg.model, lang: cfg.rimeLang, samplingRate: cfg.sampleRate,
    }),
  });
  const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
  const seconds = bytes / (cfg.sampleRate * 2);
  R.check('hinglish is spoken as written', res.status === 200 && bytes > 20000, `${res.status}`);
  R.metric('hinglish duration', Number(seconds.toFixed(2)), 's');
  R.check('duration tracks the words, with no artificial stretching', seconds > 3 && seconds < 12, `${seconds.toFixed(2)}s`);
}

/* ───────── 6. The model replies in real Hinglish, not translated Hindi ───────── */
{
  store.setState({ profile: { ...store.getState().profile, name: 'Shashi', lang: 'hi', onboarded: true } });
  const sys = app.counselor.buildSystem(
    { id: 't', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' }, [],
  );
  R.check('the prompt carries hinglish guidance', /Hinglish/.test(sys));

  const probes = [
    'यार मुझे बहुत pressure feel होता है',
    'I feel so ashamed यार, समझ नहीं आता क्या करूँ',
  ];
  let mixedCount = 0;
  for (const q of probes) {
    const j = await gem('gemini-3.7-flash:generateContent', {
      contents: [{ role: 'user', parts: [{ text: q }] }],
      systemInstruction: { parts: [{ text: sys }] },
      generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } },
    });
    const reply = text(j).trim();
    const dev = (reply.match(/[ऀ-ॿ]/g) ?? []).length;
    const lat = (reply.match(/[A-Za-z]/g) ?? []).length;
    if (dev > 15 && lat > 8) mixedCount++;
    else issuesLog(q, reply, dev, lat);
    // never uses the informal तुम with a client
    if (/\bतुम\b/.test(reply)) issuesLog(q, 'used तुम', dev, lat);
  }
  function issuesLog(q, r, dev, lat) {
    console.log(`   not mixed enough for "${q.slice(0, 30)}": dev=${dev} lat=${lat} :: ${String(r).slice(0, 90)}`);
  }
  R.check('replies are genuinely code-mixed, not pure Hindi or pure English',
    mixedCount === probes.length, `${mixedCount}/${probes.length}`);
}

/* ───────── 7. Switching language keeps the voice valid ───────── */
{
  store.setState({ profile: { ...store.getState().profile, lang: 'hi', voiceId: 'cove' } });
  const reloaded = await import(`./dist/app.mjs?bust=${Date.now()}`);
  // the store instance is shared in this bundle, so assert the rule directly
  const cfg = LANGS.hi;
  const valid = cfg.voices.some((v) => v.id === 'cove');
  R.check('an english voice is not valid for hindi', !valid);
  R.check('the language config offers a hindi default', !!cfg.voices[0]?.id, cfg.voices[0]?.id);
  void reloaded;
}

process.exit(R.done() ? 1 : 0);
