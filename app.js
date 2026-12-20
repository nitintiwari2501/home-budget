'use strict';
/* Home Budget: budget, spend tracker and savings plan.
   All data stays in this browser (localStorage). Use Backup to move it between devices. */

const KEY = 'home-budget-v1';
const uid = () => Math.random().toString(36).slice(2, 10);
const fmt = n => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const pct = n => (isFinite(n) ? Math.round(n * 100) : 0) + '%';
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const monthKey = iso => iso.slice(0, 7);
const monthLabel = mk => new Date(mk + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const shiftMonth = (mk, n) => { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Spread over year'];
const PAY = ['UPI', 'Credit card', 'Debit card', 'Auto-debit', 'Net banking', 'Cash'];
const TYPES = ['Fixed', 'Variable', 'Set aside'];
const FUND_ID = 'yearly-fund';

function defaults() {
  const b = (group, name, amount, type, extra = {}) => ({ id: uid(), group, name, amount, type, ...extra });
  return {
    version: 1,
    budget: [
      b("Kids' school", 'School fees', 19000, 'Fixed'),
      b("Kids' school", 'School bus', 3700, 'Fixed'),
      b("Kids' school", 'Stationery and school extras', 2500, 'Variable'),
      b('Car', 'Car EMI', 16000, 'Fixed', { endMonth: '2027-09' }),
      b('Car', 'Diesel', 6000, 'Variable'),
      b('Food', 'Grocery', 9000, 'Variable'),
      b('Food', 'Milk and dairy', 5000, 'Variable'),
      b('Food', 'Vegetables and fruits', 6000, 'Variable'),
      b('Utilities', 'Electricity Noida', 5000, 'Variable'),
      b('Utilities', 'Electricity Jhansi', 4000, 'Variable'),
      b('Utilities', 'Phone and WiFi', 2000, 'Fixed'),
      b('Utilities', 'IGL gas', 1500, 'Variable'),
      b('Home and lifestyle', 'House help and car cleaning', 3000, 'Fixed'),
      b('Home and lifestyle', 'AI and other subscriptions', 2500, 'Fixed'),
      b('Home and lifestyle', 'Outings and restaurants', 5000, 'Variable'),
      b('Everyday extras', 'Medicines and doctor', 1500, 'Variable'),
      b('Everyday extras', 'Household items and repairs', 2000, 'Variable'),
      b('Everyday extras', 'Clothes and personal care', 2500, 'Variable'),
      b('Everyday extras', 'Gifts and social', 1000, 'Variable'),
      b('Everyday extras', 'Unplanned buffer', 1000, 'Variable'),
      { id: FUND_ID, group: 'Yearly bills', name: 'Yearly bills fund (monthly transfer)', amount: 0, type: 'Set aside', auto: true },
    ],
    yearly: [
      { id: uid(), name: 'Car insurance', amount: 24000, month: '' },
      { id: uid(), name: 'Car service', amount: 10000, month: '' },
      { id: uid(), name: 'Term plan premium', amount: 22000, month: '' },
      { id: uid(), name: 'Travel', amount: 30000, month: '' },
      { id: uid(), name: 'Festivals', amount: 15000, month: '' },
      { id: uid(), name: 'Health insurance (family floater)', amount: 30000, month: '' },
    ],
    txns: [],
    savings: { income: '', sips: '', efund: '', targetRate: 40, emi: 16000, ret: 12, years: 10 },
  };
}

let state = load();
let view = 'month';
let curMonth = monthKey(todayISO());
let spendFilter = '';

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.budget) return s; } catch (e) { /* fall through */ }
  return defaults();
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

