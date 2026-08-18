import assert from 'node:assert';
import * as mod from './dist/activities.mjs';
const { ACTIVITIES, dailyPlan, doneToday, completedToday, practiceStreak, dateKey, byId } = mod;

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '—', e.message); } };

test('activity defs are well-formed', () => {
  assert.ok(ACTIVITIES.length >= 7);
  for (const a of ACTIVITIES) {
    assert.ok(a.id && a.title && a.minutes > 0 && a.blurb, a.id);
    if (a.kind === 'timed') assert.ok(a.phases?.length, a.id + ' phases');
    if (a.kind === 'steps') assert.ok(a.steps?.length, a.id + ' steps');
    if (a.kind === 'journal') assert.ok(a.prompts?.length, a.id + ' prompts');
  }
  assert.equal(new Set(ACTIVITIES.map((a) => a.id)).size, ACTIVITIES.length, 'unique ids');
});

test('dailyPlan: deterministic, 3 distinct, includes calming anchor', () => {
  for (let d = 1; d <= 28; d++) {
    const key = `2026-08-${String(d).padStart(2, '0')}`;
    const p1 = dailyPlan(key, []);
    const p2 = dailyPlan(key, []);
    assert.deepEqual(p1, p2, 'deterministic ' + key);
    assert.equal(p1.length, 3, key);
    assert.equal(new Set(p1).size, 3, 'distinct ' + key);
    assert.ok(p1[0] === 'breathing' || p1[0] === 'grounding', 'anchor ' + key);
    for (const id of p1) assert.ok(byId(id), 'valid id ' + id);
  }
});

test('dailyPlan: rotation covers the full library over a month', () => {
  const seen = new Set();
  for (let d = 1; d <= 31; d++) dailyPlan(`2026-07-${String(d).padStart(2, '0')}`, []).forEach((id) => seen.add(id));
  const nonAnchor = ACTIVITIES.filter((a) => !['breathing', 'grounding'].includes(a.id));
  const missing = nonAnchor.filter((a) => !seen.has(a.id));
  assert.ok(missing.length <= 1, 'missing from month rotation: ' + missing.map((a) => a.id).join(','));
});

test('dailyPlan: topic biasing pulls relevant activities forward', () => {
  let topicalHits = 0;
  for (let d = 1; d <= 14; d++) {
    const plan = dailyPlan(`2026-08-${String(d).padStart(2, '0')}`, ['performance anxiety']);
    const picks = plan.slice(1);
    if (picks.some((id) => byId(id).topics?.includes('performance anxiety'))) topicalHits++;
  }
  assert.ok(topicalHits >= 10, 'topical picks on ' + topicalHits + '/14 days');
});

test('doneToday respects local midnight boundaries', () => {
  const noon = new Date(2026, 7, 18, 12, 0).getTime();
  const lateYesterday = new Date(2026, 7, 17, 23, 59).getTime();
  const logs = [{ id: '1', activityId: 'breathing', ts: lateYesterday }];
  assert.equal(doneToday(logs, 'breathing', noon), false);
  logs.push({ id: '2', activityId: 'breathing', ts: new Date(2026, 7, 18, 0, 1).getTime() });
  assert.equal(doneToday(logs, 'breathing', noon), true);
});

test('completedToday counts plan intersections only', () => {
  const now = new Date(2026, 7, 18, 12).getTime();
  const logs = [
    { id: '1', activityId: 'breathing', ts: now - 1000 },
    { id: '2', activityId: 'win-log', ts: now - 2000 },
    { id: '3', activityId: 'not-in-plan', ts: now - 3000 },
  ];
  assert.equal(completedToday(logs, ['breathing', 'win-log', 'bodyscan'], now), 2);
});

test('practiceStreak: consecutive days, gap breaks, yesterday counts', () => {
  const day = (d, h = 10) => new Date(2026, 7, d, h).getTime();
  const mk = (days) => days.map((d, i) => ({ id: String(i), activityId: 'breathing', ts: day(d) }));
  assert.equal(practiceStreak([], day(18)), 0);
  assert.equal(practiceStreak(mk([18]), day(18, 20)), 1);
  assert.equal(practiceStreak(mk([16, 17, 18]), day(18, 20)), 3);
  assert.equal(practiceStreak(mk([15, 16, 17]), day(18, 20)), 3); // today not yet done -> counts from yesterday
  assert.equal(practiceStreak(mk([14, 15, 17]), day(18, 20)), 1); // gap on 16 breaks
  // double log same day counts once
  const dbl = [...mk([17, 18]), { id: 'x', activityId: 'win-log', ts: day(18, 11) }];
  assert.equal(practiceStreak(dbl, day(18, 20)), 2);
});

test('dateKey stable across times of day', () => {
  assert.equal(dateKey(new Date(2026, 0, 5, 0, 0).getTime()), dateKey(new Date(2026, 0, 5, 23, 59).getTime()));
});

test('heatGrid: 12x7 grid, correct counts, future flagged', () => {
  const { heatGrid } = mod;
  const now = new Date(2026, 7, 18, 12).getTime(); // Tue
  const logs = [
    { id: '1', activityId: 'a', ts: new Date(2026, 7, 18, 9).getTime() },
    { id: '2', activityId: 'b', ts: new Date(2026, 7, 18, 10).getTime() },
    { id: '3', activityId: 'a', ts: new Date(2026, 7, 10, 9).getTime() },
  ];
  const grid = heatGrid(logs, now);
  assert.equal(grid.length, 12);
  for (const col of grid) assert.equal(col.length, 7);
  const flat = grid.flat();
  const today = flat.find((c) => c.key === '2026-08-18');
  assert.equal(today.count, 2);
  assert.equal(flat.find((c) => c.key === '2026-08-10').count, 1);
  // future cells this week flagged
  assert.ok(flat.some((c) => c.inFuture));
  // grid ends on the Saturday of the current week
  assert.equal(grid.at(-1).at(-1).key, '2026-08-22');
});

console.log(`activities: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
