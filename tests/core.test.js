// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.js';

const rule = (o) => ({ id: 'r', type: 'expense', amount: 65000, cat: 'home', note: '', freq: 'monthly', start: '2026-01-31', next: 0, ...o });

test('monthly rule on the 31st uses short months, then returns to the 31st', () => {
  const s = c.emptyState(); s.rules.push(rule());
  assert.equal(c.fillRecurring(s, '2026-04-30'), 4);
  assert.deepEqual(s.entries.map((e) => e.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});
test('filling twice adds nothing, and a deleted entry stays deleted', () => {
  const s = c.emptyState(); s.rules.push(rule());
  c.fillRecurring(s, '2026-03-31'); s.entries.pop();
  assert.equal(c.fillRecurring(s, '2026-03-31'), 0);
  assert.equal(s.entries.length, 2);
});
test('weekly crosses the year, yearly handles 29 February, future start waits', () => {
  assert.equal(c.occurrence(rule({ freq: 'weekly', start: '2026-12-28' }), 1), '2027-01-04');
  assert.equal(c.occurrence(rule({ freq: 'yearly', start: '2028-02-29' }), 1), '2029-02-28');
  assert.equal(c.occurrence(rule({ freq: 'yearly', start: '2028-02-29' }), 4), '2032-02-29');
  const s = c.emptyState(); s.rules.push(rule({ start: '2027-01-01' }));
  assert.equal(c.fillRecurring(s, '2026-12-31'), 0);
});
test('month shift across years', () => {
  assert.equal(c.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(c.shiftMonth('2026-01', -1), '2025-12');
});
test('totals and category shares', () => {
  const e = (type, amount, cat) => ({ type, amount, cat });
  const list = [e('income', 200000, 'salary'), e('expense', 3010, 'home'), e('expense', 990, 'fun'), e('expense', 2000, 'fun')];
  assert.deepEqual(c.totals(list), { income: 200000, expense: 6000, left: 194000 });
  assert.deepEqual(c.byCategory(list, 'expense').map((x) => [x.cat, x.amount]), [['home', 3010], ['fun', 2990]]);
});
test('keypad', () => {
  const type = (keys) => [...keys].reduce((t, k) => c.typeKey(t, k), '');
  assert.equal(type('012.345'), '12.34');
  assert.equal(c.toCents(type('.5')), 50);
  assert.equal(c.toCents('19.99'), 1999);
  assert.equal(c.toCents(''), 0);
  assert.equal(type('123456789'), '1234567');
  for (const n of [1, 10, 100, 1999, 123450]) assert.equal(c.toCents(c.fromCents(n)), n);
});
test('backup round trip keeps everything', () => {
  const s = c.emptyState(); s.rules.push(rule({ note: 'Najemnina čšž' })); c.fillRecurring(s, '2026-05-01');
  assert.deepEqual(c.readState(JSON.parse(JSON.stringify(s))), s);
});
test('damaged or foreign backups are refused', () => {
  const broken = (fn) => { const s = c.emptyState(); s.entries.push({ id: 'a', type: 'expense', amount: 100, cat: 'home', note: '', date: '2026-01-01' }); fn(s); return s; };
  c.readState(broken(() => {}));
  for (const fn of [(s) => s.app = 'x', (s) => s.version = 2, (s) => delete s.rules, (s) => s.entries[0].amount = 1.5,
    (s) => s.entries[0].amount = -1, (s) => s.entries[0].cat = 'nope', (s) => s.entries[0].date = '2026-02-30',
    (s) => s.entries.push(s.entries[0]), (s) => s.entries[0].type = 'income'])
    assert.throws(() => c.readState(broken(fn)));
  assert.throws(() => c.readState(null)); assert.throws(() => c.readState([]));
});
