// Prosody mapper: unit-level precision, then REAL audio proving the shaping changes delivery.
import assert from 'node:assert';
import fs from 'node:fs';
import { app, KEYS, reporter } from './harness.mjs';
const P = app.emotion;
const R = reporter('prosody');

const tags = (s) => [...s.matchAll(/<(\d{2,4})>/g)].map((m) => Number(m[1]));

/**
 * Rime returns HEADERLESS raw PCM (16-bit LE mono) at the requested sample rate,
 * even with Accept: audio/wav. Handle both that and a real RIFF container.
 */
const SR = 22050;
function wavSeconds(buf, sampleRate = SR) {
  if (buf.toString('ascii', 0, 4) === 'RIFF') {
    let pos = 12, byteRate = 0, dataLen = 0;
    while (pos + 8 <= buf.length) {
      const id = buf.toString('ascii', pos, pos + 4);
      const len = buf.readUInt32LE(pos + 4);
      if (id === 'fmt ') byteRate = buf.readUInt32LE(pos + 16);
      if (id === 'data') { dataLen = Math.min(len, buf.length - pos - 8); break; }
      pos += 8 + len + (len % 2);
    }
    return byteRate ? dataLen / byteRate : 0;
  }
  return buf.length / (sampleRate * 2); // 16-bit mono
}
const words = (s) => P.stripMarkup(s).split(/\s+/).filter(Boolean);

/* ───────── 1. Words are never altered ───────── */
{
  const src = "That took something, Shashi. You have been carrying the shame alone. What was that like?";
  for (const reg of P.REGISTERS) {
    const d = P.shape(src, reg, { name: 'Shashi', clientWords: new Set(['shame', 'carrying']) });
    R.check(`${reg}: words preserved exactly`, P.stripMarkup(d.text) === src.replace(/\s+/g, ' '), P.stripMarkup(d.text).slice(0, 50));
  }
}

/* ───────── 2. Register selection ───────── */
{
  const cases = [
    ['I think about ending my life sometimes', 'firm'],
    ['my chest is tight and my mind is racing, I am panicking', 'grounding'],
    ['I feel so ashamed of it, I hate myself afterwards', 'tender'],
    ['it actually helped, that went better than I expected', 'warm'],
    ['tell me more about how that works', 'curious'],
    ['we went to the market on saturday', 'steady'],
  ];
  for (const [client, expected] of cases) {
    const got = P.pickRegister(client, 'I hear you.');
    R.check(`register for "${client.slice(0, 34)}" is ${expected}`, got === expected, `got ${got}`);
  }
  R.check('crisis outranks a softer cue in the same sentence',
    P.pickRegister('I am so ashamed I think about ending my life', 'ok') === 'firm');
}

/* ───────── 3. Pace ordering matches emotional logic ───────── */
{
  const sp = (r) => P.EMOTION_MAP[r].speed;
  R.check('grounding is the slowest register', sp('grounding') < sp('tender') && sp('tender') < sp('steady'));
  R.check('warm has a slight lift over steady', sp('warm') > sp('steady'));
  R.check('no register is jarringly fast or slow', P.REGISTERS.every((r) => sp(r) >= 0.8 && sp(r) <= 1.1));
}

/* ───────── 4. Structural pauses ───────── */
{
  const d = P.shape('You told me it starts before the bedroom. That is worth knowing. Where does it begin?', 'tender');
  const t = tags(d.text);
  R.check('tender: pauses inserted between sentences', t.length >= 2, `${t.length} tags`);
  R.check('tender: opening line gets room to land', t[0] >= 300, `${t[0]}ms`);
  R.check('closing question is preceded by a pause', /<\d{2,4}>\s*[^<]*\?$/.test(d.text.trim()));

  const steady = P.shape('First sentence here. Second sentence here.', 'steady');
  const tender = P.shape('First sentence here. Second sentence here.', 'tender');
  const sum = (x) => tags(x).reduce((a, b) => a + b, 0);
  R.check('tender pauses total longer than steady', sum(tender.text) > sum(steady.text), `${sum(tender.text)} vs ${sum(steady.text)}`);
}

