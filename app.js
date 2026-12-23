import * as core from './core.js';
import { ICONS } from './icons.js';

const KEY = 'money-data';
const CATEGORY_ICONS = ['shopping-cart', 'utensils', 'coffee', 'house', 'car', 'bus', 'fuel', 'zap', 'smartphone', 'heart-pulse', 'dumbbell',
  'shopping-bag', 'shirt', 'ticket', 'repeat', 'book-open', 'graduation-cap', 'plane', 'baby', 'paw-print', 'wrench', 'gift', 'briefcase', 'banknote', 'piggy-bank', 'ellipsis'];

/* ---------- small helpers ---------- */

// Text always goes in as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function svgEl(tag, attrs, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  el.append(...children);
  return el;
}

const icon = (name) => svgEl('svg', { viewBox: '0 0 256 256', 'aria-hidden': 'true' },
  ...(ICONS[name] || ICONS.ellipsis).map(([d, tone]) => svgEl('path', tone ? { d, class: 'tone' } : { d })));

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const locale = navigator.language || 'en-GB';
const decimal = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal').value;
const fmt = (opts) => (s) => new Intl.DateTimeFormat('en-GB', opts).format(core.parseDate(s));
const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = fmt({ day: 'numeric', month: 'short' });
const fullDay = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const monthName = (m) => fmt(m.slice(0, 4) === today.slice(0, 4) ? { month: 'long' } : { month: 'long', year: 'numeric' })(`${m}-01`);

const currencyFormat = (opts) => new Intl.NumberFormat(locale, { style: 'currency', currency: state.currency, currencyDisplay: 'narrowSymbol', ...opts });
const money = (cents) => currencyFormat().format(cents / 100);
const withSign = (cents) => currencyFormat({ signDisplay: 'exceptZero' }).format(cents / 100);

// Sums can be hidden from people nearby. Single entries always stay visible.
let hidden = localStorage.getItem('money-hidden') === '1';
const MASK = '••••';
const sum = (cents) => hidden ? MASK : money(cents);
const signedSum = (cents) => hidden ? MASK : withSign(cents);

function toggleHidden() {
  hidden = !hidden;
  try { localStorage.setItem('money-hidden', hidden ? '1' : '0'); } catch { /* kept until the app closes */ }
  render();
}

// Large amounts show the cents quieter than the rest.
const bigMoney = (cents) => hidden ? [h('span', { 'aria-label': 'Hidden' }, MASK)] : currencyFormat().formatToParts(cents / 100)
  .map((p) => ['decimal', 'fraction', 'currency'].includes(p.type) ? h('span', { class: 'soft' }, p.value) : p.value);

// What the keypad has typed so far, written the way this phone writes money.
function typedMoney(text, minus) {
  const [w, c] = (text || '0').split('.');
  const parts = currencyFormat().formatToParts(1);
  const at = (type) => parts.findIndex((p) => p.type === type);
  const sign = parts[at('currency')].value;
  const n = new Intl.NumberFormat(locale).format(Number(w)) + (c === undefined ? '' : decimal + c);
  return (minus ? '−' : '') + (at('currency') < at('integer') ? sign + n : `${n} ${sign}`);
}

const keypad = (press) => h('div', { class: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'].map((k) =>
  h('button', { 'aria-label': k === 'back' ? 'Delete digit' : k === '.' ? 'Decimal point' : k, onclick: () => press(k) },
    k === 'back' ? icon('delete') : k === '.' ? decimal : k)));

// Lets a computer keyboard type into the keypad too.
const listenKeys = (el, press) => el.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT/.test(e.target.tagName)) return;
  const k = e.key === 'Backspace' ? 'back' : e.key === ',' ? '.' : e.key;
  if (/^(\d|\.|back)$/.test(k)) { e.preventDefault(); press(k); }
});

/* ---------- saved data ---------- */

let today = core.localToday();
let state = core.emptyState();
let month = today.slice(0, 7);
let tab = 'overview';
let chartType = 'expense';
let range = 3; // months shown on the balance line
let openCat = null;
let installPrompt = null;
let locked = false; // true when the saved data can't be read: nothing is overwritten

function load() {
  const saved = localStorage.getItem(KEY);
  if (saved === null) { state = core.emptyState(); return; }
  try { state = core.readState(JSON.parse(saved)); locked = false; } catch { locked = true; }
}

function save() {
  if (locked) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    toast('Not saved. Your phone storage is full or blocked.');
    return false;
  }
}

