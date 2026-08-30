// How Elena actually behaves now: she chooses her own length, she knows what was
// practised in the app, and she closes the session herself instead of asking.
import { app, KEYS, gem, text, reporter } from './harness.mjs';
const R = reporter('behaviour');
const { store, counselor, activities } = app;

const ACTS = activities?.ACTIVITIES ?? app.ACTIVITIES ?? [];
const DAY = 86400000;
const session = () => ({ id: 't', startedAt: Date.now(), topics: [], wins: [], messages: [], kind: 'regular' });

const ask = async (sys, turns) => {
  const j = await gem('gemini-3.7-flash:generateContent', {
    contents: turns.map((t, i) => ({ role: i % 2 ? 'model' : 'user', parts: [{ text: t }] })),
    systemInstruction: { parts: [{ text: sys }] },
    generationConfig: { temperature: 0.85, thinkingConfig: { thinkingBudget: -1 } },
  });
  return text(j).trim();
};
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;

store.setState({ profile: { ...store.getState().profile, name: 'Shashi', lang: 'en', onboarded: true } });

/* ───────── 1. She goes long when the moment asks for it ───────── */
{
  store.setState({ activityLogs: [], homework: [], sessions: [] });
  const sys = counselor.buildSystem(session(), []);
  R.check('the prompt no longer caps her at a few sentences', !/SHORT turns|One to four sentences/.test(sys));
  R.check('the prompt hands her the length decision', /LENGTH IS YOURS TO CHOOSE/.test(sys));

  const teach = await ask(sys, [
    'Can you explain properly why I freeze up every time, and what exactly I should do about it? Take your time, I want to understand it fully.',
  ]);
  R.metric('explanation length', words(teach), ' words');
  R.check('a request to explain gets a real explanation, not two lines',
    words(teach) >= 180, `${words(teach)} words`);
  R.check('it is spoken prose, not a bulleted handout', !/^\s*[-*•]\s/m.test(teach));

  const held = await ask(sys, ['I just found out my wife has been faking it for six years. I cannot breathe.']);
  R.metric('raw-moment length', words(held), ' words');
  R.check('a raw moment gets a shorter, gentler turn', words(held) < words(teach),
    `${words(held)} vs ${words(teach)}`);
  R.check('she varies her length by moment', Math.abs(words(teach) - words(held)) > 60,
    `${words(teach)} vs ${words(held)}`);
}

/* ───────── 2. She can see what was actually practised ───────── */
{
  const now = Date.now();
  store.setState({
    activityLogs: [
      { id: 'a', activityId: ACTS[0]?.id ?? 'breathing', ts: now - 11 * DAY, note: 'felt calmer after' },
      { id: 'b', activityId: ACTS[0]?.id ?? 'breathing', ts: now - 13 * DAY },
    ],
    homework: [], sessions: [],
  });
  const sys = counselor.buildSystem(session(), []);
  R.check('the prompt carries real practice history', /PRACTICE HISTORY/.test(sys));
  R.check('it states how long the gap has been', /IT HAS BEEN 1[01] DAYS/.test(sys),
    (sys.match(/IT HAS BEEN[^\n]*/) ?? ['not stated'])[0]);
  R.check('it names what they never tried', /never tried:/.test(sys));

  const reply = await ask(sys, ['hey, I am back']);
  R.check('she notices the drift out loud without being told',
    /(eleven|11|couple of weeks|two weeks|a while|since)/i.test(reply), reply.slice(0, 130));
  R.check('she does not read the numbers back like a report',
    !/last 30 days|activityId|PRACTICE HISTORY/i.test(reply));

  // and with no history at all she must not invent one
  store.setState({ activityLogs: [] });
  const sysEmpty = counselor.buildSystem(session(), []);
  R.check('an empty history is stated as empty', /has not completed a single exercise/.test(sysEmpty));
}

/* ───────── 3. She closes the session herself ───────── */
{
  store.setState({ activityLogs: [], homework: [], sessions: [] });
  const sys = counselor.buildSystem(session(), []);
  R.check('the prompt teaches the closing marker', /<<END_SESSION>>/.test(sys));

  const bye = await ask(sys, [
    'I think that is everything for today, thank you so much.',
    'Of course. Before we close, how are you leaving this feeling?',
    'Honestly lighter. I am done for today, goodbye Elena.',
  ]);
  R.check('a clear goodbye is closed out with the marker', /<<\s*END[_\s-]?SESSION\s*>>/i.test(bye),
    bye.slice(-160));
  R.check('she does not answer a goodbye with another question',
    !/\?\s*(<<END_SESSION>>)?\s*$/.test(bye.replace(/<<[^>]*>>/g, '').trim()), bye.slice(-120));

  const mid = await ask(sys, ['I want to talk about what happened last night, it really shook me.']);
  R.check('mid-session work is never marked as closed', !/END_SESSION/i.test(mid), mid.slice(0, 120));
}


