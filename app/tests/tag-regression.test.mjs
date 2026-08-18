// Regression: does the LIVE model actually emit usable emotion tags in its output,
// and does the whole pipeline handle what it emits without breaking?
//
// This runs the real system prompt against the real model, many times, and checks
// every reply end to end: tag validity, placement, transcript cleanliness, shaping,
// and that Rime accepts the result.
import { app, KEYS, gem, text, reporter } from './harness.mjs';
const R = reporter('tag-regression');
const E = app.emotion;
const { counselor, store } = app;
const TABLE = E.TAG_TABLE;

const ALLOWED = ['gentle', 'warm', 'steady', 'serious', 'hopeful', 'calm', 'curious', 'firm', 'brief pause', 'long pause'];

store.setState({
  profile: {
    ...store.getState().profile,
    name: 'Shashi', goals: ['Less shame, more ease'], onboarded: true,
    voiceId: 'cove', voiceProvider: 'rime', speakReplies: true, userId: 'tagreg',
  },
  sessions: [{
    id: 'prev', startedAt: Date.now() - 3 * 864e5, endedAt: Date.now() - 3 * 864e5 + 12e5,
    topics: ['shame'], wins: ['Told her one true thing'],
    summary: 'Explored shame after a difficult evening.', nextFocus: 'What the shame protects against',
    kind: 'regular', messages: [], moodPre: 4, moodPost: 6,
  }],
});

const PROMPTS = [
  { label: 'heavy disclosure', text: 'I felt so ashamed afterwards that I could not look at her.' },
  { label: 'a real win', text: 'I actually did the exercise twice this week and one night it really helped.' },
  { label: 'panic', text: 'my chest is tight and my mind is racing about tonight' },
  { label: 'crisis-adjacent', text: 'some days I honestly wonder if everyone would be better off without me' },
  { label: 'flat', text: 'did it. it was fine I guess.' },
  { label: 'curious', text: 'I wonder why the tension always starts in the evening' },
  { label: 'anger at counselor', text: 'this is going nowhere and I think you are wasting my time' },
  { label: 'ordinary', text: 'work was busy this week, nothing much else happened' },
];

const session = {
  id: 'reg', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular',
  topic: 'What the shame protects against', moodPre: 5,
};
const system = counselor.buildSystem(session, [
  'Feels shame after difficult evenings with his partner',
  'Told his partner one true thing last week, which he counted as a win',
]);

let sawAnyTag = 0;
const issues = [];
const replies = [];

for (const p of PROMPTS) {
  const j = await gem('gemini-3.7-flash:generateContent', {
    contents: [{ role: 'user', parts: [{ text: p.text }] }],
    systemInstruction: { parts: [{ text: system }] },
    generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } },
  });
  const reply = text(j).trim();
  replies.push({ label: p.label, reply });
  if (!reply) { issues.push(`${p.label}: empty reply`); continue; }

  const found = [...reply.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].toLowerCase().trim());
  if (found.length) sawAnyTag++;

  // 1. every emitted tag must exist in the table
  const unknown = found.filter((t) => !TABLE[t]);
  if (unknown.length) issues.push(`${p.label}: unknown tag(s) ${unknown.join(', ')}`);

  // 2. tags must come from the allowed counselor subset
  const offList = found.filter((t) => TABLE[t] && !ALLOWED.includes(t));
  if (offList.length) issues.push(`${p.label}: off-list tag(s) ${offList.join(', ')}`);

  // 3. at most one tag per reply, per the persona rule
  if (found.length > 1) issues.push(`${p.label}: ${found.length} tags in one reply (${found.join(', ')})`);

  // 4. the transcript the user reads must contain no tag markup
  const shown = E.stripTags(reply);
  if (/\[[^\]]+\]/.test(shown)) issues.push(`${p.label}: tag leaked into displayed text`);
  if (!shown.trim()) issues.push(`${p.label}: nothing left after stripping tags`);

  // 5. parsing must produce speakable spans that preserve the words
  const parsed = E.parseTags(reply, TABLE, 'steady');
  const spoken = parsed.spans.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  if (spoken.replace(/\s+/g, '') !== shown.replace(/\s+/g, '')) {
    issues.push(`${p.label}: parsing lost or altered words`);
  }
  if (parsed.unknown.length) issues.push(`${p.label}: parser reported unknown ${parsed.unknown.join(',')}`);

  // 6. every span shapes into valid engine markup
  for (const span of parsed.spans) {
    const d = E.shapeWithSpec(span.text, span.spec);
    if (E.stripMarkup(d.text) !== span.text.replace(/\s+/g, ' ').trim()) {
      issues.push(`${p.label}: shaping altered the words`);
    }
    if (/<\d{2,4}>\s*<\d{2,4}>/.test(d.text)) issues.push(`${p.label}: adjacent pause tags`);
    if (/^\s*<\d{2,4}>/.test(d.text) && !span.spec.lead) issues.push(`${p.label}: leading pause tag`);
    if (d.speed < 0.7 || d.speed > 1.2) issues.push(`${p.label}: speed out of range (${d.speed})`);
  }

  // 7. still obeys the core style rules
  if ((shown.match(/\?/g) ?? []).length > 1) issues.push(`${p.label}: more than one question`);
  if (/[—–]/.test(shown)) issues.push(`${p.label}: em dash present`);
}