// ---------- calculations ----------
const yearlyTotal = () => state.yearly.reduce((s, y) => s + (+y.amount || 0), 0);
const fundMonthly = () => Math.ceil(yearlyTotal() / 12 / 100) * 100;
function budgetFor(item, mk) {
  if (item.auto) return fundMonthly();
  if (item.endMonth && mk > item.endMonth) return 0;
  return +item.amount || 0;
}
const monthBudget = mk => state.budget.reduce((s, i) => s + budgetFor(i, mk), 0);
const txnsIn = mk => state.txns.filter(t => monthKey(t.date) === mk);
function spentBy(mk) {
  const m = {};
  for (const t of txnsIn(mk)) m[t.itemId] = (m[t.itemId] || 0) + (+t.amount || 0);
  return m;
}
const itemName = id => (state.budget.find(i => i.id === id) || { name: '(deleted item)' }).name;

// ---------- tiny DOM helper (text is always set as text, never as HTML) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
}
const field = (label, input) => h('div', {}, h('label', {}, label), input);
const select = (opts, value, attrs = {}) => h('select', attrs, opts.map(o => {
  const [v, l] = Array.isArray(o) ? o : [o, o];
  const op = h('option', { value: v }, l); if (v === value) op.selected = true; return op;
}));

// ---------- views ----------
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  const app = document.getElementById('app');
  app.replaceChildren(({ month: viewMonth, spends: viewSpends, budget: viewBudget, yearly: viewYearly, savings: viewSavings, backup: viewBackup })[view]());
  // Label each cell with its column name, so tables can stack into cards on a phone.
  app.querySelectorAll('table').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent);
    t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, k) => heads[k] && td.setAttribute('data-label', heads[k])));
  });
}

function monthBar() {
  return h('div', { class: 'monthbar' },
    h('button', { class: 'btn ghost small', onclick: () => { curMonth = shiftMonth(curMonth, -1); render(); } }, '‹ Prev'),
    h('strong', {}, monthLabel(curMonth)),
    h('button', { class: 'btn ghost small', onclick: () => { curMonth = shiftMonth(curMonth, 1); render(); } }, 'Next ›'));
}

function addSpendForm() {
  const items = state.budget.map(i => [i.id, i.name]);
  const date = h('input', { type: 'date', value: curMonth === monthKey(todayISO()) ? todayISO() : curMonth + '-01', required: true });
  const item = select([['', 'Choose item…'], ...items], '', { required: true });
  const amount = h('input', { type: 'number', min: '1', step: '1', inputmode: 'decimal', placeholder: '0', required: true });
  const via = select(PAY, state.lastVia || 'UPI');
  const note = h('input', { type: 'text', placeholder: 'Optional' });
  const form = h('form', { class: 'card', onsubmit: e => {
    e.preventDefault();
    if (!item.value || !(+amount.value > 0)) { toast('Pick an item and enter an amount'); return; }
    state.txns.push({ id: uid(), date: date.value, itemId: item.value, amount: +amount.value, via: via.value, note: note.value.trim() });
    state.lastVia = via.value;
    save(); toast('Saved ' + fmt(amount.value) + ' to ' + itemName(item.value));
    curMonth = monthKey(date.value); render();
  } },
    h('h2', {}, 'Add a spend'),
    h('div', { class: 'row' }, field('Date', date), field('Item', item), field('Amount ₹', amount), field('Paid via', via), field('Note', note),
      h('div', { style: 'flex:0 0 auto' }, h('button', { class: 'btn', type: 'submit' }, 'Add'))));
  return form;
}

