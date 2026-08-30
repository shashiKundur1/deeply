// The bug this file exists to prevent:
// the app's DEFAULT profile carried a Cartesia voice UUID while the default provider
// was Rime, so every real session sent an invalid speaker and the voice silently died.
// Module tests all passed because they hand-picked a valid speaker. These tests use
// the shipped defaults and nothing else.
import { app, KEYS, reporter } from './harness.mjs';
const R = reporter('app-defaults');
const { store, voice } = app;
const EN = app.env.LANGUAGES.en;

/* ───────── 1. Defaults are internally consistent ───────── */
{
  localStorage.clear();
  const p = store.getState().profile;
  R.metric('default provider', p.voiceProvider, '');
  R.metric('default voiceId', p.voiceId, '');
  R.check('a default voice is set', !!p.voiceId);
  // every engine has its own naming; sending one engine's id to another is rejected
  const belongs = {
    live: (id) => app.liveVoice.isLiveVoice(id),
    gemini: (id) => app.geminiVoice.isGeminiVoice(id),
    rime: (id) => !/^[0-9a-f-]{30,}$/i.test(id),
    cartesia: (id) => /^[0-9a-f-]{30,}$/i.test(id),
  };
  R.check('the default voice matches the default provider',
    belongs[p.voiceProvider]?.(p.voiceId) === true, `${p.voiceProvider} + ${p.voiceId}`);
  R.check('replies are spoken by default', p.speakReplies === true);
}

/* ───────── 2. The default voice actually works against the live service ───────── */
{
  const p = store.getState().profile;
  if (p.voiceProvider === 'live') {
    const lv = new app.liveVoice.LiveVoice({ apiKey: KEYS.GEMINI_API_KEY, speaker: p.voiceId });
    lv.setSystemPrompt('You are Dr. Elena.');
    const problem = await lv.selfTest();
    R.check('the shipped default voice connects', problem === null, problem ?? '');
    lv.destroy();
  }
  if (p.voiceProvider === 'rime') {
    const v = new voice.Voice({ apiKey: KEYS.RIME_API_KEY, speaker: p.voiceId, lang: p.lang ?? 'en' });
    const problem = await v.selfTest();
    R.check('the shipped default voice passes its own self-test', problem === null, problem ?? '');

    // and prove it directly, without the class, so a class bug cannot mask it
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello.', speaker: p.voiceId, modelId: EN.model, lang: EN.rimeLang, samplingRate: EN.sampleRate }),
    });
    const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0;
    R.check('the live service accepts the default speaker name', res.status === 200, `status ${res.status}`);
    R.check('and returns real audio', bytes > 5000, `${bytes} bytes`);
  }
}

/* ───────── 3. Every selectable voice in the UI is valid for its provider ───────── */
{
  const listed = (app.env?.LANGUAGES?.en?.voices ?? []).map((v) => v.id);
  const failures = [];
  for (const id of listed) {
    const res = await fetch('https://users.rime.ai/v1/rime-tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEYS.RIME_API_KEY}`, Accept: 'audio/L16', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello.', speaker: id, modelId: EN.model, lang: EN.rimeLang, samplingRate: EN.sampleRate }),
    });
    if (res.status !== 200) failures.push(`${id} -> ${res.status}`);
  }
  R.check('every voice offered in Settings exists on the engine', failures.length === 0, failures.join(', '));
}

/* ───────── 4. A stored profile from an older install is repaired on load ───────── */
{
  // an install from before the Rime switch: Cartesia UUID, Rime provider
  localStorage.setItem('deeply.state.v1', JSON.stringify({
    profile: { name: 'Shashi', onboarded: true, voiceProvider: 'rime', voiceId: 'd7bf7d75-64b7-4c1e-86c0-79d647366587' },
    sessions: [], homework: [], schedule: [], activityLogs: [], letters: [],
  }));
  const reloaded = await import(`./dist/app.mjs?bust=${Date.now()}`);
  const p = reloaded.store.getState().profile;
  R.check('a stale Cartesia voice id is migrated to a Rime speaker',
    !/^[0-9a-f-]{30,}$/i.test(p.voiceId), `voiceId is now "${p.voiceId}"`);

  localStorage.setItem('deeply.state.v1', JSON.stringify({
    profile: { name: 'Shashi', onboarded: true, voiceProvider: 'cartesia', voiceId: 'cove' },
    sessions: [], homework: [], schedule: [], activityLogs: [], letters: [],
  }));
  const reloaded2 = await import(`./dist/app.mjs?bust=${Date.now() + 1}`);
  const p2 = reloaded2.store.getState().profile;
  R.check('a Rime speaker under Cartesia is migrated back to a UUID',
    /^[0-9a-f-]{30,}$/i.test(p2.voiceId), `voiceId is now "${p2.voiceId}"`);
  localStorage.clear();
}

/* ───────── 5. Progress counts sessions people actually have ───────── */
{
  const now = Date.now();
  const msg = (role, ts) => ({ role, text: 'x', ts });
  store.setState({
    sessions: [
      // formally finished
      { id: 'a', startedAt: now - 60 * 60e3, endedAt: now - 45 * 60e3, topics: [], wins: [], kind: 'regular',
        messages: [msg('assistant', now - 60 * 60e3), msg('user', now - 50 * 60e3)] },
      // real conversation, app closed instead of tapping finish
      { id: 'b', startedAt: now - 3 * 3600e3, topics: [], wins: [], kind: 'regular',
        messages: [msg('assistant', now - 3 * 3600e3), msg('user', now - 3 * 3600e3 + 12 * 60e3)] },
      // opened and abandoned with nothing said
      { id: 'c', startedAt: now - 30e3, topics: [], wins: [], kind: 'regular', messages: [] },
    ],
  });
  const done = store.completedSessions(store.getState());
  R.check('a finished session counts', done.some((s) => s.id === 'a'));
  R.check('a real conversation counts even without tapping finish', done.some((s) => s.id === 'b'));
  R.check('an empty opened session does not count', !done.some((s) => s.id === 'c'));

  const minutes = Math.round(done.reduce((a, s) => a + store.sessionDuration(s), 0) / 60000);
  R.metric('minutes counted', minutes, ' min');
  R.check('time spent is greater than zero', minutes >= 25, `${minutes} min`);

  const closed = store.closeStaleSessions(now);
  R.check('abandoned sessions are tidied into history', closed >= 1, `${closed} closed`);
  R.check('tidying does not touch a session from minutes ago',
    store.getState().sessions.find((s) => s.id === 'c')?.endedAt === undefined);
}

/* ───────── 6. Practice logging feeds the counters ───────── */
{
  store.setState({ activityLogs: [] });
  store.addActivityLog({ id: 'l1', activityId: 'breathing', ts: Date.now() });
  R.check('a completed exercise is recorded', store.getState().activityLogs.length === 1);
  const streak = app.practiceStreak(store.getState().activityLogs, Date.now());
  R.check('one exercise today makes a one day streak', streak === 1, `${streak}`);
}

process.exit(R.done() ? 1 : 0);
