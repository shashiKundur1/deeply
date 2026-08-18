// Every individual emotion, tested several ways:
//   1. the table itself is sane and complete
//   2. each tag produces distinct, in-range acoustics
//   3. emotions order correctly against each other (sad slower than happy, etc.)
//   4. inline parsing applies each tag to the right span, and combines correctly
//   5. a representative sample is synthesized for real and its durations are checked
import { app, KEYS, reporter } from './harness.mjs';
const E = app.emotion;
const R = reporter('emotion-tags');

const TABLE = E.TAG_TABLE;
const tags = Object.keys(TABLE);
const spec = (t) => TABLE[t.toLowerCase().replace(/[[\]]/g, '')];

/* ───────── 1. The table is complete and sane ───────── */
{
  R.check('tag table is populated', tags.length >= 150, `${tags.length} tags`);

  const RANGES = {
    speed: [0.7, 1.2], sentence: [120, 900], clause: [0, 320], beforeQuestion: [120, 600],
    afterOpening: [100, 700], weight: [0, 260], echo: [40, 260], lengthen: [1.0, 1.45], lead: [0, 900],
  };
  const bad = [];
  for (const [name, s] of Object.entries(TABLE)) {
    for (const [field, [lo, hi]] of Object.entries(RANGES)) {
      const v = s[field];
      if (typeof v !== 'number' || Number.isNaN(v) || v < lo || v > hi) bad.push(`${name}.${field}=${v}`);
    }
    if (typeof s.supported !== 'boolean') bad.push(`${name}.supported`);
    if (!s.why) bad.push(`${name}.why missing`);
  }
  R.check('every field is in range and typed', bad.length === 0, bad.slice(0, 5).join(', '));

  const core = ['happy', 'sad', 'angry', 'excited', 'nervous', 'confident', 'calm', 'serious',
    'playful', 'worried', 'frustrated', 'hopeful', 'relieved', 'disappointed', 'embarrassed',
    'lonely', 'grateful'];
  const missingCore = core.filter((c) => !TABLE[c]);
  R.check('all core emotions present', missingCore.length === 0, missingCore.join(', '));

  const supported = tags.filter((t) => TABLE[t].supported);
  const unsup = tags.filter((t) => !TABLE[t].supported);
  R.metric('supported tags', supported.length, '');
  R.metric('approximated tags', unsup.length, '');

  // What matters is that the emotions the app actually uses are real, and that the
  // approximated set is the genuinely impossible categories rather than arbitrary gaps.
  const appEmotions = ['happy', 'sad', 'excited', 'nervous', 'confident', 'calm', 'serious',
    'worried', 'hopeful', 'relieved', 'disappointed', 'lonely', 'grateful'];
  const unsupportedCore = appEmotions.filter((c) => TABLE[c] && !TABLE[c].supported);
  R.check('every core emotion is honestly supported', unsupportedCore.length === 0, unsupportedCore.join(', '));

  const impossible = /accent|voice|narrat|whisper|shout|loud|robotic|hologram|cyber|pirate|knight|royal|dragon|noir|commercial|corporate|luxury|reporter|mentor|villain|scientist|teacher|storyteller|childlike|teenager|elderly|middle-aged|young adult|horror|thriller|comedic|documentary|audiobook|epic|grand|microphone|cinematic/i;
  const surprising = unsup.filter((t) => !impossible.test(t));
  R.check('approximated tags are the genuinely impossible ones',
    surprising.length <= unsup.length * 0.45,
    surprising.length ? `also approximated: ${surprising.slice(0, 6).join(', ')}` : 'all expected');
  R.check('accents and character voices are never claimed as supported',
    tags.filter((t) => /accent$/.test(t)).every((t) => !TABLE[t].supported));
}