// Makes a change and saves it. If saving fails, the change is taken back.
function change(fn, message) {
  const before = JSON.stringify(state);
  fn();
  core.fillRecurring(state, today);
  state.changes += 1;
  if (!save()) { state = JSON.parse(before); render(); redrawSettings(); return; }
  render(); redrawSettings();
  if (message) {
    const after = localStorage.getItem(KEY);
    toast(message, 'Undo', () => {
      if (localStorage.getItem(KEY) !== after) return;
      state = JSON.parse(before); save(); render(); redrawSettings();
    });
  }
  navigator.storage?.persist?.().catch(() => {});
}

const category = (id) => state.categories.find((c) => c.id === id);

/* ---------- pop-ups ---------- */

function toast(message, action, run) {
  const el = document.getElementById('toast');
  clearTimeout(toast.timer);
  const hide = () => { el.replaceChildren(); if (el.matches(':popover-open')) el.hidePopover(); };
  hide();
  el.append(h('div', {}, h('span', {}, message), action && h('button', { onclick: () => { hide(); run(); } }, action)));
  el.className = document.querySelector('dialog.full[open]') ? 'high' : ''; // keeps the keypad clear
  // The popover layer keeps the message above an open sheet.
  if (el.showPopover) { el.popover = 'manual'; el.showPopover(); }
  toast.timer = setTimeout(hide, action ? 6000 : 4000);
}

function sheet(kind, label, build) {
  const el = h('dialog', { class: kind, 'aria-label': label });
  const close = () => el.close();
  const draw = () => {
    const top = el.querySelector('.scroll')?.scrollTop || 0;
    el.replaceChildren(h('div', {}, build(close, draw)));
    const area = el.querySelector('.scroll');
    if (area) area.scrollTop = top;
  };
  draw();
  el.addEventListener('close', () => el.remove());
  if (kind === 'pop') el.addEventListener('click', (e) => { if (e.target === el) close(); });
  document.body.append(el);
  el.showModal();
  return el;
}

const topBar = (title, close, right) => h('div', { class: 'top' },
  h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, icon('x')),
  typeof title === 'string' ? h('h2', {}, title) : title, right || h('span'));

function ask(title, text, action, run, danger) {
  sheet('pop', title, (close) => [
    h('h2', {}, title), h('p', {}, text),
    h('div', { class: 'actions' },
      h('button', { class: 'pill plain', onclick: close }, 'Cancel'),
      h('button', { class: `pill ${danger ? 'danger' : 'main'}`, onclick: () => { close(); run(); } }, action))]);
}

/* ---------- main screens ---------- */

function render() {
  const app = document.getElementById('app');
  if (locked) { app.replaceChildren(damaged()); return; }
  const entries = core.inMonth(state, month);
  app.replaceChildren(...(tab === 'overview' ? overview(entries) : insights(entries)), bottomBar());
}

const goTo = (m) => () => { month = m; openCat = null; render(); };

function header(title) {
  return h('div', { class: 'bar' }, title, h('div', { class: 'tools' },
    h('button', { class: 'icon', 'aria-label': hidden ? 'Show sums' : 'Hide sums', onclick: toggleHidden }, icon(hidden ? 'eye-off' : 'eye')),
    h('button', { class: 'icon', 'aria-label': 'Settings', onclick: settings }, icon('settings'))));
}

function monthPicker() {
  return h('div', { class: 'months' },
    h('h2', {}, h('button', { onclick: goTo(today.slice(0, 7)), 'aria-label': `${monthName(month)}. Go to this month` }, monthName(month))),
    h('button', { class: 'icon', 'aria-label': 'Previous month', onclick: goTo(core.shiftMonth(month, -1)) }, icon('chevron-left')),
    h('button', { class: 'icon', 'aria-label': 'Next month', onclick: goTo(core.shiftMonth(month, 1)) }, icon('chevron-right')));
}

/* ---------- balance ---------- */

function balancePanel() {
  const now = core.balanceOn(state, today);
  const label = h('span', {}), figure = h('span', { class: 'figure' });
  const show = (point) => {
    label.textContent = point ? fullDay(point.date) : 'Balance';
    const value = point ? point.value : now;
    figure.replaceChildren(...bigMoney(value));
    figure.classList.toggle('long', money(value).length > 11);
  };
  show();
  const first = core.firstDate(state);
  const line = first && first < today && state.entries.length > 1;
  return h('section', { class: 'balance' },
    header(h('button', { class: 'label', onclick: balanceBox }, label, icon('pencil'))),
    h('button', { class: 'now', 'aria-label': 'Set your balance', onclick: balanceBox }, figure),
    h('p', { class: 'muted' }, outlook(now)),
    line && balanceLine(first, show));
}

