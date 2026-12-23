// Pure money logic: no screen, no storage. Amounts are whole cents, dates are 'YYYY-MM-DD'.

export const VERSION = 1;
export const FREQS = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'BAM', 'RSD', 'PLN', 'CZK', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD'];
export const MAX_CENTS = 999999999;

const cat = (id, type, name, icon) => ({ id, type, name, icon, hidden: false });

export function emptyState() {
  return {
    app: 'money', version: VERSION, currency: 'EUR',
    categories: [
      cat('groceries', 'expense', 'Groceries', 'shopping-cart'),
      cat('eating-out', 'expense', 'Eating out', 'utensils'),
      cat('home', 'expense', 'Home', 'house'),
      cat('transport', 'expense', 'Transport', 'car'),
      cat('bills', 'expense', 'Bills', 'zap'),
      cat('health', 'expense', 'Health', 'heart-pulse'),
      cat('shopping', 'expense', 'Shopping', 'shopping-bag'),
      cat('fun', 'expense', 'Fun', 'ticket'),
      cat('subscriptions', 'expense', 'Subscriptions', 'repeat'),
      cat('other-expense', 'expense', 'Other', 'ellipsis'),
      cat('salary', 'income', 'Salary', 'briefcase'),
      cat('gifts', 'income', 'Gifts', 'gift'),
      cat('refunds', 'income', 'Refunds', 'banknote'),
      cat('other-income', 'income', 'Other', 'ellipsis'),
    ],
    opening: null, entries: [], rules: [], lastBackup: null, changes: 0,
  };
}

/* ---------- dates ---------- */

const pad = (n) => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
export const localToday = (now = new Date()) => iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
export const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return y >= 1970 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
}

export function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// Keeps the day of the month, or uses the last day when the month is shorter.
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return iso(ny, nm, Math.min(d, daysIn(ny, nm)));
}

export const shiftMonth = (month, n) => addMonths(`${month}-01`, n).slice(0, 7);

/* ---------- recurring entries ---------- */

// Always counted from the start date, so a rule for the 31st returns to the 31st after February.
export function occurrence(rule, n = rule.next) {
  if (rule.freq === 'weekly') return addDays(rule.start, 7 * n);
  return addMonths(rule.start, rule.freq === 'yearly' ? 12 * n : n);
}

// Adds every occurrence that is due. Returns how many entries were added.
export function fillRecurring(state, today) {
  let added = 0;
  for (const rule of state.rules) {
    for (let date = occurrence(rule); date <= today; date = occurrence(rule)) {
      const { type, amount, cat, note } = rule;
      state.entries.push({ id: `${rule.id}:${rule.next}`, type, amount, cat, note, date, rule: rule.id });
      rule.next += 1;
      added += 1;
    }
  }
  return added;
}

/* ---------- totals ---------- */

export const inMonth = (state, month) => state.entries.filter((e) => e.date.startsWith(month));

export function totals(entries) {
  let income = 0, expense = 0;
  for (const e of entries) e.type === 'income' ? income += e.amount : expense += e.amount;
  return { income, expense, left: income - expense };
}

// Largest first: [{ cat, amount, share }]
export function byCategory(entries, type) {
  const sums = new Map();
  let total = 0;
  for (const e of entries) if (e.type === type) {
    sums.set(e.cat, (sums.get(e.cat) || 0) + e.amount);
    total += e.amount;
  }
  return [...sums].map(([id, amount]) => ({ cat: id, amount, share: amount / total }))
    .sort((a, b) => b.amount - a.amount);
}

// Newest day first; within a day, latest added first.
export function byDay(entries) {
  const days = new Map();
  entries.map((e, i) => [e, i])
    .sort(([a, i], [b, j]) => (a.date < b.date ? 1 : a.date > b.date ? -1 : j - i))
    .forEach(([e]) => days.has(e.date) ? days.get(e.date).push(e) : days.set(e.date, [e]));
  return [...days];
}

/* ---------- balance ---------- */

const signed = (e) => e.type === 'income' ? e.amount : -e.amount;

// Money on hand at the end of a day: the opening amount plus everything up to that day.
export function balanceOn(state, date) {
  let sum = state.opening || 0;
  for (const e of state.entries) if (e.date <= date) sum += signed(e);
  return sum;
}

// Makes today's balance match the real one. Income and expense totals stay as they are.
export function setBalance(state, cents, today) {
  state.opening = 0;
  state.opening = cents - balanceOn(state, today);
}

export const firstDate = (state) => state.entries.reduce((min, e) => !min || e.date < min ? e.date : min, null);