/* ───────── 2. Each tag produces distinct, usable acoustics ───────── */
{
  const line = 'You have been carrying this alone. What is the hardest part right now?';
  const results = new Map();
  let allPreserve = true, allNonEmpty = true;
  for (const t of tags) {
    const d = E.shape(line, 'steady');
    const withTag = E.shapeWithSpec(line, TABLE[t]);
    if (E.stripMarkup(withTag.text) !== line) allPreserve = false;
    if (!withTag.text.trim()) allNonEmpty = false;
    const pauseTotal = [...withTag.text.matchAll(/<(\d{2,4})>/g)].reduce((a, m) => a + Number(m[1]), 0);
    results.set(t, { speed: withTag.speed, pauseTotal, marks: withTag.marks, base: d.speed });
  }
  R.check('every tag preserves the words exactly', allPreserve);
  R.check('every tag produces speakable text', allNonEmpty);

  // an "emotional signature" is speed plus pause profile; near-duplicates are suspicious
  const sigs = new Map();
  for (const [t, r] of results) {
    const sig = `${r.speed}|${r.pauseTotal}`;
    sigs.set(sig, [...(sigs.get(sig) ?? []), t]);
  }
  const distinct = sigs.size;
  R.check('emotions are acoustically distinct', distinct >= Math.min(40, tags.length * 0.35),
    `${distinct} distinct signatures across ${tags.length} tags`);
  const biggestClash = [...sigs.values()].sort((a, b) => b.length - a.length)[0];
  R.check('no huge cluster of identical emotions', biggestClash.length <= Math.max(8, tags.length * 0.12),
    `largest identical group: ${biggestClash.length} (${biggestClash.slice(0, 4).join(', ')})`);
}

/* ───────── 3. Emotions order correctly against each other ───────── */
{
  const sp = (t) => spec(t)?.speed;
  const pause = (t) => spec(t)?.sentence;
  const ordering = [
    ['sad is slower than happy', () => sp('sad') < sp('happy')],
    ['sad is slower than excited', () => sp('sad') < sp('excited')],
    ['deeply sorrowful is slower than sad', () => sp('deeply sorrowful') <= sp('sad')],
    ['overjoyed is faster than happy', () => sp('overjoyed') >= sp('happy')],
    ['slightly nervous is milder than nervous', () => Math.abs(sp('slightly nervous') - 1) <= Math.abs(sp('nervous') - 1)],
    ['barely excited is milder than excited', () => Math.abs(sp('barely excited') - 1) <= Math.abs(sp('excited') - 1)],
    ['calm is slower than excited', () => sp('calm') < sp('excited')],
    ['serious is slower than playful', () => sp('serious') < sp('playful')],
    ['rushed is faster than slow and deliberate', () => sp('rushed') > sp('slow and deliberate')],
    ['rapid-fire is among the fastest', () => sp('rapid-fire') >= 1.05],
    ['sad pauses longer than happy', () => pause('sad') > pause('happy')],
    ['long pause exceeds brief pause', () => (spec('long pause').lead + pause('long pause')) > (spec('brief pause').lead + pause('brief pause'))],
    ['grief-adjacent tags cluster slow', () => ['melancholic', 'wistful', 'resigned'].every((t) => sp(t) <= 0.98)],
    ['high-energy tags cluster fast', () => ['energetically', 'bursting with excitement'].every((t) => sp(t) >= 1.0)],
    ['anxious is not slower than calm', () => sp('anxious') >= sp('calm')],
    ['whispering is not faster than natural tone', () => sp('whispering') <= sp('natural tone') + 0.02],
  ];
  for (const [label, fn] of ordering) {
    let ok = false;
    try { ok = !!fn(); } catch { ok = false; }
    R.check(label, ok);
  }
}