// With no fixed salary, how long the money lasts says more than a share of income.
function outlook(now) {
  if (hidden) return 'Sums are hidden. Tap the eye to show them.';
  if (now < 0) return 'You are below zero right now.';
  const usual = core.usualMonth(state, today);
  if (!usual || !usual.expense) return state.opening === null ? 'Counted from your entries so far.' : 'Updates with every entry you add.';
  const months = now / usual.expense;
  if (months > 24) return 'Covers more than 2 years of usual spending.';
  if (months < 1) return 'Covers less than a month of usual spending.';
  const n = Math.floor(months);
  return `Covers about ${n} ${n === 1 ? 'month' : 'months'} of usual spending.`;
}

function balanceLine(first, show) {
  const wanted = core.addMonths(today, -range);
  const points = core.balanceSeries(state, wanted > first ? wanted : first, today);
  const W = Math.min(innerWidth, 520), H = 132, padY = 14, end = W - 24;
  const values = points.map((p) => p.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (i) => i / (points.length - 1) * end;
  const y = (v) => hi === lo ? H / 2 : padY + (hi - v) / (hi - lo) * (H - 2 * padY);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const rule = svgEl('line', { class: 'cursor', y1: 0, y2: H, visibility: 'hidden' });
  const dot = svgEl('circle', { class: 'dot', r: 5 });
  const halo = svgEl('circle', { class: 'halo', r: 11 });
  const place = (i) => { for (const c of [dot, halo]) { c.setAttribute('cx', x(i)); c.setAttribute('cy', y(values[i])); } rule.setAttribute('x1', x(i)); rule.setAttribute('x2', x(i)); };
  place(points.length - 1);
  const svg = svgEl('svg', { class: 'line', viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Balance from ${fullDay(points[0].date)} to today. Lowest ${sum(lo)}, highest ${sum(hi)}.` },
    svgEl('defs', {}, svgEl('linearGradient', { id: 'fade', x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl('stop', { class: 'from', offset: 0 }), svgEl('stop', { class: 'to', offset: 1 }))),
    svgEl('path', { class: 'area', d: `${path}L${end} ${H}L0 ${H}Z` }),
    ...(lo < 0 && hi > 0 ? [svgEl('line', { class: 'zero', x1: 0, x2: W, y1: y(0), y2: y(0) })] : []),
    rule, svgEl('path', { class: 'stroke', d: path }), halo, dot);
  const read = (e) => {
    const box = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(points.length - 1, Math.round((e.clientX - box.left) / box.width * W / end * (points.length - 1))));
    place(i); rule.setAttribute('visibility', 'visible'); show(points[i]);
  };
  const rest = () => { place(points.length - 1); rule.setAttribute('visibility', 'hidden'); show(); };
  svg.addEventListener('pointerdown', read);
  svg.addEventListener('pointermove', read);
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) svg.addEventListener(t, rest);
  return h('div', {}, svg, h('div', { class: 'ranges', role: 'group', 'aria-label': 'Period' },
    [[1, '1M', '1 month'], [3, '3M', '3 months'], [6, '6M', '6 months'], [12, '1Y', '1 year']].map(([n, name, full]) =>
      h('button', { 'aria-label': full, 'aria-pressed': String(range === n), onclick: () => { range = n; render(); } }, name))));
}

function balanceBox() {
  const now = core.balanceOn(state, today);
  let text = now && !hidden ? core.fromCents(Math.abs(now)) : '', minus = now < 0 && !hidden, fresh = true;
  const amount = h('div', { role: 'status' });
  const paint = () => { amount.textContent = typedMoney(text, minus); amount.className = `amount ${text ? '' : 'zero'} ${amount.textContent.length > 11 ? 'long' : ''}`; };
  const press = (key) => {
    if (fresh && key !== 'back') text = '';
    fresh = false; text = core.typeKey(text, key); paint();
  };
  const el = sheet('full', 'Set your balance', (close, redraw) => {
    paint();
    const side = (m) => () => { minus = m; redraw(); };
    return [topBar('Set your balance', close), amount,
      h('p', { class: 'muted center' }, 'Type what you really have today, for example what your bank shows. Your entries stay as they are.'),
      h('div', { class: 'switch' }, h('button', { 'aria-pressed': String(!minus), onclick: side(false) }, 'I have'), h('button', { 'aria-pressed': String(minus), onclick: side(true) }, 'I owe')),
      keypad(press),
      h('button', { class: 'pill main', onclick: () => { if (!text) { toast('Type an amount first'); return; } const cents = core.toCents(text); close(); change(() => core.setBalance(state, minus ? -cents : cents, today), 'Balance updated'); } }, 'Save')];
  });
  listenKeys(el, press);
}

function balanceCard() {
  if (state.opening !== null) return null;
  return h('div', { class: 'card' }, h('b', {}, 'Start from your real balance'),
    h('p', {}, 'Type what you have now. From then on every entry moves it up or down, like a bank account.'),
    h('div', { class: 'actions' }, h('button', { class: 'pill main', onclick: balanceBox }, 'Set balance')));
}

function entryRow(e, withDate) {
  const c = category(e.cat);
  const sub = [withDate && shortDay(e.date), e.note, e.rule && 'Recurring'].filter(Boolean).join(' · ');
  return h('button', { class: 'row', onclick: () => editor(e) },
    !withDate && h('span', { class: 'badge' }, icon(c.icon)),
    h('span', { class: 'text' }, h('span', { class: 'title' }, c.name), sub && h('span', { class: 'muted' }, sub)),
    h('span', { class: `num ${e.type === 'income' ? 'plus' : ''}` }, (e.type === 'income' ? '+' : '') + money(e.amount)));
}

function overview(entries) {
  const name = (d) => d === today ? 'Today' : d === core.addDays(today, -1) ? 'Yesterday' : longDay(d);
  const { income, expense, left } = core.totals(entries);
  const cell = (label, value) => h('div', {}, h('span', {}, label), h('b', { class: 'num' }, value));
  return [balancePanel(), h('main', {}, installCard() || balanceCard() || backupCard(),
    monthPicker(),
    h('div', { class: 'three' }, cell('In', sum(income)), cell('Out', sum(expense)), cell('Result', signedSum(left))),
    entries.length ? core.byDay(entries).map(([d, list]) => h('section', {}, h('h3', { class: 'day' }, name(d)), h('div', { class: 'group-box' }, list.map((e) => entryRow(e)))))
      : h('div', { class: 'empty' }, h('h2', {}, state.entries.length ? 'Nothing in this month' : 'No entries yet'),
        h('p', {}, 'Tap the plus, type the amount, then tap a category.')))];
}

/* ---------- insights ---------- */

function insights(entries) {
  const usual = core.usualMonth(state, today);
  return [h('section', { class: 'plain' }, header(h('h1', {}, 'Insights'))),
    h('main', {}, resultBars(),
      usual && h('p', { class: 'muted' }, `Your usual month: ${sum(usual.income)} in, ${sum(usual.expense)} out. Average of ${usual.months === 1 ? 'the last full month' : `the last ${usual.months} full months`}.`),
      monthPicker(), spending(entries))];
}

// Six months side by side: above the line you gained, below it you used savings.
function resultBars() {
  const now = today.slice(0, 7);
  const end = month > now ? month : core.shiftMonth(month, 5) > now ? now : core.shiftMonth(month, 5);
  const list = Array.from({ length: 6 }, (_, i) => { const m = core.shiftMonth(end, i - 5); return { m, value: core.totals(core.inMonth(state, m)).left }; });
  const up = Math.max(0, ...list.map((t) => t.value)), down = Math.max(0, ...list.map((t) => -t.value));
  const scale = 104 / (up + down || 1);
  const chosen = list.find((t) => t.m === month);
  return h('section', { class: 'results' },
    h('p', { class: 'label' }, `Result in ${monthName(month)}`), h('p', { class: 'figure mid' }, bigMoney(chosen ? chosen.value : 0)),
    h('div', { class: 'cols' }, list.map(({ m, value }) => {
      const bar = h('i', { class: value < 0 ? 'neg' : '' });
      bar.style.height = `${value ? Math.max(3, Math.abs(value) * scale) : 0}px`;
      const top = h('span', { class: 'up' }, value > 0 && bar), bottom = h('span', { class: 'down' }, value < 0 && bar);
      top.style.height = `${up || !down ? Math.max(3, up * scale) : 0}px`;
      bottom.style.height = `${down * scale}px`;
      return h('button', { 'aria-pressed': String(m === month), 'aria-label': `${monthName(m)}: ${signedSum(value)}`, onclick: goTo(m) },
        top, bottom, h('span', { class: 'm' }, fmt({ month: 'short' })(`${m}-01`)));
    })));
}

function spending(entries) {
  const rows = core.byCategory(entries, chartType);
  const set = (t) => () => { chartType = t; openCat = null; render(); };
  const top = rows[0]?.amount;
  return [
    h('div', { class: 'switch', role: 'group', 'aria-label': 'Show' },
      h('button', { 'aria-pressed': String(chartType === 'expense'), onclick: set('expense') }, 'Expenses'),
      h('button', { 'aria-pressed': String(chartType === 'income'), onclick: set('income') }, 'Income')),
    rows.length ? h('div', { class: 'chart' }, rows.map((r) => {
      const c = category(r.cat), open = openCat === r.cat, bar = h('i');
      bar.style.width = `${r.amount / top * 100}%`;
      const share = Math.round(r.share * 100);
      return h('div', {},
        h('button', { class: 'spend', 'aria-expanded': String(open), onclick: () => { openCat = open ? null : r.cat; render(); } },
          h('span', { class: 'line' }, icon(c.icon), h('span', { class: 'title' }, c.name), h('b', { class: 'num' }, sum(r.amount)),
            h('span', { class: 'share num' }, share ? `${share}%` : '<1%')),
          h('span', { class: 'track' }, bar)),
        open && h('div', { class: 'detail' }, core.byDay(entries.filter((e) => e.cat === r.cat)).flatMap(([, l]) => l).map((e) => entryRow(e, true))));
    })) : h('div', { class: 'empty' }, h('h2', {}, chartType === 'expense' ? 'No expenses this month' : 'No income this month'),
      h('p', {}, 'Your categories appear here, largest first.'))];
}

function bottomBar() {
  const item = (id, label, i) => h('button', { class: 'tab', 'aria-current': tab === id ? 'page' : undefined,
    onclick: () => { tab = id; openCat = null; render(); scrollTo(0, 0); } }, icon(tab === id ? `${i}-on` : i), h('span', {}, label));
  return h('nav', { 'aria-label': 'Main' }, h('div', {},
    item('overview', 'Balance', 'nav-balance'),
    h('button', { class: 'add', 'aria-label': 'Add an entry', onclick: () => editor() }, icon('plus-bold')),
    item('insights', 'Insights', 'nav-insights')));
}

function damaged() {
  return h('main', { class: 'empty damaged' }, h('h2', {}, 'Your data could not be read'),
    h('p', {}, 'Nothing was deleted. Save a copy of it first, then restore your latest backup.'),
    h('div', { class: 'foot' },
      h('button', { class: 'pill', onclick: () => deliver('money-damaged-copy.json', localStorage.getItem(KEY) || '') }, 'Save a copy'),
      h('button', { class: 'pill main', onclick: restore }, 'Restore a backup')));
}

/* ---------- cards on the overview ---------- */

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function installCard() {
  if (installed() || sessionStorage.getItem('money-no-install')) return null;
  const phone = isApple || /Android/.test(navigator.userAgent);
  if (!phone && !installPrompt) return null;
  return h('div', { class: 'card' }, h('b', {}, 'Put Money on your home screen'),
    h('p', {}, isApple ? 'Tap Share, then “Add to Home Screen”, and open it from there before you add entries. The home screen app keeps its own data, separate from Safari.'
      : installPrompt ? 'It opens like any other app and works offline.' : 'Open your browser’s menu and tap “Add to Home screen”.'),
    h('div', { class: 'actions' },
      installPrompt && h('button', { class: 'pill main', onclick: async () => { const p = installPrompt; installPrompt = null; await p.prompt(); render(); } }, 'Install'),
      h('button', { class: 'pill plain', onclick: () => { sessionStorage.setItem('money-no-install', '1'); render(); } }, 'Not now')));
}

function backupCard() {
  const due = state.lastBackup ? state.lastBackup <= core.addDays(today, -30) && state.changes > 0 : state.changes >= 15;
  if (!due || sessionStorage.getItem('money-no-backup')) return null;
  return h('div', { class: 'card' }, h('b', {}, 'Time for a backup'),
    h('p', {}, state.lastBackup ? `Your last one is from ${fullDay(state.lastBackup)}.` : 'Your entries are only on this phone. Save a copy somewhere safe.'),
    h('div', { class: 'actions' }, h('button', { class: 'pill main', onclick: backup }, 'Back up now'),
      h('button', { class: 'pill plain', onclick: () => { sessionStorage.setItem('money-no-backup', '1'); render(); } }, 'Later')));
}

/* ---------- add or edit an entry, or edit a recurring rule ---------- */

function editor(entry, rule) {
  const old = entry || rule;
  const d = {
    type: old?.type || 'expense', text: old ? core.fromCents(old.amount) : '', cat: old?.cat || null, note: old?.note || '',
    date: entry?.date || (month === today.slice(0, 7) || month > today.slice(0, 7) ? today : core.addDays(`${core.shiftMonth(month, 1)}-01`, -1)),
    freq: rule?.freq || '',
  };
  let fresh = Boolean(old); // the first key replaces an existing amount
  const afterEl = h('p', { class: 'after muted' });
  let el, amountEl, done = false;

  const shown = () => typedMoney(d.text);
  const paint = () => {
    amountEl.textContent = shown();
    amountEl.className = `amount ${d.text ? '' : 'zero'} ${shown().length > 11 ? 'long' : ''}`;
    const cents = core.toCents(d.text);
    const after = core.balanceOn(state, today) + (d.type === 'income' ? cents : -cents);
    afterEl.replaceChildren(...(hidden || old || !cents || d.date > today ? [] : ['Balance after: ', h('span', { class: 'num' }, money(after))]));
  };
  const press = (key) => {
    if (fresh && key !== 'back') d.text = '';
    fresh = false;
    d.text = core.typeKey(d.text, key);
    paint();
  };
  const commit = (close) => {
    const amount = core.toCents(d.text);
    if (!amount) {
      amountEl.classList.remove('nudge'); void amountEl.offsetWidth; amountEl.classList.add('nudge');
      toast('Type an amount first'); return;
    }
    if (!d.cat) { toast('Choose a category'); return; }
    if (done) return; // a double tap must not save twice
    done = true;
    const data = { type: d.type, amount, cat: d.cat, note: d.note.trim() };
    close();
    if (rule) {
      change(() => {
        const r = state.rules.find((x) => x.id === rule.id);
        if (r.freq !== d.freq) { r.start = core.occurrence(r); r.next = 0; r.freq = d.freq; }
        Object.assign(r, data);
      }, 'Recurring entry updated');
    } else if (entry) {
      change(() => Object.assign(state.entries.find((x) => x.id === entry.id), data, { date: d.date }), 'Entry updated');
    } else if (d.freq) {
      change(() => state.rules.push({ id: newId(), ...data, freq: d.freq, start: d.date, next: 0 }),
        d.date > today ? `Starts on ${fullDay(d.date)}` : `Added, and repeats ${core.FREQS[d.freq].toLowerCase()}`);
    } else {
      change(() => state.entries.push({ id: newId(), ...data, date: d.date }), `${category(d.cat).name} ${money(amount)} added`);
    }
    if (!rule && d.date <= today) { month = d.date.slice(0, 7); render(); }
  };

  el = sheet('full', old ? 'Edit entry' : 'Add an entry', (close, draw) => {
    amountEl = h('div', { 'aria-live': 'polite', role: 'status' });
    paint();
    const setType = (t) => () => { if (d.type !== t) { d.type = t; d.cat = null; draw(); } };
    const freqLabel = d.freq ? core.FREQS[d.freq] : 'Repeat';
    const remove = () => {
      close();
      if (rule) change(() => { state.rules = state.rules.filter((r) => r.id !== rule.id); }, 'Recurring entry stopped');
      else change(() => { state.entries = state.entries.filter((e) => e.id !== entry.id); }, 'Entry deleted');
    };
    return [
      h('div', { class: 'top' },
        h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, icon('x')),
        h('div', { class: 'switch', role: 'group', 'aria-label': 'Type' },
          h('button', { 'aria-pressed': String(d.type === 'expense'), onclick: setType('expense') }, 'Expense'),
          h('button', { 'aria-pressed': String(d.type === 'income'), onclick: setType('income') }, 'Income')),
        old ? h('button', { class: 'icon red', 'aria-label': rule ? 'Stop repeating' : 'Delete entry', onclick: remove }, icon('trash-2')) : h('span')),
      amountEl, afterEl,
      h('div', { class: 'extras' },
        !rule && h('label', { class: `chip ${d.date !== today ? 'on' : ''}` }, icon('calendar'),
          h('span', {}, d.date === today ? 'Today' : shortDay(d.date)),
          h('input', { type: 'date', 'aria-label': 'Date', value: d.date, min: '1970-01-01', max: '2200-12-31',
            onclick: (e) => { try { e.target.showPicker(); } catch { /* the phone opens its own picker */ } },
            onchange: (e) => { if (core.validDate(e.target.value)) d.date = e.target.value; draw(); } })),
        h('button', { class: `chip ${d.note ? 'on' : ''}`, onclick: () => noteBox(d, draw) }, icon('pencil'), h('span', {}, d.note || 'Note')),
        !entry && h('label', { class: `chip ${d.freq ? 'on' : ''}` }, icon('repeat'), h('span', {}, freqLabel),
          h('select', { 'aria-label': 'Repeat', onchange: (e) => { d.freq = e.target.value; draw(); } },
            !rule && h('option', { value: '' }, 'Does not repeat'),
            Object.entries(core.FREQS).map(([v, l]) => h('option', { value: v, selected: d.freq === v }, l))))),
      h('div', { class: 'cats' }, state.categories.filter((c) => c.type === d.type && (!c.hidden || c.id === d.cat)).map((c) =>
        h('button', { 'aria-pressed': old ? String(d.cat === c.id) : undefined,
          onclick: () => { d.cat = c.id; old ? draw() : commit(close); } }, icon(c.icon), h('span', {}, c.name)))),
      keypad(press),
      old && h('button', { class: 'pill main', onclick: () => commit(close) }, 'Save'),
    ];
  });
  listenKeys(el, press);
}

function noteBox(d, draw) {
  sheet('pop', 'Note', (close) => {
    const input = h('input', { type: 'text', maxlength: 80, value: d.note, autofocus: true, enterkeyhint: 'done', autocomplete: 'off',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) ok(); } });
    const ok = () => { d.note = input.value.trim(); close(); draw(); };
    return [h('label', { class: 'field' }, 'Note', input),
      h('div', { class: 'actions' }, h('button', { class: 'pill plain', onclick: close }, 'Cancel'), h('button', { class: 'pill main', onclick: ok }, 'Done'))];
  });
}

/* ---------- settings ---------- */

let redrawSettings = () => {};

function settings() {
  const el = sheet('full', 'Settings', (close, draw) => {
    redrawSettings = draw;
    const row = (i, title, sub, run, cls) => h('button', { class: `row ${cls || ''}`, onclick: run }, h('span', { class: 'badge' }, icon(i)),
      h('span', { class: 'text' }, h('span', { class: 'title' }, title), sub && h('span', { class: 'muted' }, sub)));
    const cats = (type, label) => h('section', { class: 'group' }, h('h3', {}, label), h('div', { class: 'group-box' },
      state.categories.filter((c) => c.type === type && !c.hidden).map((c) => row(c.icon, c.name, '', () => categoryBox(c))),
      row('plus', 'Add a category', '', () => categoryBox(null, type))));
    return [topBar('Settings', close), h('div', { class: 'scroll' },
      h('section', { class: 'group' }, h('h3', {}, 'Appearance'),
        h('div', { class: 'switch triple', role: 'group', 'aria-label': 'Appearance' }, [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Automatic']].map(([v, name]) =>
          h('button', { 'aria-pressed': String(moneyTheme.choice === v), onclick: () => { moneyTheme.choice = v; draw(); } }, name)))),
      h('section', { class: 'group' }, h('h3', {}, 'Your data'), h('div', { class: 'group-box' },
        row('wallet', 'Set your balance', 'If it no longer matches your bank', balanceBox),
        row('download', 'Back up', state.lastBackup ? `Last backup ${fullDay(state.lastBackup)}` : 'No backup yet', backup),
        row('upload', 'Restore a backup', 'Replaces what is in the app now', restore)),
        h('p', { class: 'muted' }, 'Everything stays on this phone. Backup files are not encrypted, so keep them somewhere private.')),
      h('section', { class: 'group' }, h('h3', {}, 'Recurring'),
        state.rules.length ? h('div', { class: 'group-box' }, state.rules.map((r) => h('button', { class: 'row', onclick: () => editor(null, r) }, h('span', { class: 'badge' }, icon(category(r.cat).icon)),
          h('span', { class: 'text' }, h('span', { class: 'title' }, r.note || category(r.cat).name),
            h('span', { class: 'muted' }, `${core.FREQS[r.freq]} · ${fullDay(core.occurrence(r))}`)),
          h('span', { class: `num ${r.type === 'income' ? 'plus' : ''}` }, (r.type === 'income' ? '+' : '') + money(r.amount)))))
          : h('p', { class: 'muted' }, 'None yet. When you add an entry, tap Repeat first.')),
      cats('expense', 'Expense categories'), cats('income', 'Income categories'),
      h('section', { class: 'group' }, h('h3', {}, 'General'), h('div', { class: 'group-box' },
        h('label', { class: 'row pick' }, h('span', { class: 'badge' }, icon('banknote')), h('span', { class: 'text' }, h('span', { class: 'title' }, 'Currency')), h('span', {}, state.currency),
          h('select', { 'aria-label': 'Currency', onchange: (e) => change(() => { state.currency = e.target.value; }) },
            core.CURRENCIES.map((c) => h('option', { value: c, selected: c === state.currency }, c)))),
        row('trash-2', 'Delete everything', '', () => ask('Delete everything?', 'All entries, recurring entries and your own categories will be removed from this phone. Only a backup file can bring them back.',
          'Delete everything', () => { state = core.emptyState(); save(); render(); redrawSettings(); toast('Everything was deleted'); }, true), 'red'))))];
  });
  el.addEventListener('close', () => { redrawSettings = () => {}; });
}

function categoryBox(c, type = c?.type) {
  const d = { name: c?.name || '', icon: c?.icon || 'ellipsis' };
  sheet('full', c ? 'Edit category' : 'New category', (close, draw) => {
    const input = h('input', { type: 'text', maxlength: 30, value: d.name, autocomplete: 'off', oninput: (e) => { d.name = e.target.value; } });
    const same = (x) => x.type === type && x.id !== c?.id && x.name.toLowerCase() === d.name.trim().toLowerCase();
    const ok = () => {
      const name = d.name.trim();
      if (!name) { toast('Give it a name'); input.focus(); return; }
      if (state.categories.some((x) => same(x) && !x.hidden)) { toast('You already have that category'); return; }
      close();
      change(() => {
        const hidden = !c && state.categories.find(same); // adding a removed one again brings it back
        if (c || hidden) Object.assign(category((c || hidden).id), { name, icon: d.icon, hidden: false });
        else state.categories.push({ id: newId(), type, name, icon: d.icon, hidden: false });
      }, c ? 'Category updated' : 'Category added');
    };
    const remove = () => {
      if (state.categories.filter((x) => x.type === type && !x.hidden).length < 2) { toast('Keep at least one category'); return; }
      close();
      change(() => {
        const used = state.entries.some((e) => e.cat === c.id) || state.rules.some((r) => r.cat === c.id);
        if (used) category(c.id).hidden = true;
        else state.categories = state.categories.filter((x) => x.id !== c.id);
      }, 'Category removed. Its entries stay.');
    };
    return [topBar(c ? 'Edit category' : 'New category', close), h('div', { class: 'scroll' },
      h('label', { class: 'field' }, 'Name', input),
      h('p', { class: 'field' }, 'Icon'),
      h('div', { class: 'icons' }, CATEGORY_ICONS.map((i) => h('button', { 'aria-label': i.replaceAll('-', ' '), 'aria-pressed': String(d.icon === i), onclick: () => { d.icon = i; draw(); } }, icon(i)))),
      h('div', { class: 'foot' }, h('button', { class: 'pill main', onclick: ok }, 'Save'),
        c && h('button', { class: 'pill plain red', onclick: remove }, 'Remove')))];
  });
}

/* ---------- backup files ---------- */

// Offers the share sheet where the phone allows it, otherwise downloads. Resolves to false if cancelled.
async function deliver(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

async function backup() {
  const changes = state.changes;
  if (!await deliver(`money-backup-${today}.json`, JSON.stringify({ ...state, lastBackup: today, changes: 0 }, null, 1))) return;
  state.lastBackup = today;
  state.changes -= changes;
  if (save()) toast('Backup file created');
  render(); redrawSettings();
}

function restore() {
  const input = h('input', { type: 'file', accept: '.json,application/json,text/plain', onchange: async () => {
    const file = input.files[0];
    if (!file) return;
    let next;
    try { next = core.readState(JSON.parse(await file.text())); } catch (e) {
      ask('This file can’t be restored', e instanceof SyntaxError ? 'It is not a Money backup file.' : e.message, 'Choose another', restore); return;
    }
    const n = next.entries.length;
    ask('Restore this backup?', `It has ${n} ${n === 1 ? 'entry' : 'entries'}. It replaces ${locked ? 'the data that could not be read' : `the ${state.entries.length} in the app now`}.`, 'Restore', () => {
      const before = locked ? null : JSON.stringify(state);
      const wasLocked = locked;
      locked = false;
      state = next;
      core.fillRecurring(state, today);
      if (!save()) { locked = wasLocked; if (before) state = JSON.parse(before); render(); return; }
      month = today.slice(0, 7);
      render(); redrawSettings();
      toast('Backup restored', before && 'Undo', () => { state = JSON.parse(before); save(); render(); redrawSettings(); });
    });
  } });
  input.click();
}

/* ---------- start ---------- */

// Phones keep apps open for days, so check the date again whenever the app comes back.
function refresh() {
  const wasNow = month === today.slice(0, 7);
  today = core.localToday();
  if (wasNow) month = today.slice(0, 7);
  load();
  if (!locked) {
    const added = core.fillRecurring(state, today);
    if (added) { state.changes += added; save(); }
  }
  render();
}

addEventListener('resize', () => { if (innerWidth !== render.width) { render.width = innerWidth; render(); } });
// Lists pass softly blurred behind the clock and Dynamic Island, only while something is scrolled there.
addEventListener('scroll', (e) => {
  const area = e.target === document ? document.documentElement : e.target;
  const owner = e.target === document ? area : area.closest('dialog');
  if (owner && (e.target === document || area.classList.contains('scroll'))) owner.classList.toggle('scrolled', area.scrollTop > 4);
}, { capture: true, passive: true });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; render(); });
addEventListener('appinstalled', () => { installPrompt = null; render(); });
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