function viewMonth() {
  const budget = monthBudget(curMonth);
  const spent = spentBy(curMonth);
  const totalSpent = Object.values(spent).reduce((a, b) => a + b, 0);
  const left = budget - totalSpent;
  const wrap = h('div', {}, monthBar(),
    h('div', { class: 'kpis' },
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Budget'), h('div', { class: 'v' }, fmt(budget))),
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Spent'), h('div', { class: 'v' }, fmt(totalSpent))),
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Left'), h('div', { class: 'v' + (left < 0 ? ' neg' : '') }, fmt(left))),
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Used'), h('div', { class: 'v' }, pct(budget ? totalSpent / budget : 0)))),
    addSpendForm());

  const card = h('div', { class: 'card' }, h('h2', {}, 'Budget vs spent'),
    h('p', { class: 'muted small' }, 'Tap a line to see its spends.'));
  let group = null;
  const lines = h('div', { class: 'lines' });
  for (const i of state.budget) {
    const b = budgetFor(i, curMonth), s = spent[i.id] || 0;
    if (!b && !s) continue;
    if (i.group !== group) { group = i.group; lines.append(h('div', { class: 'group-title' }, group)); }
    const ratio = b ? s / b : (s ? 2 : 0);
    const cls = ratio > 1 ? 'over' : ratio >= 0.9 ? 'warn' : '';
    lines.append(h('div', { class: 'line', onclick: () => { spendFilter = i.id; view = 'spends'; render(); } },
      h('div', { class: 'name' }, i.name, cls === 'over' ? h('span', { class: 'pill over' }, 'Over') : cls === 'warn' ? h('span', { class: 'pill warn' }, 'Near limit') : null),
      h('div', { class: 'amt' }, fmt(s), h('span', { class: 'muted' }, ' / ' + fmt(b))),
      h('div', { class: 'bar' }, h('div', { class: cls, style: `width:${Math.min(100, ratio * 100)}%` }))));
  }
  card.append(lines);
  wrap.append(card, historyCard());
  return wrap;
}

function historyCard() {
  const months = Array.from({ length: 6 }, (_, k) => shiftMonth(curMonth, k - 5));
  const data = months.map(mk => ({ mk, b: monthBudget(mk), s: txnsIn(mk).reduce((a, t) => a + (+t.amount || 0), 0) }));
  const max = Math.max(1, ...data.map(d => Math.max(d.b, d.s)));
  return h('div', { class: 'card' }, h('h2', {}, 'Last 6 months'),
    h('div', { class: 'chart' }, data.map(d => h('div', { class: 'col', title: `${monthLabel(d.mk)}: spent ${fmt(d.s)} of ${fmt(d.b)}` },
      h('div', { class: 'bars' },
        h('div', { class: 'b', style: `height:${d.b / max * 100}%` }),
        h('div', { class: 'b spent' + (d.s > d.b ? ' over' : ''), style: `height:${d.s / max * 100}%` })),
      h('div', { class: 'small muted' }, new Date(d.mk + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' }))))),
    h('div', { class: 'legend' }, h('span', {}, 'Budget'), h('span', { class: 's' }, 'Spent')));
}

function viewSpends() {
  let list = txnsIn(curMonth);
  if (spendFilter) list = list.filter(t => t.itemId === spendFilter);
  list.sort((a, b) => b.date.localeCompare(a.date));
  const total = list.reduce((a, t) => a + (+t.amount || 0), 0);
  const filter = select([['', 'All items'], ...state.budget.map(i => [i.id, i.name])], spendFilter,
    { onchange: e => { spendFilter = e.target.value; render(); } });
  const body = list.length ? h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Item'), h('th', { class: 'num' }, 'Amount'), h('th', {}, 'Paid via'), h('th', {}, 'Note'), h('th', {}))),
    h('tbody', {}, list.map(t => h('tr', {},
      h('td', {}, new Date(t.date + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })),
      h('td', {}, itemName(t.itemId)), h('td', { class: 'num' }, fmt(t.amount)), h('td', {}, t.via), h('td', { class: 'muted' }, t.note || ''),
      h('td', {}, h('button', { class: 'icon-btn', title: 'Delete', onclick: () => {
        if (!confirm('Delete this spend of ' + fmt(t.amount) + '?')) return;
        state.txns = state.txns.filter(x => x.id !== t.id); save(); render();
      } }, '✕')))))))
    : h('div', { class: 'empty' }, 'No spends logged for this month yet.');
  return h('div', {}, monthBar(),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, field('Show', filter), h('div', { style: 'text-align:right' }, h('div', { class: 'muted small' }, 'Total'), h('div', { style: 'font-size:20px;font-weight:700' }, fmt(total)))),
      h('div', { style: 'margin-top:12px' }, body)));
}

function viewBudget() {
  const now = monthKey(todayISO());
  const emi = state.budget.find(i => i.endMonth);
  const afterEmi = emi ? monthBudget(shiftMonth(emi.endMonth, 1)) : null;
  const rows = state.budget.map((i, idx) => h('tr', {},
    h('td', {}, h('input', { value: i.group, oninput: e => { i.group = e.target.value; save(); } })),
    h('td', {}, h('input', { value: i.name, oninput: e => { i.name = e.target.value; save(); } })),
    h('td', { class: 'num' }, i.auto ? h('span', { title: 'Worked out from the Yearly bills tab' }, fmt(fundMonthly()))
      : h('input', { type: 'number', min: '0', step: '100', value: i.amount, style: 'text-align:right;max-width:120px',
        onchange: e => { i.amount = +e.target.value || 0; save(); render(); } })),
    h('td', {}, i.auto ? 'Set aside' : select(TYPES, i.type, { onchange: e => { i.type = e.target.value; save(); } })),
    h('td', {}, i.auto ? h('span', { class: 'muted small' }, 'auto') : h('input', { type: 'month', value: i.endMonth || '', title: 'Last month this line applies (for EMIs)',
      onchange: e => { i.endMonth = e.target.value || undefined; save(); render(); } })),
    h('td', {},
      h('button', { class: 'icon-btn', title: 'Move up', onclick: () => { if (idx > 0) { [state.budget[idx - 1], state.budget[idx]] = [state.budget[idx], state.budget[idx - 1]]; save(); render(); } } }, '↑'),
      i.auto ? null : h('button', { class: 'icon-btn', title: 'Delete', onclick: () => {
        const used = state.txns.some(t => t.itemId === i.id);
        if (!confirm(used ? `"${i.name}" has spends logged. Delete the line anyway? The spends stay but show as a deleted item.` : `Delete "${i.name}"?`)) return;
        state.budget = state.budget.filter(x => x !== i); save(); render();
      } }, '✕'))));
  const totals = {};
  for (const t of TYPES) totals[t] = state.budget.filter(i => (i.auto ? 'Set aside' : i.type) === t).reduce((s, i) => s + budgetFor(i, now), 0);
  return h('div', {},
    h('div', { class: 'kpis' },
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Monthly budget now'), h('div', { class: 'v' }, fmt(monthBudget(now)))),
      afterEmi != null ? h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'After ' + emi.name + ' ends'), h('div', { class: 'v' }, fmt(afterEmi))) : null,
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Per year now'), h('div', { class: 'v' }, fmt(monthBudget(now) * 12)))),
    h('p', { class: 'muted small' }, `Fixed ${fmt(totals.Fixed)} · Variable ${fmt(totals.Variable)} · Set aside ${fmt(totals['Set aside'])}. "Ends" is the last month a line applies, so an EMI drops out of the budget by itself.`),
    h('div', { class: 'card table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Group'), h('th', {}, 'Item'), h('th', { class: 'num' }, '₹ / month'), h('th', {}, 'Type'), h('th', {}, 'Ends'), h('th', {}))),
      h('tbody', {}, rows)),
      h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn ghost small', onclick: () => {
        const at = state.budget.findIndex(i => i.auto);
        state.budget.splice(at < 0 ? state.budget.length : at, 0, { id: uid(), group: 'Everyday extras', name: 'New item', amount: 0, type: 'Variable' });
        save(); render();
      } }, '+ Add a line'))));
}