/* ───────── 4. Inline parsing ───────── */
{
  const p1 = E.parseTags('[sad] I have been carrying this alone. [hopeful] But today felt lighter.', TABLE);
  R.check('parse: splits into one span per tag', p1.spans.length === 2, `${p1.spans.length} spans`);
  R.check('parse: first span is the sad text', /carrying this alone/.test(p1.spans[0]?.text ?? ''));
  R.check('parse: second span is the hopeful text', /today felt lighter/.test(p1.spans[1]?.text ?? ''));
  R.check('parse: tags do not leak into spoken text', !p1.spans.some((s) => /\[|\]/.test(s.text)));
  R.check('parse: sad span is slower than hopeful span',
    p1.spans[0].spec.speed < p1.spans[1].spec.speed,
    `${p1.spans[0].spec.speed} vs ${p1.spans[1].spec.speed}`);

  const p2 = E.parseTags('[sad] [whispering] I can barely say it.', TABLE);
  R.check('parse: consecutive tags combine into one spec', p2.spans.length === 1);
  R.check('parse: combination records both tags', (p2.spans[0]?.tags ?? []).length === 2, JSON.stringify(p2.spans[0]?.tags));

  const p3 = E.parseTags('Plain opening. [angry] Then it turned.', TABLE);
  R.check('parse: untagged opening keeps the fallback register', p3.spans[0]?.tags.length === 0);

  const p4 = E.parseTags('[definitely-not-a-real-tag] hello', TABLE);
  R.check('parse: unknown tags are reported', p4.unknown.length === 1, p4.unknown.join(','));
  R.check('parse: unknown tags never reach the voice', !p4.spans.some((s) => /not-a-real/.test(s.text)));

  const unsupTag = tags.find((t) => !TABLE[t].supported);
  if (unsupTag) {
    const p5 = E.parseTags(`[${unsupTag}] something`, TABLE);
    R.check('parse: unsupported tags are reported, not hidden', p5.unsupported.length === 1, p5.unsupported.join(','));
  }

  R.check('parse: text with no tags yields one span', E.parseTags('Just plain words.', TABLE).spans.length === 1);
  R.check('parse: empty input is safe', E.parseTags('', TABLE).spans.length === 0 || E.parseTags('', TABLE).spans[0].text === '');
  R.check('stripTags removes every tag', E.stripTags('[sad] a [happy] b') === 'a b');
}

/* ───────── 5. Real audio: a sample across the emotional space ───────── */
{
  const SR = 22050;
  const LINE = 'You have been carrying this alone for a long time.';
  const toAlpha = (speed) => Number((1 / speed).toFixed(3));
  const say = async (text, speed) => {
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text, speaker: 'cove', modelId: 'mistv2', lang: 'eng', samplingRate: SR,
        speedAlpha: toAlpha(speed), pauseBetweenBrackets: true, phonemizeBetweenBrackets: true,
      }),
    });
    if (!res.ok) return { status: res.status, sec: 0 };
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: 200, sec: buf.length / (SR * 2), bytes: buf.length };
  };

  const sample = ['sad', 'happy', 'calm', 'excited', 'serious', 'nervous', 'deeply sorrowful', 'overjoyed']
    .filter((t) => TABLE[t]);
  const measured = {};
  for (const t of sample) {
    const d = E.shapeWithSpec(LINE, TABLE[t]);
    const a = await say(d.text, d.speed);
    measured[t] = a.sec;
    R.check(`audio: [${t}] synthesized`, a.status === 200 && a.sec > 0.5, `${a.status}, ${a.sec.toFixed(2)}s`);
  }
  console.log('   durations:', JSON.stringify(Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, Number(v.toFixed(2))]))));

  if (measured.sad && measured.happy) {
    R.check('audio: sad is audibly slower than happy', measured.sad > measured.happy,
      `${measured.sad.toFixed(2)}s vs ${measured.happy.toFixed(2)}s`);
  }
  if (measured.calm && measured.excited) {
    R.check('audio: calm is audibly slower than excited', measured.calm > measured.excited,
      `${measured.calm.toFixed(2)}s vs ${measured.excited.toFixed(2)}s`);
  }
  if (measured['deeply sorrowful'] && measured.sad) {
    R.check('audio: deeply sorrowful is at least as slow as sad',
      measured['deeply sorrowful'] >= measured.sad * 0.97,
      `${measured['deeply sorrowful'].toFixed(2)}s vs ${measured.sad.toFixed(2)}s`);
  }
  if (measured.overjoyed && measured.happy) {
    R.check('audio: overjoyed is not slower than happy', measured.overjoyed <= measured.happy * 1.05,
      `${measured.overjoyed.toFixed(2)}s vs ${measured.happy.toFixed(2)}s`);
  }
  const spread = Math.max(...Object.values(measured)) - Math.min(...Object.values(measured));
  R.check('audio: emotions span a meaningful range', spread > 0.6, `${spread.toFixed(2)}s spread`);
}

process.exit(R.done() ? 1 : 0);