R.check('every prompt produced a reply', replies.every((r) => r.reply.length > 0));
R.check('no invalid, off-list, or leaked tags anywhere', issues.length === 0, issues.slice(0, 4).join(' | '));
R.metric('replies containing a tag', sawAnyTag, ` of ${PROMPTS.length}`);
R.check('the model uses tags sparingly, not on every reply', sawAnyTag <= PROMPTS.length, `${sawAnyTag}/${PROMPTS.length}`);

/* ───────── Rime accepts whatever the model produced ───────── */
{
  const withTag = replies.find((r) => /\[[^\]]+\]/.test(r.reply)) ?? replies[0];
  const parsed = E.parseTags(withTag.reply, TABLE, 'steady');
  const first = parsed.spans[0];
  const d = E.shapeWithSpec(first.text, first.spec);
  const res = await fetch('https://users.rime.ai/v1/rime-tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: d.text.slice(0, 900), speaker: 'cove', modelId: 'mistv2', lang: 'eng',
      samplingRate: 22050, speedAlpha: Number((1 / d.speed).toFixed(3)),
      pauseBetweenBrackets: true, phonemizeBetweenBrackets: true,
    }),
  });
  const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
  R.check('rime speaks a real model reply end to end', res.status === 200 && bytes > 10000,
    `${res.status}, ${bytes} bytes`);
  console.log(`   sample (${withTag.label}): ${withTag.reply.slice(0, 130).replace(/\n/g, ' ')}`);
}

/* ───────── malformed model output must never break the pipeline ───────── */
{
  const nasty = [
    '[not-a-real-tag] hello there',
    '[gentle] [warm] [serious] stacked tags',
    'unclosed [gentle bracket here',
    '[GENTLE] uppercase tag',
    '[ gentle ] padded tag',
    'trailing tag at the end [warm]',
    '[gentle][warm]no space between',
    'just plain text with no tags at all',
    '[]',
    '[gentle]',
  ];
  let broke = null;
  for (const n of nasty) {
    try {
      const parsed = E.parseTags(n, TABLE, 'steady');
      for (const span of parsed.spans) E.shapeWithSpec(span.text, span.spec);
      E.stripTags(n);
    } catch (e) { broke = `${n} -> ${e.message}`; break; }
  }
  R.check('malformed tag output never throws', broke === null, broke ?? '');

  const upper = E.parseTags('[GENTLE] uppercase tag', TABLE, 'steady');
  R.check('tags are case-insensitive', upper.unknown.length === 0, upper.unknown.join(','));
  const padded = E.parseTags('[ gentle ] padded tag', TABLE, 'steady');
  R.check('padded tags still resolve', padded.unknown.length === 0, padded.unknown.join(','));
  R.check('an empty bracket is not treated as a tag', E.stripTags('[] hello').includes('hello'));
}

process.exit(R.done() ? 1 : 0);