function viewYearly() {
  const rows = state.yearly.map(y => h('tr', {},
    h('td', {}, h('input', { value: y.name, oninput: e => { y.name = e.target.value; save(); } })),
    h('td', { class: 'num' }, h('input', { type: 'number', min: '0', step: '500', value: y.amount, style: 'text-align:right;max-width:130px', onchange: e => { y.amount = +e.target.value || 0; save(); render(); } })),
    h('td', {}, select([['', '—'], ...MONTHS], y.month, { onchange: e => { y.month = e.target.value; save(); } })),
    h('td', {}, h('button', { class: 'icon-btn', title: 'Delete', onclick: () => { if (confirm(`Delete "${y.name}"?`)) { state.yearly = state.yearly.filter(x => x !== y); save(); render(); } } }, '✕'))));
  return h('div', {},
    h('div', { class: 'kpis' },
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Yearly bills'), h('div', { class: 'v' }, fmt(yearlyTotal()))),
      h('div', { class: 'kpi' }, h('div', { class: 'muted small' }, 'Set aside every month'), h('div', { class: 'v' }, fmt(fundMonthly())))),
    h('p', { class: 'muted small' }, 'Move the monthly amount to a separate account or RD on salary day, and pay these bills from there. Log only the monthly transfer as a spend, not the bills themselves.'),
    h('div', { class: 'card table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Bill'), h('th', { class: 'num' }, '₹ / year'), h('th', {}, 'Due month'), h('th', {}))),
      h('tbody', {}, rows)),
      h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn ghost small', onclick: () => { state.yearly.push({ id: uid(), name: 'New bill', amount: 0, month: '' }); save(); render(); } }, '+ Add a bill'))));
}