// One point per day, both ends included: [{ date, value }]
export function balanceSeries(state, from, to) {
  const moves = new Map();
  for (const e of state.entries) if (e.date > from && e.date <= to) moves.set(e.date, (moves.get(e.date) || 0) + signed(e));
  const out = [];
  let value = balanceOn(state, from);
  for (let date = from; date <= to; date = addDays(date, 1)) {
    value += moves.get(date) || 0;
    out.push({ date, value });
  }
  return out;
}

// Average of up to six finished months. A first month that began after the 7th is left out as incomplete.
export function usualMonth(state, today) {
  const first = firstDate(state);
  if (!first) return null;
  const start = first.slice(8) <= '07' ? first.slice(0, 7) : shiftMonth(first.slice(0, 7), 1);
  const list = [];
  for (let m = shiftMonth(today.slice(0, 7), -1); m >= start && list.length < 6; m = shiftMonth(m, -1)) list.push(totals(inMonth(state, m)));
  if (!list.length) return null;
  const mean = (k) => Math.round(list.reduce((n, t) => n + t[k], 0) / list.length);
  return { months: list.length, income: mean('income'), expense: mean('expense') };
}

/* ---------- amount keypad ---------- */

// The typed text always uses '.', whatever the phone's language shows.
export function typeKey(text, key) {
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') return text.includes('.') ? text : (text || '0') + '.';
  if (!/^\d$/.test(key)) return text;
  const [whole, cents] = text.split('.');
  if (cents !== undefined) return cents.length >= 2 ? text : text + key;
  if (whole === '0') return key;
  return whole.length >= 7 ? text : text + key;
}

export function toCents(text) {
  const [whole, cents = ''] = text.split('.');
  return Number(whole || 0) * 100 + Number(cents.padEnd(2, '0'));
}

export const fromCents = (c) => c % 100 ? (c / 100).toFixed(2) : String(c / 100);

/* ---------- backup ---------- */

// Checks everything in a saved or restored file and returns a clean copy. Throws when it isn't usable.
export function readState(raw) {
  const bad = (why) => { throw new Error(why); };
  const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
  const id = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
  const unique = (list, what) => {
    if (new Set(list.map((x) => x.id)).size !== list.length) bad(`It contains duplicate ${what}.`);
    return list;
  };
  if (!raw || typeof raw !== 'object' || raw.app !== 'money') bad('This is not a Money backup file.');
  if (!(raw.version <= VERSION)) bad('This backup was made by a newer version of the app.');
  for (const k of ['categories', 'entries', 'rules']) if (!Array.isArray(raw[k])) bad('This backup file is incomplete.');

  const type = (v) => v === 'income' || v === 'expense';
  const categories = unique(raw.categories.map((c) => {
    if (!c || !id(c.id) || !type(c.type) || !text(c.name, 30)) bad('It contains a damaged category.');
    return { id: c.id, type: c.type, name: text(c.name, 30), icon: text(c.icon, 40), hidden: c.hidden === true };
  }), 'categories');
  const types = new Map(categories.map((c) => [c.id, c.type]));
  const money = (e, what) => {
    if (!e || !id(e.id) || !type(e.type) || types.get(e.cat) !== e.type ||
      !Number.isSafeInteger(e.amount) || e.amount <= 0 || e.amount > MAX_CENTS) bad(`It contains a damaged ${what}.`);
    return { id: e.id, type: e.type, amount: e.amount, cat: e.cat, note: text(e.note, 80) };
  };
  const entries = unique(raw.entries.map((e) => {
    const out = money(e, 'entry');
    if (!validDate(e.date)) bad('It contains an entry with a wrong date.');
    out.date = e.date;
    if (id(e.rule)) out.rule = e.rule;
    return out;
  }), 'entries');
  const rules = unique(raw.rules.map((r) => {
    const out = money(r, 'recurring entry');
    if (!Object.hasOwn(FREQS, r.freq) || !validDate(r.start) || !Number.isSafeInteger(r.next) || r.next < 0) bad('It contains a damaged recurring entry.');
    return { ...out, freq: r.freq, start: r.start, next: r.next };
  }), 'recurring entries');

  return {
    app: 'money', version: VERSION,
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : 'EUR',
    opening: Number.isSafeInteger(raw.opening) ? raw.opening : null,
    categories, entries, rules,
    lastBackup: validDate(raw.lastBackup) ? raw.lastBackup : null,
    changes: Number.isSafeInteger(raw.changes) && raw.changes > 0 ? raw.changes : 0,
  };
}
