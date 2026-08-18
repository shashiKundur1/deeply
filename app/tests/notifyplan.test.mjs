import assert from 'node:assert';
import { planNotifications, noteId, ID_PRACTICE, ID_HOMEWORK, ID_STREAK } from './dist/notifyplan.mjs';

let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '—', e.message); } };

const base = {
  schedule: [],
  practice: { enabled: false, hour: 8, minute: 30 },
  homeworkPending: false,
  sessionStreak: 0,
  counselorName: 'Dr. Elena',
};

test('empty state -> no notifications', () => {
  assert.deepEqual(planNotifications(base), []);
});

test('daily session rule expands to 7 weekday notes with Capacitor weekday mapping', () => {
  const plan = planNotifications({ ...base, schedule: [{ id: 'r1', hour: 21, minute: 0, days: [0,1,2,3,4,5,6], label: '', enabled: true }] });
  assert.equal(plan.length, 7);
  assert.deepEqual([...new Set(plan.map(p => p.weekday))].sort((a,b)=>a-b), [1,2,3,4,5,6,7]); // 1=Sunday
  for (const p of plan) { assert.equal(p.hour, 21); assert.equal(p.minute, 0); assert.ok(p.body.includes('Dr. Elena')); }
});

test('disabled rules and partial weeks respected', () => {
  const plan = planNotifications({ ...base, schedule: [
    { id: 'r1', hour: 9, minute: 15, days: [1, 3], label: 'Morning check-in', enabled: true },
    { id: 'r2', hour: 22, minute: 0, days: [0,1,2,3,4,5,6], label: '', enabled: false },
  ]});
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map(p => p.weekday).sort(), [2, 4]); // Mon, Wed -> capacitor 2, 4
  assert.ok(plan.every(p => p.body === 'Morning check-in'));
});

test('practice reminder appears only when enabled, daily (no weekday)', () => {
  const off = planNotifications(base);
  assert.ok(!off.some(p => p.id === ID_PRACTICE));
  const on = planNotifications({ ...base, practice: { enabled: true, hour: 7, minute: 45 } });
  const p = on.find(x => x.id === ID_PRACTICE);
  assert.ok(p); assert.equal(p.hour, 7); assert.equal(p.minute, 45); assert.equal(p.weekday, undefined);
});

test('homework nudge gated on pending homework', () => {
  assert.ok(!planNotifications(base).some(p => p.id === ID_HOMEWORK));
  assert.ok(planNotifications({ ...base, homeworkPending: true }).some(p => p.id === ID_HOMEWORK));
});

test('streak keeper needs streak >= 2 and mentions the number', () => {
  assert.ok(!planNotifications({ ...base, sessionStreak: 1 }).some(p => p.id === ID_STREAK));
  const p = planNotifications({ ...base, sessionStreak: 5 }).find(x => x.id === ID_STREAK);
  assert.ok(p && p.title.includes('5'));
});

test('ids unique across a fully loaded state', () => {
  const plan = planNotifications({
    schedule: [
      { id: 'rule-alpha', hour: 21, minute: 0, days: [0,1,2,3,4,5,6], label: '', enabled: true },
      { id: 'rule-beta', hour: 8, minute: 0, days: [0, 6], label: '', enabled: true },
    ],
    practice: { enabled: true, hour: 8, minute: 30 },
    homeworkPending: true,
    sessionStreak: 3,
    counselorName: 'Dr. Elena',
  });
  const ids = plan.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids: ' + ids.join(','));
  assert.ok(ids.every(id => Number.isInteger(id) && id > 0 && id < 2**31), 'java int range');
});

test('noteId deterministic + rule ids never collide with fixed namespace', () => {
  for (let i = 0; i < 300; i++) {
    const rid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    for (let d = 0; d < 7; d++) {
      const id = noteId(rid, d);
      assert.equal(id, noteId(rid, d));
      assert.ok(id < 1_000_000, 'rule id ' + id + ' stays under fixed namespace 2_000_00x');
    }
  }
});

console.log(`notifyplan: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
