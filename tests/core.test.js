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

const at = (type, amount, date) => ({ id: date + type, type, amount, cat: type === 'income' ? 'salary' : 'home', note: '', date });
test('balance carries over months, can go below zero, and ignores the future', () => {
  const s = c.emptyState();
  s.entries.push(at('income', 1000, '2026-01-10'), at('expense', 2500, '2026-02-10'), at('expense', 100, '2026-03-20'));
  assert.equal(c.balanceOn(s, '2026-01-31'), 1000);
  assert.equal(c.balanceOn(s, '2026-03-01'), -1500);
  c.setBalance(s, 50000, '2026-03-01');
  assert.equal(c.balanceOn(s, '2026-03-01'), 50000);
  assert.equal(c.balanceOn(s, '2026-03-20'), 49900);
  c.setBalance(s, -300, '2026-03-20');
  assert.equal(c.balanceOn(s, '2026-03-20'), -300);
  assert.deepEqual(c.totals(s.entries), { income: 1000, expense: 2600, left: -1600 });
});
test('balance series matches the balance on every day', () => {
  const s = c.emptyState(); s.opening = 700;
  s.entries.push(at('income', 1000, '2026-01-10'), at('expense', 300, '2026-01-12'), at('expense', 5, '2026-01-20'));
  const line = c.balanceSeries(s, '2026-01-10', '2026-01-15');
  assert.equal(line.length, 6);
  for (const p of line) assert.equal(p.value, c.balanceOn(s, p.date));
});
test('usual month skips the running month and an incomplete first month', () => {
  const s = c.emptyState();
  assert.equal(c.usualMonth(s, '2026-04-10'), null);
  s.entries.push(at('expense', 999, '2026-01-20'), at('expense', 200, '2026-02-03'), at('income', 600, '2026-03-03'), at('expense', 5000, '2026-04-02'));
  assert.deepEqual(c.usualMonth(s, '2026-04-10'), { months: 2, income: 300, expense: 100 });
});
test('periods: three months end with the month, a year is the calendar year, all time covers every entry', () => {
  const s = c.emptyState();
  assert.deepEqual(c.periodOf(s, 'all', '2026-05', '2026-12-23'), { from: '2026-12', to: '2026-12' });
  s.entries.push(at('expense', 100, '2025-11-30'), at('expense', 200, '2026-01-01'), at('expense', 400, '2026-12-31'), at('expense', 800, '2027-01-01'));
  const sum = (kind, m) => c.totals(c.inPeriod(s, c.periodOf(s, kind, m, '2026-12-23'))).expense;
  assert.equal(sum('month', '2026-01'), 200);
  assert.equal(sum('quarter', '2026-01'), 300);
  assert.equal(sum('year', '2026-06'), 600);
  assert.equal(sum('all', '2026-06'), 1500);
});
test('bars always include the chosen period', () => {
  const s = c.emptyState();
  s.entries.push(at('expense', 100, '2026-08-02'));
  const months = (kind, m, today = '2026-12-23') => c.columns(s, kind, m, today).map((x) => x.from);
  assert.deepEqual(months('month', '2026-12'), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(months('quarter', '2026-12').at(-1), '2026-12');
  for (const m of ['2025-02', '2026-10', '2026-12', '2027-03']) for (const kind of ['month', 'quarter']) {
    const { from, to } = c.periodOf(s, kind, m, '2026-12-23');
    assert.equal(months(kind, m).length, 6);
    assert(months(kind, m).includes(from) && months(kind, m).includes(to), `${kind} ${m}`);
  }
  assert.equal(months('year', '2026-03').length, 12);
  assert.equal(months('all', '2026-03').length, 6);
  s.entries.push(at('expense', 100, '2024-02-10'));
  assert.deepEqual(c.columns(s, 'all', '2026-03', '2026-12-23').map((x) => [x.from, x.to]), [['2024-01', '2024-12'], ['2025-01', '2025-12'], ['2026-01', '2026-12']]);
});
test('monthly average uses only finished, complete months of the period', () => {
  const s = c.emptyState();
  const avg = (span, today) => c.monthlyAverage(s, s.entries, span, today);
  assert.equal(avg({ from: '2026-01', to: '2026-03' }, '2026-03-10'), null);
  s.entries.push(at('expense', 900, '2026-01-20'), at('expense', 300, '2026-02-03'), at('expense', 5000, '2026-04-02'));
  assert.deepEqual(avg({ from: '2026-01', to: '2026-12' }, '2026-04-10'), { months: 2, amount: 150 });
  assert.equal(avg({ from: '2026-04', to: '2026-04' }, '2026-04-10'), null);
});