/* ───────── 4. She takes a real history, a little at a time ───────── */
{
  const { intake } = app;
  store.setState({ activityLogs: [], homework: [], sessions: [], intakeFacts: {} });

  R.check('an empty history reads as zero per cent', intake.coverage({}) === 0);
  R.check('every domain filled reads as one hundred',
    intake.coverage(Object.fromEntries(intake.INTAKE_DOMAINS.map((d) => [d.id, 'x']))) === 100);
  R.check('easy ground is asked before the heaviest',
    intake.missingDomains({})[0].depth === 1);
  R.check('the heaviest domains exist but sit last',
    intake.INTAKE_DOMAINS.find((d) => d.id === 'trauma')?.depth === 3
    && intake.missingDomains({}).at(-1).depth === 3);
  R.check('merging keeps the fuller answer',
    intake.mergeFacts({ basics: 'lives in Bangalore' }, { basics: 'lives in Bangalore with parents, works in tech' })
      .basics.includes('works in tech'));
  R.check('unknown domains are ignored, not stored',
    intake.mergeFacts({}, { not_a_domain: 'junk' }).not_a_domain === undefined);

  const sys = counselor.buildSystem(session(), []);
  R.check('the prompt states how much is still unknown', /WHAT YOU STILL DO NOT KNOW/.test(sys));
  R.check('it forbids running a questionnaire', /never as a questionnaire|never run a checklist/.test(sys));
  R.check('it asks about their real activities', /hobbies, exercise/.test(sys));

  const opener = await ask(sys, ['hi']);
  const qs = (opener.match(/\?/g) ?? []).length;
  R.metric('questions in one turn', qs);
  R.check('she does not interrogate on the first turn', qs <= 2, `${qs} questions`);
  R.check('she does not announce that she is collecting data',
    !/(collect|gather).{0,20}(information|data)|intake form|questionnaire/i.test(opener), opener.slice(0, 120));

  // she must build on what she already knows rather than re-asking
  store.setState({ intakeFacts: { basics: 'Lives in Bangalore with his parents, works as a developer.' } });
  const sys2 = counselor.buildSystem(session(), []);
  R.check('known facts are handed back to her', /Lives in Bangalore/.test(sys2));
  R.check('she is told not to re-ask them', /never re-ask what is already here/.test(sys2));
  R.metric('coverage with one domain', intake.coverage(store.getState().intakeFacts), '%');
}

/* ───────── 5. Practices are built from their real life ───────── */
{
  store.setState({
    intakeFacts: {
      basics: 'Lives in Bangalore, works as a developer.',
      activities: 'Plays badminton on Sundays, cooks most evenings, used to run but stopped a year ago.',
    },
    activityLogs: [], homework: [], sessions: [],
  });
  const sys = counselor.buildSystem(session(), []);
  const reply = await ask(sys, [
    'I need something to do this week to get out of my own head. Give me something real.',
  ]);
  R.check('the suggestion uses something from their actual life',
    /badminton|cook|cooking|run|running/i.test(reply), reply.slice(0, 180));
}


/* ───────── 6. The history map grows, and bad data cannot corrupt it ───────── */
{
  const { intake } = app;
  const extra = [{ id: 'faith', label: 'Faith', seeking: 'what he was raised to believe about desire', depth: 2 }];
  R.check('a new area joins the map', intake.allDomains(extra).length === intake.INTAKE_DOMAINS.length + 1);
  R.check('coverage counts the new area too',
    intake.coverage({ faith: 'raised Hindu, guilt around desire' }, extra) > 0);
  R.check('a duplicate id cannot shadow a seeded area',
    intake.allDomains([{ id: 'basics', label: 'x', seeking: 'y', depth: 1 }]).length === intake.INTAKE_DOMAINS.length);

  const cleaned = intake.cleanDomains([
    { id: 'Night Shifts', label: 'Night shifts', seeking: 'how his rotating shifts wreck sleep and closeness', depth: 2 },
    { label: 'x', seeking: 'too short a label' },              // rejected
    { label: 'No seeking given', seeking: 'short' },            // rejected
    { id: 'basics', label: 'Dup', seeking: 'already a seeded domain id' }, // rejected
  ]);
  R.check('only well-formed areas survive', cleaned.length === 1, `${cleaned.length}`);
  R.check('ids are normalised', cleaned[0].id === 'night_shifts', cleaned[0]?.id);
  R.check('garbage is ignored entirely', intake.cleanDomains('not an array').length === 0);
  R.check('it cannot flood the map at once',
    intake.cleanDomains(Array.from({ length: 20 }, (_, i) => ({
      id: `d${i}`, label: `Area ${i}`, seeking: 'something worth understanding here' }))).length <= 4);
}