/* ───────── 5. Word-level precision ───────── */
{
  const d = P.shape('You are not broken. You have been carrying this alone and it is heavy.', 'tender');
  // English marks emphasis by lengthening the stressed syllable, not by silence before
  // the word, so weight words are bracketed for the engine to stretch.
  R.check('weight words are lengthened, not just paused', d.marks.lengthened >= 1, `${d.marks.lengthened} lengthened`);
  R.check('a speed multiplier accompanies each lengthened word',
    d.speedAlphas.length === d.marks.lengthened && d.speedAlphas.every((a) => a > 1),
    JSON.stringify(d.speedAlphas));
  R.check('lengthening brackets wrap whole words only', /\[[A-Za-z']+\]/.test(d.text) && !/\[\s|\s\]/.test(d.text));
  R.check('any weight pause sits before the word, never after',
    !/(alone|heavy|broken)\]?\s*<\d{2,4}>\s*(and|it)/.test(d.text));
  R.check('no pause is inserted after an auxiliary or determiner',
    !/\b(is|are|was|were|have|has|been|the|a|an|this|that)\s+<\d{2,4}>/.test(d.text), d.text.slice(0, 90));

  const clientWords = P.contentWords('the pressure builds every single evening before we even go upstairs');
  R.check('client content words extracted', clientWords.has('pressure') && clientWords.has('evening'));
  R.check('function words excluded from echoes', !clientWords.has('every') && !clientWords.has('before'));

  // 'pressure' follows the determiner 'the', where a pause is forbidden, so the mapper
  // correctly declines to mark it. Use a sentence where the boundary is licensed.
  const echo = P.shape('It arrives in the evening. The pressure builds, and evening is when it starts.', 'tender', { clientWords });
  R.check('echoed client words can be marked where licensed', echo.marks.echo >= 1, `${echo.marks.echo} echoes`);
  const blocked = P.shape('So the pressure arrives.', 'steady', { clientWords });
  R.check('echo is suppressed after a determiner', blocked.marks.echo === 0, blocked.text);

  const named = P.shape('I want to check something with you Shashi before we go on.', 'tender', { name: 'Shashi' });
  R.check('name gets a beat before it when licensed', named.marks.name >= 1 && /<\d{2,4}>\s+Shashi/.test(named.text), named.text.slice(0, 70));
  const afterComma = P.shape('Welcome back, Shashi. That sounds heavy.', 'steady', { name: 'Shashi' });
  R.check('name directly after a comma is left alone', afterComma.marks.name === 0, afterComma.text.slice(0, 50));

  const num = P.shape('You can call iCall at 9152987821 any time.', 'firm');
  R.check('helpline digits are grouped for dictation', /9152 9878 21/.test(num.text), num.text.slice(-40));

  const first = P.shape('Alone is the hardest part.', 'tender');
  R.check('never opens a sentence with a pause tag', !/^\s*<\d{2,4}>/.test(first.text));
}

/* ───────── 6. Idempotence and safety ───────── */
{
  const once = P.shape('You are not alone in this. That matters.', 'tender');
  const twice = P.shape(once.text, 'tender');
  R.check('re-shaping does not stack pauses', tags(once.text).length === tags(twice.text).length,
    `${tags(once.text).length} vs ${tags(twice.text).length}`);
  R.check('empty input is safe', P.shape('', 'steady').text === '');
  R.check('punctuation-only input is safe', P.stripMarkup(P.shape('...', 'steady').text).length <= 3);
  const long = P.shape('Sentence one. '.repeat(40), 'grounding');
  R.check('long turns stay well formed', words(long.text).length === 80, `${words(long.text).length} words`);
}

/* ───────── 7. Streaming variant matches the full-turn shaping ───────── */
{
  const s1 = P.shapeSentence('You have been carrying this alone.', 'tender', true);
  const s2 = P.shapeSentence('What is the heaviest part?', 'tender', false);
  R.check('streaming: first sentence gets the opening gap', tags(s1.text).at(-1) === P.EMOTION_MAP['tender'].afterOpening);
  R.check('streaming: later sentences get the sentence gap', tags(s2.text).at(-1) === P.EMOTION_MAP['tender'].sentence);
  R.check('streaming: word marks still applied', s1.marks.lengthened >= 1, `${s1.marks.lengthened} lengthened`);
  R.check('streaming: speed matches the register', s1.speed === P.EMOTION_MAP['tender'].speed);
}

/* ───────── 8. REAL AUDIO: shaping must measurably change delivery ───────── */
{
  const SPEAKER = 'marissa';
  const say = async (text, speed) => {
    const t0 = Date.now();
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/wav', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text, speaker: SPEAKER, modelId: 'mistv2', samplingRate: 22050,
        speedAlpha: speed, reduceLatency: false, pauseBetweenBrackets: true,
      }),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { ms: Date.now() - t0, seconds: wavSeconds(buf), bytes: buf.length, status: res.status, buf };
  };

  const line = 'You have been carrying this alone. That is a heavy thing to hold. What is the hardest part right now?';
  const plain = await say(line, 1.0);
  R.check('rime: plain line synthesized', plain.status === 200 && plain.bytes > 20000, `${plain.status}, ${plain.bytes}b`);
  R.metric('rime latency', plain.ms);

  const tender = P.shape(line, 'tender');
  const shaped = await say(tender.text, tender.speed);
  R.check('rime: shaped line synthesized', shaped.status === 200 && shaped.bytes > 20000, `${shaped.status}`);
  R.metric('plain duration', Math.round(plain.seconds * 1000));
  R.metric('tender duration', Math.round(shaped.seconds * 1000));
  R.check('tender delivery is audibly slower and more spacious',
    shaped.seconds > plain.seconds * 1.08, `${plain.seconds.toFixed(2)}s -> ${shaped.seconds.toFixed(2)}s`);

  const warm = P.shape(line, 'warm');
  const warmA = await say(warm.text, warm.speed);
  R.check('warm delivery is brisker than tender',
    warmA.seconds < shaped.seconds, `${warmA.seconds.toFixed(2)}s vs ${shaped.seconds.toFixed(2)}s`);

  // pause tags must be consumed as pauses, not spoken
  const bracketed = await say('One. <900> Two.', 1.0);
  const nobrackets = await say('One. Two.', 1.0);
  R.check('engine honours bracket pauses', bracketed.seconds > nobrackets.seconds + 0.5,
    `${nobrackets.seconds.toFixed(2)}s -> ${bracketed.seconds.toFixed(2)}s`);

  const dir = new URL('./audio-samples/', import.meta.url).pathname;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + 'plain.wav', plain.buf);
  fs.writeFileSync(dir + 'tender.wav', shaped.buf);
  fs.writeFileSync(dir + 'warm.wav', warmA.buf);
  console.log(`   samples written to tests/audio-samples/`);
}

process.exit(R.done() ? 1 : 0);
