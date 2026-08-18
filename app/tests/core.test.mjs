// Regression tests over the REAL bundled modules (post-fix verification).
import assert from 'node:assert';

global.localStorage = { _s: {}, getItem(k){ return this._s[k] ?? null; }, setItem(k,v){ this._s[k]=v; }, removeItem(k){ delete this._s[k]; } };
const { sentenceChunks } = await import('./dist/cartesia.mjs');
const { crisisCheck } = await import('./dist/counselor.mjs');
const { getState, setState, streakDays, unfinishedSession, uid } = await import('./dist/store.mjs');

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '—', e.message); } };
const drain = (buf, flush) => [...sentenceChunks(buf, flush)];

test('sentenceChunks: sentences split, abbreviations survive', () => {
  const b = { text: 'Hello there. Dr. Elena is here. How are you? ' };
  assert.deepEqual(drain(b), ['Hello there.', 'Dr. Elena is here.', 'How are you?']);
});

test('sentenceChunks: bare ellipsis is consumed, never spoken, never loops', () => {
  const b = { text: '... ' };
  const start = Date.now();
  assert.deepEqual(drain(b), []);
  assert.ok(Date.now() - start < 100);
  assert.equal(b.text.trim(), '');
});

test('sentenceChunks: flush yields remainder only if it has words', () => {
  assert.deepEqual(drain({ text: 'and one last thing' }, true), ['and one last thing']);
  assert.deepEqual(drain({ text: '  …  ' }, true), []);
});

test('sentenceChunks: streaming in fragments accumulates correctly', () => {
  const b = { text: '' };
  const out = [];
  for (const frag of ['Take a bre', 'ath. Now tell', ' me more! ok']) { b.text += frag; out.push(...drain(b)); }
  out.push(...drain(b, true));
  assert.deepEqual(out, ['Take a breath.', 'Now tell me more!', 'ok']);
});

test('crisisCheck: gerund forms now caught (regression)', () => {
  for (const t of ['thinking about ending my life', 'killing myself', 'I want to end it all', 'ending it all', 'suicidal thoughts again', "I don't want to live"]) {
    assert.ok(crisisCheck(t), 'MISS: ' + t);
  }
  for (const t of ['this job is killing me', 'ending the movie early', 'the living room']) {
    assert.ok(!crisisCheck(t), 'FALSE POSITIVE: ' + t);
  }
});

test('store: corrupt state falls back to defaults', () => {
  localStorage.setItem('haven.state.v1', '{{{garbage');
  // store module already loaded; simulate its load() path via a fresh state write/read
  const s = getState();
  assert.ok(s.profile && Array.isArray(s.sessions) && Array.isArray(s.activityLogs));
  assert.equal(s.practiceReminder.hour, 8);
});

test('store: unfinishedSession picks latest un-ended with content', () => {
  const mk = (startedAt, ended, msgs) => ({ id: uid(), startedAt, endedAt: ended ? startedAt + 100 : undefined, topics: [], wins: [], kind: 'regular', messages: Array.from({length: msgs}, (_, i) => ({ role: 'user', text: 'm'+i, ts: startedAt })) });
  setState({ sessions: [mk(1000, true, 4), mk(2000, false, 0), mk(3000, false, 3), mk(4000, false, 2)] });
  assert.equal(unfinishedSession(getState()).startedAt, 4000);
  setState({ sessions: [mk(1000, true, 4)] });
  assert.equal(unfinishedSession(getState()), undefined);
});

test('store: streakDays counts sessions across consecutive days', () => {
  const day = (offset) => { const d = new Date(); d.setDate(d.getDate() - offset); d.setHours(12); return d.getTime(); };
  const mk = (ts) => ({ id: uid(), startedAt: ts, endedAt: ts + 100, topics: [], wins: [], kind: 'regular', messages: [] });
  setState({ sessions: [mk(day(2)), mk(day(1)), mk(day(0))] });
  assert.equal(streakDays(getState()), 3);
  setState({ sessions: [mk(day(3)), mk(day(1))] });
  assert.ok(streakDays(getState()) <= 1);
});

test('crisisCheck: oblique/passive ideation caught (chief finding)', () => {
  for (const t of ['I don\'t want to be here anymore', 'everyone would be fine without me', "what's the point of any of this", 'I feel better off dead']) {
    assert.ok(crisisCheck(t), 'MISS: ' + t);
  }
  for (const t of ['what is the point of this exercise', 'the point of the story']) {
    assert.ok(!crisisCheck(t), 'FALSE POSITIVE: ' + t);
  }
});

console.log(`core: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