function viewSavings() {
  const s = state.savings;
  const now = monthKey(todayISO());
  const spend = monthBudget(now);
  const inp = (key, attrs = {}) => h('input', { type: 'number', min: '0', value: s[key], ...attrs, onchange: e => { s[key] = e.target.value === '' ? '' : +e.target.value; save(); render(); } });
  const income = +s.income || 0;
  const surplus = income - spend;
  const efTarget = Math.round(spend * 6 / 10000) * 10000;
  const efGap = Math.max(0, efTarget - (+s.efund || 0));
  const r = (+s.ret || 0) / 100 / 12, n = (+s.years || 0) * 12;
  const fv = r ? (+s.emi || 0) * ((Math.pow(1 + r, n) - 1) / r) : (+s.emi || 0) * n;
  const out = (label, value, neg) => [h('div', {}, label), h('div', { style: neg ? 'color:var(--over)' : '' }, value)];
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'Your numbers'),
      h('div', { class: 'row' },
        field('Monthly take-home income ₹', inp('income', { placeholder: 'After tax and PF' })),
        field('Current monthly SIPs and investments ₹', inp('sips')),
        field('Emergency fund you have now ₹', inp('efund')),
        field('Target savings rate %', inp('targetRate', { max: '90' })))),
    h('div', { class: 'card' }, h('h2', {}, 'What it works out to'),
      income ? h('div', { class: 'out' },
        out('Monthly budget (this month)', fmt(spend)),
        out('Surplus after the budget', fmt(surplus), surplus < 0),
        out('Savings rate you can reach', pct(surplus / income), surplus < 0),
        out('Target monthly saving (' + (+s.targetRate || 0) + '%)', fmt(income * (+s.targetRate || 0) / 100)),
        out('Surplus not yet invested', fmt(surplus - (+s.sips || 0)), surplus - (+s.sips || 0) < 0),
        out('Emergency fund target (6 months)', fmt(efTarget)),
        out('Emergency fund still to build', fmt(efGap)))
        : h('p', { class: 'muted' }, 'Enter your take-home income above to see your savings rate and surplus. Emergency fund target: ' + fmt(efTarget) + '.')),
    h('div', { class: 'card' }, h('h2', {}, 'Car EMI to SIP'),
      h('div', { class: 'row' },
        field('Monthly SIP ₹', inp('emi')), field('Expected return % a year', inp('ret', { step: '0.5' })), field('Years', inp('years'))),
      h('p', {}, 'Value at the end: ', h('strong', {}, fmt(fv)), h('span', { class: 'muted' }, ` (from ${fmt((+s.emi || 0) * n)} invested). Returns are an estimate, not a promise.`))),
    h('div', { class: 'card' }, h('h2', {}, 'The saving strategy, in order'),
      h('ol', { class: 'steps' },
        h('li', {}, h('strong', {}, 'Pay yourself first. '), 'On salary day, SIPs and the yearly bills transfer leave the account before any spending. Date SIPs 1 to 3 days after salary.'),
        h('li', {}, h('strong', {}, 'Run three accounts. '), `Spending: only the monthly budget. Yearly bills account or RD: ${fmt(fundMonthly())} a month. Investing: SIPs and the emergency fund.`),
        h('li', {}, h('strong', {}, 'Emergency fund first. '), `Build 6 months (${fmt(efTarget)}) in a liquid fund or sweep-in FD. Until it is full, split the uninvested surplus half to it, half to SIPs.`),
        h('li', {}, h('strong', {}, 'Health cover. '), 'If your employer\'s policy is all you have, buy a ₹10 to ₹15 lakh family floater plus a super top-up. It stays with you if you change jobs.'),
        h('li', {}, h('strong', {}, 'Step up SIPs by 10% every April, '), 'after increments, so savings grow with income rather than lifestyle.'),
        h('li', {}, h('strong', {}, 'October 2027: '), 'turn the ₹16,000 car EMI into a SIP on the same date. Do not let it get absorbed into spending.'),
        h('li', {}, h('strong', {}, 'Sweep leftovers. '), 'On the 1st, move whatever is left in the spending account to the investing account.'),
        h('li', {}, h('strong', {}, 'Windfalls '), '(bonus, tax refund, gifts): invest at least 70%, enjoy the rest guilt-free.'),
        h('li', {}, h('strong', {}, 'Review every January: '), 'income, SIPs, insurance and the budget lines, with fee hikes and about 6 to 8% inflation.'))));
}