/* ───────── 7. Elena can write an exercise, and it is actually runnable ───────── */
{
  const { intake } = app;
  const good = intake.cleanActivity({
    title: 'The first time you remember',
    minutes: 12, kind: 'journal',
    blurb: 'Sit with the earliest memory and separate what happened from what you were told it meant.',
    whyItHelps: 'Shame attaches to the story, not the event.',
    prompts: ['How old were you, and where were you?', 'What did your body feel?', 'What did you decide it meant about you?'],
  });
  R.check('a well-formed exercise is accepted', good !== null);
  R.check('it is marked as hers, not built in', intake.isOwnActivity(good.id), good?.id);
  R.check('the player has something to show', good.prompts.length === 3);
  R.check('a journal with no prompts is refused',
    intake.cleanActivity({ title: 'Empty', blurb: 'nothing to do here at all', kind: 'journal' }) === null);
  R.check('a timed exercise with no phases is refused',
    intake.cleanActivity({ title: 'Empty', blurb: 'nothing to do here at all', kind: 'timed' }) === null);
  R.check('absurd durations are clamped',
    intake.cleanActivity({ title: 'Long', blurb: 'a very long sit indeed', kind: 'journal',
      prompts: ['what came up'], minutes: 9999 }).minutes <= 60);
  R.check('ids never collide with the built-in library',
    intake.cleanActivity({ title: 'Slow breathing', blurb: 'same name as a built in one', kind: 'journal',
      prompts: ['how did it go'] }).id !== 'breathing');

  // and the model can actually produce one on demand
  store.setState({ intakeFacts: {}, customDomains: [], customActivities: [], sessions: [], activityLogs: [], homework: [] });
  const j = await gem('gemini-3.7-flash:generateContent', {
    contents: [{ role: 'user', parts: [{ text:
      'Transcript:\nClient: I have never told anyone this. I think the shame started the very first time I masturbated, I was maybe eleven and my mother walked in. I have never looked at that memory properly.\nDr. Elena: That sounds like it has been sitting there a long time. Would you be willing to go back and look at it with me, slowly?\nClient: Yes. I think I need to.' }] }],
    systemInstruction: { parts: [{ text:
      'Return strict JSON only: {"newActivity": {"title": string, "minutes": number, "kind": "journal"|"steps"|"timed", "blurb": string, "whyItHelps": string, "prompts": string[]}}. Write a gentle guided reflection for this client to sit with that specific memory.' }] },
    generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
  });
  let made = null;
  try { made = intake.cleanActivity(JSON.parse(text(j)).newActivity); } catch { /* handled by the check */ }
  R.check('the model can author a memory reflection that passes validation', made !== null,
    made ? `"${made.title}" (${made.kind}, ${made.minutes}m, ${made.prompts?.length ?? 0} prompts)` : 'nothing usable');
  if (made) R.metric('authored exercise', `"${made.title}" — ${made.prompts?.[0]?.slice(0, 60) ?? ''}`, '');
}

/* ───────── 8. An authored exercise reaches the Practice tab and the player ───────── */
{
  const { intake } = app;
  const made = intake.cleanActivity({
    title: 'Your first memory of desire', minutes: 10, kind: 'journal',
    blurb: 'A slow look back at where the story started.',
    prompts: ['Where were you?', 'What did you feel then?', 'What would you tell that person now?'],
  });
  store.setState({ customActivities: [made] });
  app.setAuthoredActivities([made]);
  R.check('it appears in the full exercise list', app.allActivities().some((a) => a.id === made.id));
  R.check('the player can resolve it by id', app.byId(made.id)?.title === made.title);
  R.check('the built-in library is still intact',
    app.allActivities().length === intake.INTAKE_DOMAINS.length - intake.INTAKE_DOMAINS.length + app.ACTIVITIES.length + 1);
  store.setState({ customActivities: [] });
  app.setAuthoredActivities([]);
}

process.exit(R.done() ? 1 : 0);