function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
function viewBackup() {
  const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.budget) || !Array.isArray(data.txns)) throw new Error('not a backup');
      if (!confirm('Replace everything in this app with the backup from ' + f.name + '?')) return;
      state = data; save(); toast('Backup restored'); render();
    } catch (err) { toast('That file is not a Home Budget backup'); }
  } });
  const csv = () => {
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const lines = [['Date', 'Item', 'Group', 'Amount', 'Paid via', 'Note'].join(',')];
    for (const t of [...state.txns].sort((a, b) => a.date.localeCompare(b.date))) {
      const i = state.budget.find(x => x.id === t.itemId) || {};
      lines.push([t.date, q(i.name || '(deleted item)'), q(i.group || ''), t.amount, q(t.via), q(t.note)].join(','));
    }
    download('spends-' + todayISO() + '.csv', lines.join('\n'), 'text/csv');
  };
  return h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'Your data'),
      h('p', {}, 'Everything is saved in this app on this computer only. Nothing is sent anywhere. Take a backup once a month, and use it to move your data to another device.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => download('home-budget-backup-' + todayISO() + '.json', JSON.stringify(state, null, 1), 'application/json') }, 'Download backup'),
        h('button', { class: 'btn ghost', onclick: csv }, 'Export spends to Excel (CSV)'))),
    h('div', { class: 'card' }, h('h2', {}, 'Restore a backup'), file),
    h('div', { class: 'card' }, h('h2', {}, 'Start over'),
      h('p', { class: 'muted' }, 'Puts the original budget back and deletes all logged spends.'),
      h('button', { class: 'btn danger', onclick: () => { if (confirm('Delete all your data and start over? Download a backup first if unsure.')) { state = defaults(); save(); render(); } } }, 'Reset everything')),
    h('p', { class: 'muted small' }, `${state.txns.length} spends logged.`));
}

// ---------- boot ----------
document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-view]'); if (!b) return;
  view = b.dataset.view; if (view !== 'spends') spendFilter = ''; render();
});
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; document.getElementById('installBtn').hidden = false; });
document.getElementById('installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null;
  document.getElementById('installBtn').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
render();
