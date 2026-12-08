'use strict';

/* =========================================================
   Finanzen – App-Logik
   Alles läuft im Browser. Die Daten werden im localStorage
   des Geräts gespeichert und verlassen das iPhone nie.
   ========================================================= */

const APP_VERSION = '1.2.0';
const STORAGE_KEY = 'finanzen.daten.v1';
const ACCOUNTS_KEY = 'finanzen.vermoegen.v1';
const BUDGET_KEY = 'finanzen.budget.v1';

/* ---------- Budget: Startkategorien (Vorschlag, alles änderbar) ---------- */
// Feste IDs, damit dieselbe Kategorie über alle Monate erkannt wird.
const DEFAULT_BUDGET_CATEGORIES = [
  { id: 'std-miete', name: 'Miete', budget: 0 },
  { id: 'std-einkauf', name: 'Nahrungsmittel/Einkauf', budget: 35000 },
  { id: 'std-essen-gehen', name: 'Essen gehen', budget: 15000 },
  { id: 'std-kleidung', name: 'Kleidung', budget: 20000 },
  { id: 'std-freizeit', name: 'Spaß/Freizeit', budget: 20000 },
];
const BUDGET_WARN_RATIO = 0.8;   // ab 80 % wird der Balken orange

/* ---------- Kategorien ---------- */
const CATEGORIES = {
  Miete:     { icon: '🏠', color: '#4f6bed' },
  Essen:     { icon: '🍽️', color: '#f0a020' },
  Transport: { icon: '🚆', color: '#22b8cf' },
  Studium:   { icon: '🎓', color: '#9b5de5' },
  Business:  { icon: '💼', color: '#e64980' },
  Freizeit:  { icon: '🎉', color: '#f76707' },
  Sonstiges: { icon: '📦', color: '#868e96' },
  Einnahmen: { icon: '💰', color: '#2f9e44' },
};
const EXPENSE_CATEGORIES = ['Miete', 'Essen', 'Transport', 'Studium', 'Business', 'Freizeit', 'Sonstiges'];
const INCOME_CATEGORIES = ['Einnahmen', 'Business', 'Sonstiges'];

/* ---------- Vermögen: Arten von Vermögenswerten und Schulden ---------- */
const ACCOUNT_TYPES = {
  asset: {
    Bargeld:    '💵',
    Bankkonto:  '💳',
    Sparen:     '🐷',
    Gutschein:  '🎁',
    Investment: '📈',
    Sonstiges:  '📦',
  },
  liability: {
    Kredit:      '🏦',
    Kreditkarte: '🧾',
    Geliehen:    '🤝',
    Sonstiges:   '📦',
  },
};
// Farben für das Kreisdiagramm: Vermögenswerte Lila/Grün/Blau, Schulden Rot/Orange
const ASSET_COLORS = ['#7c3aed', '#16c784', '#3b82f6', '#a78bfa', '#06b6d4', '#22c55e', '#c084fc', '#0ea5e9'];
const LIABILITY_COLORS = ['#ea3943', '#f97316', '#e11d48', '#fb7185', '#dc2626', '#f59e0b'];

/* ---------- Deutsche Formate ---------- */
const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const percentFormat = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 1 });
const monthFormat = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const shortMonthFormat = new Intl.DateTimeFormat('de-DE', { month: 'short' });
const dayFormat = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const dayYearFormat = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const shortDayFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

// Beträge werden intern in Cent (ganze Zahlen) gespeichert,
// damit es keine Rundungsfehler wie 0,1 + 0,2 = 0,30000000004 gibt.
function formatEuro(cents) {
  return euroFormat.format(cents / 100);
}
function formatSigned(entry) {
  return (entry.type === 'income' ? '+ ' : '− ') + formatEuro(entry.amount);
}
function signedAmount(entry) {
  return entry.type === 'income' ? entry.amount : -entry.amount;
}

/* ---------- Datum-Hilfen ---------- */
function pad(n) { return String(n).padStart(2, '0'); }
function toDateString(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseDateString(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function monthKey(year, month) { return `${year}-${pad(month + 1)}`; }
function todayString() { return toDateString(new Date()); }

function dayLabel(dateString) {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dateString === toDateString(today)) return 'Heute';
  if (dateString === toDateString(yesterday)) return 'Gestern';
  const d = parseDateString(dateString);
  return d.getFullYear() === today.getFullYear() ? dayFormat.format(d) : dayYearFormat.format(d);
}

/* ---------- Betrag aus dem Eingabefeld lesen ---------- */
// Erlaubt z. B. "12,50", "12.50", "1.234,56", "1234" oder "12 €".
function parseAmount(text) {
  let s = String(text).trim().replace(/[\s€]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');      // deutsches Format
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');                          // "1.234" = Tausenderpunkt
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100);
}
function amountToInput(cents) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/* ---------- Speichern & Laden ---------- */
function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// Prüft einen Eintrag (z. B. aus einer Import-Datei) und bringt ihn in die richtige Form.
// Gibt null zurück, wenn der Eintrag unbrauchbar ist.
function sanitizeEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const type = e.type === 'income' || e.type === 'expense' ? e.type : null;
  if (!type) return null;
  const amount = Math.round(Number(e.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000000) return null;
  const date = typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : null;
  if (!date) return null;
  const allowed = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const category = allowed.includes(e.category) ? e.category : (type === 'income' ? 'Einnahmen' : 'Sonstiges');
  const note = typeof e.note === 'string' ? e.note.trim().slice(0, 200) : '';
  const id = typeof e.id === 'string' && e.id ? e.id.slice(0, 64) : newId();
  const createdAt = Number.isFinite(e.createdAt) ? e.createdAt : Date.now();
  return { id, type, amount, category, date, note, createdAt };
}

// Prüft einen Verlaufseintrag eines Vermögenspostens.
// amount hat ein Vorzeichen: positiv = dazu, negativ = weg (in Cent).
function sanitizeHistoryItem(h) {
  if (!h || typeof h !== 'object') return null;
  const amount = Math.round(Number(h.amount));
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000000000) return null;
  const date = typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.date) ? h.date : null;
  if (!date) return null;
  const note = typeof h.note === 'string' ? h.note.trim().slice(0, 200) : '';
  const id = typeof h.id === 'string' && h.id ? h.id.slice(0, 64) : newId();
  const createdAt = Number.isFinite(h.createdAt) ? h.createdAt : Date.now();
  return { id, date, amount, note, createdAt };
}

// Prüft einen Vermögenswert oder eine Schuld.
// Datenmodell: { id, kind, name, type, startAmount, history: [...], updatedAt }
function sanitizeAccount(a) {
  if (!a || typeof a !== 'object') return null;
  const kind = a.kind === 'asset' || a.kind === 'liability' ? a.kind : null;
  if (!kind) return null;
  // Migration: Ältere Daten hatten nur "amount" – das wird zum Startbetrag.
  const startAmount = Math.round(Number(a.startAmount ?? a.amount));
  if (!Number.isFinite(startAmount) || startAmount < 0 || startAmount > 100000000000) return null;
  const history = Array.isArray(a.history) ? a.history.map(sanitizeHistoryItem).filter(Boolean) : [];
  const name = typeof a.name === 'string' ? a.name.trim().slice(0, 60) : '';
  const type = Object.hasOwn(ACCOUNT_TYPES[kind], a.type) ? a.type : 'Sonstiges';
  const id = typeof a.id === 'string' && a.id ? a.id.slice(0, 64) : newId();
  const updatedAt = Number.isFinite(a.updatedAt) ? a.updatedAt : Date.now();
  return { id, kind, name: name || type, type, startAmount, history, updatedAt };
}

// Aktueller Betrag eines Postens = Startbetrag + Summe aller Verlaufseinträge.
// Er wird immer neu berechnet und nie extra gespeichert – so kann er nie veralten.
function accountTotal(account) {
  return account.history.reduce((sum, h) => sum + h.amount, account.startAmount);
}

// Wandelt alte Vermögensdaten (ohne Verlauf) einmalig ins neue Format um.
// Vorher wird eine unveränderte Kopie der alten Daten gesichert.
function migrateAccounts() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : data.accounts;
    if (!Array.isArray(list) || !list.some((a) => a && a.startAmount === undefined)) return;
    localStorage.setItem(`${ACCOUNTS_KEY}.vor-migration`, raw);
    saveAccounts();
  } catch (err) {
    console.error('Migration fehlgeschlagen', err);
  }
}

// Liest eine Liste aus dem localStorage. "field" ist der Name der Liste in der
// gespeicherten Datei (z. B. "entries"), "sanitize" prüft jedes Element.
function loadList(key, field, sanitize) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : data[field];
    return Array.isArray(list) ? list.map(sanitize).filter(Boolean) : [];
  } catch (err) {
    console.error('Laden fehlgeschlagen', err);
    return [];
  }
}
function loadEntries() { return loadList(STORAGE_KEY, 'entries', sanitizeEntry); }
function loadAccounts() { return loadList(ACCOUNTS_KEY, 'accounts', sanitizeAccount); }

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error('Speichern fehlgeschlagen', err);
    alert('Die Daten konnten nicht gespeichert werden. Ist der Speicher des Geräts voll?');
    return false;
  }
}
/* ---------- Budget: Prüfen, Laden, Speichern ----------
   Gespeichert wird ein Objekt mit einem Eintrag pro Monat:
   { "2026-12": { categories: [{ id, name, budget }],
                  expenses:   [{ id, categoryId, date, amount, note, createdAt, link? }] } }
   link = { accountId, historyId } verbindet eine Ausgabe mit einem Verlaufseintrag im Vermögen. */
function sanitizeBudgetCategory(c) {
  if (!c || typeof c !== 'object') return null;
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, 40) : '';
  if (!name) return null;
  const budget = Math.round(Number(c.budget));
  if (!Number.isFinite(budget) || budget < 0 || budget > 100000000000) return null;
  const id = typeof c.id === 'string' && c.id ? c.id.slice(0, 64) : newId();
  return { id, name, budget };
}

function sanitizeExpense(x) {
  if (!x || typeof x !== 'object') return null;
  const amount = Math.round(Number(x.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000000) return null;
  const date = typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : null;
  if (!date || typeof x.categoryId !== 'string') return null;
  const note = typeof x.note === 'string' ? x.note.trim().slice(0, 200) : '';
  const id = typeof x.id === 'string' && x.id ? x.id.slice(0, 64) : newId();
  const createdAt = Number.isFinite(x.createdAt) ? x.createdAt : Date.now();
  const link = x.link && typeof x.link.accountId === 'string' && typeof x.link.historyId === 'string'
    ? { accountId: x.link.accountId, historyId: x.link.historyId } : null;
  return { id, categoryId: x.categoryId, date, amount, note, createdAt, link };
}

function sanitizeBudgetMonth(m) {
  if (!m || typeof m !== 'object') return null;
  const categories = (Array.isArray(m.categories) ? m.categories : []).map(sanitizeBudgetCategory).filter(Boolean);
  const ids = new Set(categories.map((c) => c.id));
  const expenses = (Array.isArray(m.expenses) ? m.expenses : []).map(sanitizeExpense)
    .filter((x) => x && ids.has(x.categoryId));
  return { categories, expenses };
}

function sanitizeBudget(data) {
  const months = {};
  const source = data && typeof data === 'object' ? (data.months || data) : {};
  for (const [key, value] of Object.entries(source)) {
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const month = sanitizeBudgetMonth(value);
    if (month) months[key] = month;
  }
  return months;
}

function loadBudget() {
  try {
    const raw = localStorage.getItem(BUDGET_KEY);
    return raw ? sanitizeBudget(JSON.parse(raw)) : {};
  } catch (err) {
    console.error('Budget laden fehlgeschlagen', err);
    return {};
  }
}

function saveEntries() { return writeStorage(STORAGE_KEY, { version: 1, entries: state.entries }); }
function saveBudget() { return writeStorage(BUDGET_KEY, { version: 1, months: state.budget }); }
function saveAccounts() { return writeStorage(ACCOUNTS_KEY, { version: 2, accounts: state.accounts }); }

// Neueste zuerst (nach Datum, dann nach Erstellzeit)
function byNewest(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return b.createdAt - a.createdAt;
}

/* ---------- Zustand der App ---------- */
const now = new Date();
const state = {
  entries: loadEntries(),
  accounts: loadAccounts(),
  editingAccountId: null,
  openHistory: new Set(),   // IDs der Posten, deren Verlauf aufgeklappt ist
  editingHistory: null,     // { accountId, itemId } während ein Verlaufseintrag bearbeitet wird
  budget: loadBudget(),     // { "2026-12": { categories, expenses }, ... }
  openBudget: new Set(),    // IDs der Kategorien, deren Ausgabenliste aufgeklappt ist
  editingExpense: null,     // { categoryId, itemId } während eine Ausgabe bearbeitet wird
  editingCategory: null,    // ID der Kategorie, deren Name/Budget gerade bearbeitet wird ('new' = neue)
  year: now.getFullYear(),
  month: now.getMonth(),      // 0 = Januar
  view: 'wealth',   // Startseite
  listFilter: 'all',
  listAllMonths: false,
  editingId: null,
};

function isCurrentMonth() {
  const t = new Date();
  return state.year === t.getFullYear() && state.month === t.getMonth();
}
function selectedMonthEntries() {
  const key = monthKey(state.year, state.month);
  return state.entries.filter((e) => e.date.startsWith(key));
}

/* ---------- Kleine DOM-Helfer ---------- */
const $ = (sel) => document.querySelector(sel);

// el('div', { class: 'x', text: 'Hallo' }, kind1, kind2) erstellt ein HTML-Element.
// Texte werden immer als Text eingefügt (nie als HTML) – so kann eine Notiz keinen Code einschleusen.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  return node;
}

function entryRow(entry, { showDate = true } = {}) {
  const cat = CATEGORIES[entry.category];
  const title = entry.note || entry.category;
  const subParts = [];
  if (entry.note) subParts.push(entry.category);
  if (showDate) subParts.push(shortDayFormat.format(parseDateString(entry.date)));
  return el('button', { class: 'entry', type: 'button', onclick: () => openEditor(entry.id) },
    el('span', { class: 'entry-icon', style: `background:${cat.color}26`, 'aria-hidden': 'true' }, cat.icon),
    el('span', { class: 'entry-main' },
      el('span', { class: 'entry-title', text: title }),
      subParts.length ? el('span', { class: 'entry-sub', text: subParts.join(' · ') }) : null,
    ),
    el('span', { class: `entry-amount ${entry.type}`, text: formatSigned(entry) }),
  );
}

function emptyState(title, text) {
  return el('div', { class: 'empty' }, el('strong', { text: title }), text);
}

/* =========================================================
   Anzeigen (Rendern)
   ========================================================= */
const VIEW_TITLES = { wealth: 'Vermögen', budget: 'Budget', list: 'Einträge', stats: 'Auswertung', settings: 'Backup' };

function render() {
  // Richtige Ansicht einblenden
  for (const name of Object.keys(VIEW_TITLES)) {
    $(`#view-${name}`).hidden = name !== state.view;
  }
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === state.view);
  });
  $('#view-title').textContent = VIEW_TITLES[state.view];

  // Monatsauswahl nur dort zeigen, wo sie Sinn ergibt
  const hideMonth = state.view === 'settings' || state.view === 'wealth' || (state.view === 'list' && state.listAllMonths);
  $('#month-switch').hidden = hideMonth;
  $('#month-label').textContent = monthFormat.format(new Date(state.year, state.month, 1));
  $('#add-btn').hidden = state.view === 'settings';

  if (state.view === 'list') renderList();
  if (state.view === 'stats') renderStats();
  if (state.view === 'wealth') renderWealth();
  if (state.view === 'budget') renderBudget();
  if (state.view === 'settings') renderSettings();
}

/* ---------- Liste ---------- */
// Einnahmen, Ausgaben und Bilanz des gewählten Monats (oben in "Einträge")
function renderMonthSummary() {
  $('#month-summary').hidden = state.listAllMonths;
  let income = 0;
  let expense = 0;
  for (const e of selectedMonthEntries()) {
    if (e.type === 'income') income += e.amount;
    else expense += e.amount;
  }
  $('#month-income').textContent = formatEuro(income);
  $('#month-expense').textContent = formatEuro(expense);
  const diff = income - expense;
  $('#month-diff').replaceChildren(
    'Bilanz in diesem Monat: ',
    el('strong', { text: (diff > 0 ? '+ ' : diff < 0 ? '− ' : '') + formatEuro(Math.abs(diff)) }),
  );
}

function renderList() {
  renderMonthSummary();
  document.querySelectorAll('#view-list .segmented button').forEach((b) => {
    b.classList.toggle('active', b.dataset.filter === state.listFilter);
  });
  $('#all-months').checked = state.listAllMonths;

  let entries = state.listAllMonths ? [...state.entries] : selectedMonthEntries();
  if (state.listFilter !== 'all') entries = entries.filter((e) => e.type === state.listFilter);
  entries.sort(byNewest);

  const total = entries.reduce((sum, e) => sum + signedAmount(e), 0);
  $('#list-summary').textContent = entries.length
    ? `${entries.length} ${entries.length === 1 ? 'Eintrag' : 'Einträge'} · Summe ${total < 0 ? '− ' : total > 0 ? '+ ' : ''}${formatEuro(Math.abs(total))}`
    : '';

  const container = $('#entry-groups');
  if (entries.length === 0) {
    container.replaceChildren(el('div', { class: 'card' }, state.entries.length === 0
      ? emptyState('Noch keine Einträge', 'Tippe unten rechts auf „+“, um deine erste Einnahme oder Ausgabe einzutragen.')
      : emptyState('Keine Einträge', state.listAllMonths ? 'Es gibt keine passenden Einträge.' : 'In diesem Monat gibt es keine passenden Einträge.')));
    return;
  }

  // Nach Tagen gruppieren
  const groups = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) last.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }

  container.replaceChildren(...groups.flatMap((g) => {
    const daySum = g.items.reduce((s, e) => s + signedAmount(e), 0);
    return [
      el('h3', { class: 'group-title' },
        el('span', { text: dayLabel(g.date) }),
        el('span', { text: (daySum < 0 ? '− ' : '+ ') + formatEuro(Math.abs(daySum)) })),
      el('div', { class: 'card list' }, g.items.map((e) => entryRow(e, { showDate: false }))),
    ];
  }));
}

/* ---------- Auswertung ---------- */
function renderStats() {
  const expenses = selectedMonthEntries().filter((e) => e.type === 'expense');
  const totals = {};
  for (const e of expenses) totals[e.category] = (totals[e.category] || 0) + e.amount;
  const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const sum = rows.reduce((s, [, v]) => s + v, 0);

  $('#donut-total').textContent = formatEuro(sum);
  drawDonut($('#donut'), rows.map(([name, value]) => ({ value, color: CATEGORIES[name].color })));

  const bars = $('#category-bars');
  if (sum === 0) {
    bars.replaceChildren(emptyState('Keine Ausgaben', 'In diesem Monat wurden keine Ausgaben eingetragen.'));
  } else {
    bars.replaceChildren(...rows.map(([name, value]) => {
      const cat = CATEGORIES[name];
      const share = value / sum;
      return el('div', { class: 'cat-row' },
        el('div', { class: 'cat-line' },
          el('span', { 'aria-hidden': 'true' }, cat.icon),
          el('span', { class: 'name', text: name }),
          el('span', { class: 'amt', text: formatEuro(value) }),
          el('span', { class: 'pct', text: percentFormat.format(share) })),
        el('div', { class: 'bar' },
          el('span', { style: `width:${(share * 100).toFixed(2)}%;background:${cat.color}` })));
    }));
  }

  drawTrend();
}

// Kreisdiagramm (Ring): Ein Kreis mit Umfang 100 – so entspricht
// die Strichlänge direkt dem Prozentwert. Jedes Stück ist ein
// eigener Kreis, der an einer anderen Stelle anfängt.
// segments: Liste von { value, color }
function drawDonut(svg, segments) {
  const r = 15.9155; // 2 · π · r ≈ 100
  const parts = [svgEl('circle', { class: 'track', cx: 21, cy: 21, r })];
  const visible = segments.filter((s) => s.value > 0);
  const sum = visible.reduce((s, seg) => s + seg.value, 0);
  let offset = 0;
  const gap = visible.length > 1 ? 0.6 : 0;
  for (const seg of visible) {
    const p = (seg.value / sum) * 100;
    const len = Math.max(p - gap, 0.3);
    parts.push(svgEl('circle', {
      cx: 21, cy: 21, r,
      stroke: seg.color,
      'stroke-dasharray': `${len} ${100 - len}`,
      'stroke-dashoffset': String(-offset),
    }));
    offset += p;
  }
  svg.replaceChildren(...parts);
}

// Balkendiagramm: Einnahmen und Ausgaben der letzten 6 Monate
function drawTrend() {
  const svg = $('#trend');
  const W = 320, top = 10, bottom = 140;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(state.year, state.month - i, 1);
    const key = monthKey(d.getFullYear(), d.getMonth());
    let income = 0, expense = 0;
    for (const e of state.entries) {
      if (!e.date.startsWith(key)) continue;
      if (e.type === 'income') income += e.amount; else expense += e.amount;
    }
    months.push({ d, income, expense, current: i === 0 });
  }
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  const slot = W / months.length;
  const barW = 16;
  const height = (v) => (v === 0 ? 0 : Math.max(3, (v / max) * (bottom - top)));

  const parts = [svgEl('line', { class: 'axis', x1: 0, x2: W, y1: bottom + 0.5, y2: bottom + 0.5 })];
  months.forEach((m, i) => {
    const cx = slot * i + slot / 2;
    const hi = height(m.income);
    const he = height(m.expense);
    const title = `${monthFormat.format(m.d)}: Einnahmen ${formatEuro(m.income)}, Ausgaben ${formatEuro(m.expense)}`;
    const g = svgEl('g');
    g.append(svgEl('title', {}, title));
    g.append(svgEl('rect', { class: 'bar-income', x: cx - barW - 2, y: bottom - hi, width: barW, height: hi }));
    g.append(svgEl('rect', { class: 'bar-expense', x: cx + 2, y: bottom - he, width: barW, height: he }));
    g.append(svgEl('text', { x: cx, y: 162, class: m.current ? 'current' : '' }, shortMonthFormat.format(m.d).replace('.', '')));
    parts.push(g);
  });
  svg.replaceChildren(...parts);
}

/* ---------- Vermögen ---------- */
// "− 300,00 €" für negative Werte, sonst "300,00 €"
function signedEuro(v) {
  return v < 0 ? '− ' + formatEuro(-v) : formatEuro(v);
}
// Immer mit Vorzeichen: "+ 50,00 €" oder "− 300,00 €"
function plusMinusEuro(v) {
  return (v > 0 ? '+ ' : '− ') + formatEuro(Math.abs(v));
}

// Ein Posten in der Liste: Kopfzeile (Name + aktueller Betrag) und darunter der Verlauf.
function accountItem(account, total, color) {
  const icon = ACCOUNT_TYPES[account.kind][account.type];
  const isLiability = account.kind === 'liability';
  const updated = shortDayFormat.format(new Date(account.updatedAt));
  const sub = account.name === account.type ? `Stand ${updated}` : `${account.type} · Stand ${updated}`;
  const head = el('button', { class: 'entry', type: 'button', onclick: () => openAccountEditor(account.id) },
    el('span', { class: 'entry-icon', style: `background:${color}26`, 'aria-hidden': 'true' }, icon),
    el('span', { class: 'entry-main' },
      el('span', { class: 'entry-title', text: account.name }),
      el('span', { class: 'entry-sub', text: sub })),
    el('span', {
      class: `entry-amount ${isLiability ? 'expense-strong' : ''}`,
      text: signedEuro(isLiability ? -total : total),
    }),
  );
  return el('div', { class: 'account', 'data-id': account.id }, head, historySection(account));
}

// Holt einen gerade aufgeklappten Bereich ins Bild (scrollt nur den Listenbereich, nie die Seite)
function revealItem(id) {
  const node = document.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (node) node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* =========================================================
   Wiederverwendbare Bausteine für aufklappbare Eintragslisten.
   Genutzt vom Verlauf im Vermögen UND von den Ausgaben im Budget.
   ========================================================= */

// Setzt den Cursor in das Betragsfeld mit diesem Schlüssel (für schnelle Folge-Einträge).
function focusEntryInput(key) {
  const input = document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
  if (input) input.focus();
}

// Klapp-Knopf ("› Verlauf  2 Einträge") und – wenn offen – der Inhalt aus body().
function collapsibleList({ label, count, isOpen, onToggle, body }) {
  const toggle = el('button', { class: 'history-toggle', type: 'button', 'aria-expanded': String(isOpen), onclick: onToggle },
    el('span', { class: 'chev', 'aria-hidden': 'true' }),
    el('span', { text: label }),
    // Anzahl als kleine Zahl; das Wort "Einträge" nur für Bildschirmleser
    count ? el('span', { class: 'count' }, String(count),
      el('span', { class: 'sr-only', text: count === 1 ? ' Eintrag' : ' Einträge' })) : null,
  );
  if (!isOpen) return el('div', { class: 'history-wrap' }, toggle);
  return el('div', { class: 'history-wrap open' }, toggle, el('div', { class: 'history' }, body()));
}

// Eine Zeile der Liste. Antippen öffnet die Bearbeitung (onClick).
// Ohne onClick wird sie als feste Zeile angezeigt (z. B. "Startbetrag").
function listRow({ title, sub, amountText, amountClass = '', muted = false, onClick }) {
  const children = [
    el('span', { class: 'hist-main' },
      el('span', { class: 'hist-note', text: title }),
      sub ? el('span', { class: 'hist-date', text: sub }) : null),
    el('span', { class: `hist-amt ${amountClass}`, text: amountText }),
  ];
  return onClick
    ? el('button', { class: 'hist-row', type: 'button', onclick: onClick }, children)
    : el('div', { class: `hist-row${muted ? ' hist-start' : ''}` }, children);
}

// Formular für einen neuen (item = null) oder bestehenden Eintrag mit Betrag, Notiz und Datum.
//   signed:      true  → mit −/+‑Knopf, Betrag mit Vorzeichen (Vermögens-Verlauf)
//                false → nur positive Beträge (Budget-Ausgaben)
//   focusKey:    Schlüssel, um nach dem Speichern wieder ins Betragsfeld zu springen
//   dateDefault: vorausgefülltes Datum für neue Einträge
//   dateRange:   { min, max, message } – erlaubter Datumsbereich (optional)
//   onSave(data), onCancel(), onDelete(): was beim Speichern/Abbrechen/Löschen passiert
function quickEntryForm({
  item = null, signed = false, focusKey, notePlaceholder = 'Notiz, z. B. Wocheneinkauf',
  dateDefault = todayString(), dateRange = null, onSave, onCancel, onDelete,
}) {
  const isEdit = !!item;
  let sign = item ? Math.sign(item.amount) : -1;   // neu: standardmäßig "−"

  // Großer Knopf zum Umschalten zwischen − und + (die iPhone-Zahlentastatur hat kein Minus)
  let signBtn = null;
  if (signed) {
    signBtn = el('button', { type: 'button', class: 'sign-btn' });
    const paintSign = () => {
      signBtn.textContent = sign < 0 ? '−' : '+';
      signBtn.className = `sign-btn ${sign < 0 ? 'neg' : 'pos'}`;
      signBtn.setAttribute('aria-label', sign < 0 ? 'Minus – antippen für Plus' : 'Plus – antippen für Minus');
    };
    paintSign();
    signBtn.addEventListener('click', () => { sign = -sign; paintSign(); });
  }

  const amountInput = el('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00',
    class: 'hist-amount', 'aria-label': 'Betrag',
    'data-focus-key': isEdit ? 'edit' : focusKey,
    value: item ? amountToInput(Math.abs(item.amount)) : null,
  });
  const noteInput = el('input', {
    type: 'text', maxlength: '200', autocomplete: 'off', enterkeyhint: 'done',
    placeholder: notePlaceholder, 'aria-label': 'Notiz',
    value: item ? item.note : null,
  });
  const dateInput = el('input', {
    type: 'date', 'aria-label': 'Datum', value: item ? item.date : dateDefault,
    min: dateRange ? dateRange.min : null, max: dateRange ? dateRange.max : null,
  });
  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const showError = (message) => { error.textContent = message; error.hidden = false; };

  const onSubmit = (event) => {
    event.preventDefault();
    let raw = amountInput.value.trim();
    let s = signed ? sign : 1;
    // Wer "-300" oder "+50" tippt, bekommt genau das
    if (signed && /^[-−]/.test(raw)) { s = -1; raw = raw.slice(1); } else if (raw.startsWith('+')) { s = 1; raw = raw.slice(1); }
    const cents = parseAmount(raw);
    if (!Number.isFinite(cents) || cents <= 0) {
      showError('Bitte einen Betrag eingeben, z. B. 300 oder 12,50.');
      amountInput.focus();
      return;
    }
    const date = dateInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showError('Bitte ein Datum auswählen.'); return; }
    if (dateRange && (date < dateRange.min || date > dateRange.max)) { showError(dateRange.message); return; }
    onSave({ date, amount: s * cents, note: noteInput.value.trim().slice(0, 200) });
  };

  return el('form', { class: `hist-form${isEdit ? ' editing' : ''}`, novalidate: true, onsubmit: onSubmit },
    el('div', { class: 'hist-inputs' }, signBtn, amountInput),
    noteInput,
    el('div', { class: 'hist-inputs' },
      dateInput,
      el('button', { type: 'submit', class: 'btn primary hist-save' }, isEdit ? 'Speichern' : 'Hinzufügen')),
    error,
    isEdit ? el('div', { class: 'hist-actions' },
      el('button', { type: 'button', class: 'btn', onclick: onCancel }, 'Abbrechen'),
      el('button', { type: 'button', class: 'btn danger', onclick: onDelete }, 'Löschen'))
      : null,
  );
}

/* ---------- Verlauf eines Vermögenswerts oder einer Schuld ---------- */
function historySection(account) {
  const isOpen = state.openHistory.has(account.id);
  const editing = state.editingHistory;
  const stopEditing = () => { state.editingHistory = null; renderWealth(); };

  return collapsibleList({
    label: 'Verlauf',
    count: account.history.length,
    isOpen,
    onToggle: () => {
      if (isOpen) state.openHistory.delete(account.id);
      else state.openHistory.add(account.id);
      state.editingHistory = null;
      renderWealth();
      if (!isOpen) revealItem(account.id);
    },
    body: () => {
      const rows = [...account.history].sort(byNewest).map((item) =>   // neueste oben
        editing && editing.accountId === account.id && editing.itemId === item.id
          ? quickEntryForm({
            item, signed: true,
            onSave: (data) => updateHistoryItem(account.id, item.id, data),
            onCancel: stopEditing,
            onDelete: () => deleteHistoryItem(account.id, item.id),
          })
          : listRow({
            title: item.note || 'Ohne Notiz',
            sub: dayLabel(item.date),
            amountText: plusMinusEuro(item.amount),
            amountClass: item.amount > 0 ? 'pos' : 'neg',
            onClick: () => {
              state.editingHistory = { accountId: account.id, itemId: item.id };
              renderWealth();
              focusEntryInput('edit');
            },
          }));
      return [
        quickEntryForm({ signed: true, focusKey: `acc-${account.id}`, onSave: (data) => addHistoryItem(account.id, data) }),
        el('div', { class: 'hist-list' },
          rows,
          listRow({ title: 'Startbetrag', sub: 'Betrag beim Anlegen', amountText: formatEuro(account.startAmount), muted: true })),
      ];
    },
  });
}

// Alle Änderungen am Verlauf laufen hier durch: speichern und ALLES neu anzeigen
// (Betrag des Postens, Gesamtvermögen, Balken, Diagramm).
function changeHistory(accountId, change) {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return false;
  change(account);
  account.updatedAt = Date.now();
  state.editingHistory = null;
  if (!saveAccounts()) return false;
  render();
  return true;
}

function addHistoryItem(accountId, data) {
  const ok = changeHistory(accountId, (account) => {
    account.history.push({ id: newId(), ...data, createdAt: Date.now() });
  });
  if (!ok) return;
  toast('Eintrag hinzugefügt');
  focusEntryInput(`acc-${accountId}`);   // gleich bereit für den nächsten Eintrag
}

function updateHistoryItem(accountId, itemId, data) {
  const ok = changeHistory(accountId, (account) => {
    const item = account.history.find((h) => h.id === itemId);
    if (item) Object.assign(item, data);
  });
  if (ok) toast('Änderung gespeichert');
}

function deleteHistoryItem(accountId, itemId) {
  if (!confirm('Diesen Verlaufseintrag löschen?')) return;
  const ok = changeHistory(accountId, (account) => {
    account.history = account.history.filter((h) => h.id !== itemId);
  });
  if (ok) toast('Eintrag gelöscht');
}

function renderWealth() {
  // Aktuelle Beträge einmal berechnen und überall verwenden
  const withTotal = state.accounts.map((account) => ({ account, total: accountTotal(account) }));
  const byTotal = (a, b) => b.total - a.total;
  const assets = withTotal.filter((x) => x.account.kind === 'asset').sort(byTotal);
  const liabilities = withTotal.filter((x) => x.account.kind === 'liability').sort(byTotal);
  const assetSum = assets.reduce((s, x) => s + x.total, 0);
  const liabilitySum = liabilities.reduce((s, x) => s + x.total, 0);
  const net = assetSum - liabilitySum;

  const netEl = $('#networth-value');
  netEl.textContent = formatEuro(net);
  netEl.classList.toggle('negative', net < 0);
  $('#assets-total').textContent = signedEuro(assetSum);
  $('#liabilities-total').textContent = signedEuro(liabilitySum);
  // Summen auch direkt in den Abschnitts-Überschriften
  $('#assets-head-sum').textContent = signedEuro(assetSum);
  $('#liabilities-head-sum').textContent = signedEuro(liabilitySum);

  // Zwei Balken: der größere Betrag füllt die ganze Breite, der andere im Verhältnis dazu
  const biggest = Math.max(assetSum, liabilitySum, 0);
  const barWidth = (v) => (biggest === 0 || v <= 0 ? 0 : Math.max(2, (v / biggest) * 100));
  $('#assets-bar').style.width = `${barWidth(assetSum).toFixed(2)}%`;
  $('#liabilities-bar').style.width = `${barWidth(liabilitySum).toFixed(2)}%`;

  // Jeder Posten bekommt eine feste Farbe – gleich in Liste und Diagramm
  const colored = [
    ...assets.map((x, i) => ({ ...x, color: ASSET_COLORS[i % ASSET_COLORS.length] })),
    ...liabilities.map((x, i) => ({ ...x, color: LIABILITY_COLORS[i % LIABILITY_COLORS.length] })),
  ];

  $('#asset-list').replaceChildren(...(assets.length
    ? colored.filter((c) => c.account.kind === 'asset').map((c) => accountItem(c.account, c.total, c.color))
    : [emptyState('Noch keine Vermögenswerte', 'Trag ein, was du besitzt – z. B. Bargeld zu Hause, dein Konto oder Gutscheine.')]));
  $('#liability-list').replaceChildren(...(liabilities.length
    ? colored.filter((c) => c.account.kind === 'liability').map((c) => accountItem(c.account, c.total, c.color))
    : [emptyState('Keine Schulden', 'Falls du Geld schuldest (Kredit, geliehenes Geld), kannst du es hier eintragen.')]));

  // Verteilung: Vermögenswerte und Schulden zusammen in einem Kreis
  // (Posten mit 0 € oder weniger haben kein Kreisstück.)
  const positive = colored.filter((c) => c.total > 0);
  const chartTotal = positive.reduce((s, c) => s + c.total, 0);
  $('#wealth-donut-total').textContent = formatEuro(net);
  drawDonut($('#wealth-donut'), positive.map((c) => ({ value: c.total, color: c.color })));

  const legend = $('#wealth-legend');
  if (chartTotal === 0) {
    legend.replaceChildren(emptyState('Noch nichts zu zeigen', 'Sobald du Beträge einträgst, erscheint hier die Verteilung.'));
    return;
  }
  const legendGroup = (title, items) => {
    if (items.length === 0) return [];
    const groupSum = items.reduce((s, c) => s + c.total, 0);
    return [
      el('p', { class: 'legend-title', text: `${title} · ${percentFormat.format(groupSum / chartTotal)}` }),
      ...items.map(({ account, total, color }) => {
        const share = total / chartTotal;
        return el('div', { class: 'cat-row' },
          el('div', { class: 'cat-line' },
            el('i', { class: 'dot', style: `background:${color}` }),
            el('span', { class: 'name', text: account.name }),
            el('span', { class: 'amt', text: (account.kind === 'liability' ? '− ' : '') + formatEuro(total) }),
            el('span', { class: 'pct', text: percentFormat.format(share) })),
          el('div', { class: 'bar' },
            el('span', { style: `width:${(share * 100).toFixed(2)}%;background:${color}` })));
      }),
    ];
  };
  legend.replaceChildren(
    ...legendGroup('Vermögenswerte', positive.filter((c) => c.account.kind === 'asset')),
    ...legendGroup('Schulden', positive.filter((c) => c.account.kind === 'liability')),
  );
}

/* =========================================================
   Budget – Monat für Monat
   ========================================================= */
function budgetKey() { return monthKey(state.year, state.month); }

function copyCategories(list) {
  return list.map((c) => ({ id: c.id, name: c.name, budget: c.budget }));
}

// Kategorien für einen Monat, der noch keine eigenen Daten hat:
// vom letzten früheren Monat, sonst vom nächsten späteren, sonst die Startkategorien.
function monthTemplate(key) {
  const keys = Object.keys(state.budget).sort();
  const earlier = keys.filter((k) => k < key).pop();
  const later = keys.find((k) => k > key);
  const source = earlier || later;
  return { categories: copyCategories(source ? state.budget[source].categories : DEFAULT_BUDGET_CATEGORIES), source: source || null };
}

// Liefert die Daten eines Monats.
// Gibt es den Monat noch nicht, werden die Kategorien und Budgets vom Vormonat übernommen
// (ohne Ausgaben). Gespeichert wird er erst, wenn man dort etwas ändert – so gelten
// Budget-Änderungen auch für spätere Monate, die man noch nicht angefasst hat.
// null = Monat liegt vor dem ersten Budget-Monat (dort wird nichts automatisch angelegt).
function budgetMonth(key) {
  if (state.budget[key]) return state.budget[key];
  const keys = Object.keys(state.budget);
  if (keys.length > 0 && !keys.some((k) => k < key)) return null;
  const template = monthTemplate(key);
  return { categories: template.categories, expenses: [], virtual: true, source: template.source };
}

// Macht aus einem übernommenen Monat einen gespeicherten (vor jeder Änderung aufrufen).
function ensureBudgetMonth(key) {
  if (!state.budget[key]) state.budget[key] = { categories: monthTemplate(key).categories, expenses: [] };
  return state.budget[key];
}

function monthRange(key) {
  const [y, m] = key.split('-').map(Number);
  return {
    min: `${key}-01`,
    max: toDateString(new Date(y, m, 0)),
    message: `Das Datum muss im ${monthFormat.format(new Date(y, m - 1, 1))} liegen.`,
  };
}

// 'ok' bis unter 80 %, 'warn' ab 80 %, 'over' bei Überschreitung
function budgetStatus(spent, budget) {
  if (budget <= 0) return spent > 0 ? 'over' : 'ok';
  const ratio = spent / budget;
  if (ratio > 1) return 'over';
  if (ratio >= BUDGET_WARN_RATIO) return 'warn';
  return 'ok';
}

function progressBar(spent, budget, extraClass = '') {
  const width = budget > 0 ? Math.min(100, (spent / budget) * 100) : (spent > 0 ? 100 : 0);
  return el('div', { class: `progress ${budgetStatus(spent, budget)} ${extraClass}` },
    el('span', { style: `width:${width.toFixed(2)}%` }));
}

/* ---------- Verbindung zum Vermögen (optional) ---------- */
function linkLabel(categoryName, note) {
  return note ? `${categoryName}: ${note}` : `Budget: ${categoryName}`;
}
function findLinked(expense) {
  if (!expense.link) return {};
  const account = state.accounts.find((a) => a.id === expense.link.accountId);
  const item = account && account.history.find((h) => h.id === expense.link.historyId);
  return { account, item };
}
// Hält den Verlaufseintrag im Vermögen passend zur Ausgabe. Gibt true zurück, wenn sich etwas geändert hat.
function syncLinked(expense, categoryName) {
  const { account, item } = findLinked(expense);
  if (!item) return false;
  Object.assign(item, { date: expense.date, amount: -expense.amount, note: linkLabel(categoryName, expense.note) });
  account.updatedAt = Date.now();
  return true;
}
function removeLinked(expense) {
  const { account, item } = findLinked(expense);
  if (!item) return false;
  account.history = account.history.filter((h) => h.id !== item.id);
  account.updatedAt = Date.now();
  return true;
}

/* ---------- Ausgaben ändern ---------- */
function saveBudgetAndRender(accountsChanged = false) {
  const ok = saveBudget() && (!accountsChanged || saveAccounts());
  render();
  return ok;
}

function addExpense(categoryId, data, { accountId = null, refocus = false } = {}) {
  const key = budgetKey();
  const month = ensureBudgetMonth(key);
  const category = month.categories.find((c) => c.id === categoryId);
  if (!category) return;
  const expense = { id: newId(), categoryId, ...data, createdAt: Date.now(), link: null };

  let account = null;
  if (accountId) {
    account = state.accounts.find((a) => a.id === accountId);
    if (account) {
      const item = { id: newId(), date: data.date, amount: -data.amount, note: linkLabel(category.name, data.note), createdAt: Date.now() };
      account.history.push(item);
      account.updatedAt = Date.now();
      expense.link = { accountId: account.id, historyId: item.id };
    }
  }
  month.expenses.push(expense);
  state.editingExpense = null;
  if (!saveBudgetAndRender(!!account)) return;
  toast(account ? `Gespeichert und von „${account.name}“ abgezogen` : 'Ausgabe gespeichert');
  if (refocus) focusEntryInput(`cat-${categoryId}`);
}

function updateExpense(expenseId, data) {
  const month = ensureBudgetMonth(budgetKey());
  const expense = month.expenses.find((x) => x.id === expenseId);
  if (!expense) return;
  Object.assign(expense, data);
  const category = month.categories.find((c) => c.id === expense.categoryId);
  const accountsChanged = syncLinked(expense, category ? category.name : '');
  state.editingExpense = null;
  if (saveBudgetAndRender(accountsChanged)) toast('Änderung gespeichert');
}

function deleteExpense(expenseId) {
  const month = ensureBudgetMonth(budgetKey());
  const expense = month.expenses.find((x) => x.id === expenseId);
  if (!expense) return;
  const { account } = findLinked(expense);
  const question = account
    ? `Diese Ausgabe löschen? Der zugehörige Eintrag im Verlauf von „${account.name}“ wird ebenfalls gelöscht.`
    : 'Diese Ausgabe löschen?';
  if (!confirm(question)) return;
  month.expenses = month.expenses.filter((x) => x.id !== expenseId);
  const accountsChanged = removeLinked(expense);
  state.editingExpense = null;
  if (saveBudgetAndRender(accountsChanged)) toast('Ausgabe gelöscht');
}

/* ---------- Kategorien ändern (gilt nur für den gewählten Monat) ---------- */
function saveCategory(categoryId, name, budget) {
  const month = ensureBudgetMonth(budgetKey());
  if (categoryId === 'new') {
    const category = { id: newId(), name, budget };
    month.categories.push(category);
    state.openBudget.add(category.id);
  } else {
    const category = month.categories.find((c) => c.id === categoryId);
    if (!category) return;
    Object.assign(category, { name, budget });
    // Verknüpfte Verlaufseinträge tragen den Kategorienamen – mit umbenennen
    for (const x of month.expenses.filter((e) => e.categoryId === categoryId)) syncLinked(x, name);
  }
  state.editingCategory = null;
  if (saveBudgetAndRender(true)) toast('Kategorie gespeichert');
}

function deleteCategory(categoryId) {
  const month = ensureBudgetMonth(budgetKey());
  const category = month.categories.find((c) => c.id === categoryId);
  if (!category) return;
  const expenses = month.expenses.filter((x) => x.categoryId === categoryId);
  const question = `Kategorie „${category.name}“ in diesem Monat löschen?`
    + (expenses.length ? ` ${expenses.length} ${expenses.length === 1 ? 'Ausgabe wird' : 'Ausgaben werden'} mitgelöscht.` : '')
    + ' Frühere Monate bleiben unverändert.';
  if (!confirm(question)) return;
  month.categories = month.categories.filter((c) => c.id !== categoryId);
  month.expenses = month.expenses.filter((x) => x.categoryId !== categoryId);
  let accountsChanged = false;
  for (const x of expenses) accountsChanged = removeLinked(x) || accountsChanged;
  state.editingCategory = null;
  if (saveBudgetAndRender(accountsChanged)) toast('Kategorie gelöscht');
}

// Formular für Name und Monatsbudget einer Kategorie (category = null → neue Kategorie)
function categoryForm(category) {
  const isNew = !category;
  const nameInput = el('input', {
    type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'z. B. Transport',
    'aria-label': 'Name der Kategorie', 'data-focus-key': 'cat-name', value: category ? category.name : null,
  });
  const budgetInput = el('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', class: 'hist-amount',
    'aria-label': 'Monatsbudget in Euro', value: category ? amountToInput(category.budget) : null,
  });
  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const cancel = () => { state.editingCategory = null; renderBudget(); };

  const onSubmit = (event) => {
    event.preventDefault();
    const name = nameInput.value.trim().slice(0, 40);
    const raw = budgetInput.value.trim();
    const budget = raw === '' ? 0 : parseAmount(raw);
    if (!name) { error.textContent = 'Bitte einen Namen eingeben.'; error.hidden = false; nameInput.focus(); return; }
    if (!Number.isFinite(budget) || budget < 0) {
      error.textContent = 'Bitte ein gültiges Budget eingeben, z. B. 350 oder 99,90.';
      error.hidden = false;
      budgetInput.focus();
      return;
    }
    saveCategory(isNew ? 'new' : category.id, name, budget);
  };

  return el('form', { class: 'hist-form editing cat-form', novalidate: true, onsubmit: onSubmit },
    el('p', { class: 'cat-form-title', text: isNew ? 'Neue Kategorie' : 'Kategorie bearbeiten' }),
    el('label', { class: 'field' }, el('span', { class: 'label', text: 'Name' }), nameInput),
    el('label', { class: 'field' }, el('span', { class: 'label', text: 'Monatsbudget in €' }), budgetInput),
    el('p', { class: 'muted small', text: `Gilt für ${monthFormat.format(new Date(state.year, state.month, 1))} und folgende Monate. Frühere Monate bleiben unverändert.` }),
    error,
    el('button', { type: 'submit', class: 'btn primary hist-save-wide' }, 'Speichern'),
    el('div', { class: 'hist-actions' },
      el('button', { type: 'button', class: 'btn', onclick: cancel }, 'Abbrechen'),
      isNew ? null : el('button', { type: 'button', class: 'btn danger', onclick: () => deleteCategory(category.id) }, 'Löschen')),
  );
}

/* ---------- Anzeige ---------- */
function expenseSub(expense) {
  const { account } = findLinked(expense);
  return dayLabel(expense.date) + (account ? ` · von ${account.name}` : '');
}

// Eine Kategorie als Karte: Name, noch übrig, Balken und die aufklappbaren Ausgaben
function budgetCategoryCard(category, expenses, key) {
  // Beim Bearbeiten von Name/Budget nimmt die Karte die volle Breite ein
  if (state.editingCategory === category.id) {
    return el('div', { class: 'card budget-cat open' }, categoryForm(category));
  }
  const spent = expenses.reduce((s, x) => s + x.amount, 0);
  const left = category.budget - spent;
  const status = budgetStatus(spent, category.budget);
  let meta;
  if (category.budget > 0) meta = `${formatEuro(spent)} von ${formatEuro(category.budget)} ausgegeben`;
  else if (spent > 0) meta = `${formatEuro(spent)} ausgegeben · kein Budget festgelegt`;
  else meta = 'Noch kein Budget festgelegt';

  // Antippen der Kategorie klappt die Ausgabenliste auf und zu
  const isOpen = state.openBudget.has(category.id);
  const toggle = () => {
    if (state.openBudget.has(category.id)) state.openBudget.delete(category.id);
    else state.openBudget.add(category.id);
    state.editingExpense = null;
    renderBudget();
    if (state.openBudget.has(category.id)) revealItem(category.id);
  };
  const editCategory = () => {
    state.editingCategory = category.id;
    state.editingExpense = null;
    renderBudget();
    focusEntryInput('cat-name');
  };

  const head = el('button', {
    class: 'budget-cat-head', type: 'button', 'aria-expanded': String(isOpen), onclick: toggle,
  },
    el('span', { class: 'budget-cat-top' },
      el('span', { class: 'budget-cat-name', text: category.name }),
      expenses.length ? el('span', { class: 'count', text: String(expenses.length) }) : null,
      el('span', { class: 'chev', 'aria-hidden': 'true' })),
    el('span', { class: `budget-cat-left ${status}` },
      el('strong', { text: signedEuro(left) }),
      el('small', { text: `übrig von ${formatEuro(category.budget)}` })),
    progressBar(spent, category.budget),
    el('span', { class: 'budget-cat-meta' },
      el('span', { text: meta }),
      category.budget > 0 ? el('span', { text: percentFormat.format(spent / category.budget) }) : null),
  );

  const range = monthRange(key);
  const editing = state.editingExpense;
  const stopEditing = () => { state.editingExpense = null; renderBudget(); };
  const list = collapsibleList({
    label: 'Ausgaben',
    count: expenses.length,
    isOpen,
    onToggle: toggle,
    body: () => {
      const rows = [...expenses].sort(byNewest).map((x) =>
        editing && editing.itemId === x.id
          ? quickEntryForm({
            item: x, dateRange: range,
            onSave: (data) => updateExpense(x.id, data),
            onCancel: stopEditing,
            onDelete: () => deleteExpense(x.id),
          })
          : listRow({
            title: x.note || 'Ohne Notiz',
            sub: expenseSub(x),
            amountText: formatEuro(x.amount),
            onClick: () => {
              state.editingExpense = { categoryId: category.id, itemId: x.id };
              renderBudget();
              focusEntryInput('edit');
            },
          }));
      return [
        el('div', { class: 'cat-tools' },
          el('button', { type: 'button', class: 'link-btn', onclick: editCategory }, 'Name & Budget bearbeiten')),
        quickEntryForm({
          focusKey: `cat-${category.id}`,
          notePlaceholder: 'Notiz, z. B. Billa Wocheneinkauf',
          dateDefault: defaultDate(),
          dateRange: range,
          onSave: (data) => addExpense(category.id, data, { refocus: true }),
        }),
        el('div', { class: 'hist-list' },
          rows.length ? rows : el('p', { class: 'hist-empty', text: 'Noch keine Ausgaben in diesem Monat.' })),
      ];
    },
  });

  return el('div', { class: `card budget-cat${isOpen ? ' open' : ''}`, 'data-id': category.id }, head, list);
}

function renderBudget() {
  const key = budgetKey();
  const month = budgetMonth(key);
  const monthName = monthFormat.format(new Date(state.year, state.month, 1));

  // Monat vor dem ersten Budget: nichts automatisch anlegen, nur anbieten
  const hasMonth = !!month;
  $('#budget-empty').hidden = hasMonth;
  for (const id of ['#budget-summary', '#add-expense-btn', '#budget-categories', '#add-category-btn']) $(id).hidden = !hasMonth;
  if (!hasMonth) {
    $('#budget-empty').replaceChildren(el('div', { class: 'card' },
      emptyState(`Kein Budget für ${monthName}`, 'Für diesen Monat wurde noch kein Budget angelegt.'),
      el('button', {
        type: 'button', class: 'btn primary',
        onclick: () => { ensureBudgetMonth(key); saveBudgetAndRender(); toast('Budget angelegt'); },
      }, 'Budget für diesen Monat anlegen')));
    return;
  }

  // Summen
  const spentBy = new Map();
  for (const x of month.expenses) spentBy.set(x.categoryId, (spentBy.get(x.categoryId) || 0) + x.amount);
  const total = month.categories.reduce((s, c) => s + c.budget, 0);
  const spent = month.expenses.reduce((s, x) => s + x.amount, 0);
  const left = total - spent;
  const status = budgetStatus(spent, total);

  const leftEl = $('#budget-left');
  leftEl.textContent = signedEuro(left);
  leftEl.className = `balance budget-left ${status}`;
  $('#budget-total').textContent = formatEuro(total);
  $('#budget-spent').textContent = formatEuro(spent);
  $('#budget-pct').textContent = total > 0 ? percentFormat.format(spent / total) : '–';
  $('#budget-bar-wrap').replaceChildren(progressBar(spent, total, 'big'));

  const warning = $('#budget-warning');
  warning.hidden = left >= 0;
  if (left < 0) warning.textContent = `Achtung: Gesamtbudget um ${formatEuro(-left)} überschritten.`;

  const note = $('#budget-note');
  note.hidden = !month.virtual;
  if (month.virtual) {
    note.textContent = month.source
      ? `Kategorien und Budgets aus ${monthFormat.format(parseDateString(`${month.source}-01`))} übernommen.`
      : 'Vorschlag zum Start – passe Kategorien und Budgets einfach an.';
  }

  // Kategorien
  const cards = month.categories.map((c) =>
    budgetCategoryCard(c, month.expenses.filter((x) => x.categoryId === c.id), key));
  if (state.editingCategory === 'new') cards.push(el('div', { class: 'card budget-cat' }, categoryForm(null)));
  if (cards.length === 0) cards.push(el('div', { class: 'card' }, emptyState('Keine Kategorien', 'Leg unten eine Kategorie an, z. B. „Einkauf“.')));
  $('#budget-categories').replaceChildren(...cards);
  $('#add-category-btn').hidden = state.editingCategory === 'new';
}

/* ---------- Großer Dialog "Ausgabe hinzufügen" ---------- */
const expenseDialog = $('#expense-editor');
const expenseForm = $('#expense-form');

function openExpenseDialog() {
  const key = budgetKey();
  const month = budgetMonth(key) || { categories: monthTemplate(key).categories };
  if (month.categories.length === 0) {
    alert('Lege zuerst eine Kategorie an.');
    return;
  }
  expenseForm.reset();
  $('#expense-error').hidden = true;
  $('#expense-month').textContent = monthFormat.format(new Date(state.year, state.month, 1));

  $('#expense-category-grid').replaceChildren(...month.categories.map((c, i) =>
    el('label', {},
      el('input', { type: 'radio', name: 'expenseCategory', value: c.id, checked: i === 0 }),
      // ​ = unsichtbare Umbruchstelle nach "/", damit lange Namen sauber umbrechen
      el('span', { text: c.name.replace(/\//g, '/​') }))));

  const range = monthRange(key);
  const dateInput = $('#expense-date');
  dateInput.min = range.min;
  dateInput.max = range.max;
  dateInput.value = defaultDate();

  // Optional: von welchem Vermögenswert abziehen?
  const assets = state.accounts.filter((a) => a.kind === 'asset').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  $('#expense-account').replaceChildren(
    el('option', { value: '' }, 'Nicht abziehen'),
    ...assets.map((a) => el('option', { value: a.id }, `${a.name} (${signedEuro(accountTotal(a))})`)));
  $('#expense-account-field').hidden = assets.length === 0;

  expenseDialog.showModal();
  expenseDialog.scrollTop = 0;
  $('#expense-amount').focus();
}

function submitExpenseDialog(event) {
  event.preventDefault();
  const error = $('#expense-error');
  const showError = (message) => { error.textContent = message; error.hidden = false; };
  const amount = parseAmount($('#expense-amount').value);
  if (!Number.isFinite(amount) || amount <= 0) {
    showError('Bitte einen gültigen Betrag eingeben, z. B. 85 oder 12,50.');
    $('#expense-amount').focus();
    return;
  }
  const range = monthRange(budgetKey());
  const date = $('#expense-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showError('Bitte ein Datum auswählen.'); return; }
  if (date < range.min || date > range.max) { showError(range.message); return; }
  const categoryId = expenseForm.elements.expenseCategory.value;
  if (!categoryId) { showError('Bitte eine Kategorie wählen.'); return; }
  const note = $('#expense-note').value.trim().slice(0, 200);
  const accountId = $('#expense-account').value || null;
  expenseDialog.close();
  addExpense(categoryId, { date, amount, note }, { accountId });
}

/* ---------- Backup / Einstellungen ---------- */
function renderSettings() {
  const n = state.entries.length;
  const k = state.accounts.length;
  const b = Object.keys(state.budget).length;
  const bytes = new Blob([STORAGE_KEY, ACCOUNTS_KEY, BUDGET_KEY].map((key) => localStorage.getItem(key) || '')).size;
  $('#data-info').textContent = `${n} ${n === 1 ? 'Eintrag' : 'Einträge'}, ${k} Vermögensposten und ${b} Budget-${b === 1 ? 'Monat' : 'Monate'} gespeichert (${(bytes / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB).`;
  $('#clear-btn').hidden = n === 0 && k === 0 && b === 0;
  $('#app-version').textContent = APP_VERSION;

  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  $('#install-hint').hidden = standalone;
}

async function exportData() {
  const data = {
    app: 'finanzen-pwa',
    version: 3,
    exportedAt: new Date().toISOString(),
    entries: [...state.entries].sort(byNewest),
    accounts: state.accounts,
    budget: state.budget,
  };
  const json = JSON.stringify(data, null, 2);
  const fileName = `finanzen-backup-${todayString()}.json`;
  const file = new File([json], fileName, { type: 'application/json' });

  // Auf dem iPhone: Teilen-Menü öffnen (dort "In Dateien sichern" wählen)
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Finanzen-Backup' });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // Nutzer hat abgebrochen
    }
  }
  // Sonst: normaler Download
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Backup erstellt');
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    // Alte Backups (Version 1) enthalten nur "entries", neue auch "accounts".
    const entryList = Array.isArray(data) ? data : data && data.entries;
    const accountList = data && !Array.isArray(data) ? data.accounts : null;
    const budgetData = data && !Array.isArray(data) && data.budget && typeof data.budget === 'object' ? data.budget : null;
    if (!Array.isArray(entryList) && !Array.isArray(accountList) && !budgetData) throw new Error('Kein gültiges Backup');
    const importedEntries = (entryList || []).map(sanitizeEntry).filter(Boolean);
    const importedAccounts = (accountList || []).map(sanitizeAccount).filter(Boolean);
    const importedBudget = budgetData ? sanitizeBudget(budgetData) : {};
    const budgetMonths = Object.keys(importedBudget).length;
    if (importedEntries.length === 0 && importedAccounts.length === 0 && budgetMonths === 0) {
      alert('In der Datei wurden keine gültigen Daten gefunden.');
      return;
    }

    // Zusammenführen: gleiche ID = gleicher Eintrag, wird nicht doppelt angelegt
    const merge = (current, incoming) => {
      const byId = new Map(current.map((x) => [x.id, x]));
      let added = 0;
      for (const x of incoming) {
        if (!byId.has(x.id)) added++;
        byId.set(x.id, x);
      }
      return { list: [...byId.values()], added };
    };
    const entries = merge(state.entries, importedEntries);
    const accounts = merge(state.accounts, importedAccounts);

    // Budget: Monat für Monat zusammenführen (Kategorien und Ausgaben nach ID)
    const budget = { ...state.budget };
    for (const [key, month] of Object.entries(importedBudget)) {
      const current = budget[key];
      budget[key] = current
        ? { categories: merge(current.categories, month.categories).list, expenses: merge(current.expenses, month.expenses).list }
        : month;
    }

    const question = `In der Datei gefunden: ${importedEntries.length} Einträge (${entries.added} neu), `
      + `${importedAccounts.length} Vermögensposten (${accounts.added} neu) und ${budgetMonths} Budget-Monate. Jetzt importieren?`;
    if (!confirm(question)) return;
    state.entries = entries.list;
    state.accounts = accounts.list;
    state.budget = budget;
    if (saveEntries() && saveAccounts() && saveBudget()) toast('Backup importiert');
    render();
  } catch (err) {
    console.error(err);
    alert('Die Datei konnte nicht gelesen werden. Ist es ein Backup dieser App (JSON)?');
  }
}

function clearAll() {
  const n = state.entries.length;
  const k = state.accounts.length;
  if (!confirm(`Wirklich alle ${n} Einträge, ${k} Vermögensposten und das komplette Budget löschen? Das kann nicht rückgängig gemacht werden. Mach vorher am besten ein Backup.`)) return;
  state.entries = [];
  state.accounts = [];
  state.budget = {};
  saveEntries();
  saveAccounts();
  saveBudget();
  toast('Alle Daten gelöscht');
  render();
}

/* =========================================================
   Formular: Eintrag hinzufügen / bearbeiten
   ========================================================= */
const dialog = $('#editor');
const form = $('#entry-form');

function selectedType() {
  return form.elements.type.value;
}

function renderCategoryPicker(type, selected) {
  const cats = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const chosen = cats.includes(selected) ? selected : cats[0];
  $('#category-grid').replaceChildren(...cats.map((name) =>
    el('label', {},
      el('input', { type: 'radio', name: 'category', value: name, checked: name === chosen }),
      el('span', {}, el('b', { 'aria-hidden': 'true' }, CATEGORIES[name].icon), name))));
}

function defaultDate() {
  // Im aktuellen Monat: heute. Beim Zurückblättern: der 1. des gewählten Monats.
  return isCurrentMonth() ? todayString() : toDateString(new Date(state.year, state.month, 1));
}

function openEditor(id) {
  const entry = id ? state.entries.find((e) => e.id === id) : null;
  state.editingId = entry ? entry.id : null;
  form.reset();
  $('#editor-title').textContent = entry ? 'Eintrag bearbeiten' : 'Neuer Eintrag';
  const type = entry ? entry.type : 'expense';
  form.elements.type.value = type;
  renderCategoryPicker(type, entry ? entry.category : null);
  $('#amount').value = entry ? amountToInput(entry.amount) : '';
  $('#date').value = entry ? entry.date : defaultDate();
  $('#note').value = entry ? entry.note : '';
  $('#delete-btn').hidden = !entry;
  $('#form-error').hidden = true;
  dialog.showModal();
  dialog.scrollTop = 0;
  if (!entry) $('#amount').focus();
}

function closeEditor() {
  dialog.close();
  state.editingId = null;
}

function showFormError(message) {
  const box = $('#form-error');
  box.textContent = message;
  box.hidden = false;
}

function submitEntry(event) {
  event.preventDefault();
  const amount = parseAmount($('#amount').value);
  if (!Number.isFinite(amount) || amount <= 0) {
    showFormError('Bitte einen gültigen Betrag eingeben, z. B. 12,50.');
    $('#amount').focus();
    return;
  }
  const date = $('#date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    showFormError('Bitte ein Datum auswählen.');
    return;
  }
  const type = selectedType();
  const category = form.elements.category.value;
  const note = $('#note').value.trim().slice(0, 200);

  if (state.editingId) {
    const entry = state.entries.find((e) => e.id === state.editingId);
    Object.assign(entry, { type, amount, category, date, note });
  } else {
    state.entries.push({ id: newId(), type, amount, category, date, note, createdAt: Date.now() });
  }
  if (!saveEntries()) return;

  // Zum Monat des Eintrags springen, damit man ihn gleich sieht
  const d = parseDateString(date);
  state.year = d.getFullYear();
  state.month = d.getMonth();

  const wasEditing = !!state.editingId;
  closeEditor();
  toast(wasEditing ? 'Änderung gespeichert' : 'Eintrag gespeichert');
  render();
}

function deleteEntry() {
  if (!state.editingId) return;
  if (!confirm('Diesen Eintrag wirklich löschen?')) return;
  state.entries = state.entries.filter((e) => e.id !== state.editingId);
  saveEntries();
  closeEditor();
  toast('Eintrag gelöscht');
  render();
}

/* =========================================================
   Formular: Vermögenswert / Schuld hinzufügen oder bearbeiten
   ========================================================= */
const accountDialog = $('#account-editor');
const accountForm = $('#account-form');

function selectedKind() {
  return accountForm.elements.kind.value;
}

function renderAccountTypePicker(kind, selected) {
  const types = Object.keys(ACCOUNT_TYPES[kind]);
  const chosen = types.includes(selected) ? selected : types[0];
  $('#account-type-grid').replaceChildren(...types.map((name) =>
    el('label', {},
      el('input', { type: 'radio', name: 'accountType', value: name, checked: name === chosen }),
      el('span', {}, el('b', { 'aria-hidden': 'true' }, ACCOUNT_TYPES[kind][name]), name))));
}

function updateAccountTitle() {
  const isNew = !state.editingAccountId;
  const isAsset = selectedKind() === 'asset';
  $('#account-editor-title').textContent = isNew
    ? (isAsset ? 'Neuer Vermögenswert' : 'Neue Schuld')
    : (isAsset ? 'Vermögenswert bearbeiten' : 'Schuld bearbeiten');
}

function openAccountEditor(id, kind = 'asset') {
  const account = id ? state.accounts.find((a) => a.id === id) : null;
  state.editingAccountId = account ? account.id : null;
  accountForm.reset();
  const k = account ? account.kind : kind;
  accountForm.elements.kind.value = k;
  renderAccountTypePicker(k, account ? account.type : null);
  $('#account-name').value = account ? account.name : '';
  $('#account-amount').value = account ? amountToInput(account.startAmount) : '';
  // Bei Posten mit Verlauf ist das Feld der Startbetrag – der aktuelle Stand steht darunter
  const hasHistory = account && account.history.length > 0;
  $('#account-amount-label').textContent = hasHistory ? 'Startbetrag in €' : 'Betrag in €';
  const hint = $('#account-amount-hint');
  hint.hidden = !hasHistory;
  if (hasHistory) {
    hint.textContent = `Aktueller Stand mit Verlauf: ${signedEuro(accountTotal(account))}. `
      + 'Änderungen trägst du am besten im Verlauf unter dem Posten ein.';
  }
  $('#account-delete-btn').hidden = !account;
  $('#account-error').hidden = true;
  updateAccountTitle();
  accountDialog.showModal();
  accountDialog.scrollTop = 0;
  if (!account) $('#account-name').focus();
}

function closeAccountEditor() {
  accountDialog.close();
  state.editingAccountId = null;
}

function submitAccount(event) {
  event.preventDefault();
  const errorBox = $('#account-error');
  const amount = parseAmount($('#account-amount').value);
  if (!Number.isFinite(amount) || amount < 0) {
    errorBox.textContent = 'Bitte einen gültigen Betrag eingeben, z. B. 500 oder 99,90.';
    errorBox.hidden = false;
    $('#account-amount').focus();
    return;
  }
  const kind = selectedKind();
  const type = accountForm.elements.accountType.value;
  const name = $('#account-name').value.trim().slice(0, 60) || type;
  const updatedAt = Date.now();

  const wasEditing = !!state.editingAccountId;
  if (wasEditing) {
    const account = state.accounts.find((a) => a.id === state.editingAccountId);
    // Der Verlauf bleibt erhalten, nur der Startbetrag ändert sich
    Object.assign(account, { kind, name, startAmount: amount, type, updatedAt });
  } else {
    state.accounts.push({ id: newId(), kind, name, startAmount: amount, history: [], type, updatedAt });
  }
  if (!saveAccounts()) return;
  closeAccountEditor();
  toast(wasEditing ? 'Änderung gespeichert' : 'Gespeichert');
  render();
}

function deleteAccount() {
  if (!state.editingAccountId) return;
  const account = state.accounts.find((a) => a.id === state.editingAccountId);
  if (!confirm(`„${account.name}“ wirklich löschen?`)) return;
  state.accounts = state.accounts.filter((a) => a.id !== state.editingAccountId);
  saveAccounts();
  closeAccountEditor();
  toast('Gelöscht');
  render();
}

/* ---------- Kurze Meldung unten ---------- */
let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* =========================================================
   Ereignisse verbinden
   ========================================================= */
function changeMonth(delta) {
  const d = new Date(state.year, state.month + delta, 1);
  state.year = d.getFullYear();
  state.month = d.getMonth();
  state.editingExpense = null;
  state.editingCategory = null;
  render();
}

$('#month-prev').addEventListener('click', () => changeMonth(-1));
$('#month-next').addEventListener('click', () => changeMonth(1));
$('#month-label').addEventListener('click', () => {
  const t = new Date();
  state.year = t.getFullYear();
  state.month = t.getMonth();
  render();
});

document.querySelectorAll('.tabbar button').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.view = btn.dataset.view;
    render();
    window.scrollTo(0, 0);
  });
});

document.querySelectorAll('#view-list .segmented button').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.listFilter = btn.dataset.filter;
    renderList();
  });
});
$('#all-months').addEventListener('change', (e) => {
  state.listAllMonths = e.target.checked;
  render();
});

// Der "+"-Knopf: in der Vermögen-Ansicht neuer Vermögenswert, sonst neuer Eintrag
$('#add-btn').addEventListener('click', () => {
  if (state.view === 'wealth') openAccountEditor(null, 'asset');
  else if (state.view === 'budget') openExpenseDialog();
  else openEditor(null);
});

// Budget
$('#add-expense-btn').addEventListener('click', openExpenseDialog);
$('#add-category-btn').addEventListener('click', () => {
  state.editingCategory = 'new';
  state.editingExpense = null;
  renderBudget();
  focusEntryInput('cat-name');
});
$('#expense-cancel-btn').addEventListener('click', () => expenseDialog.close());
expenseForm.addEventListener('submit', submitExpenseDialog);
expenseDialog.addEventListener('click', (e) => { if (e.target === expenseDialog) expenseDialog.close(); });
$('#add-asset').addEventListener('click', () => openAccountEditor(null, 'asset'));
$('#add-liability').addEventListener('click', () => openAccountEditor(null, 'liability'));
$('#account-cancel-btn').addEventListener('click', closeAccountEditor);
$('#account-delete-btn').addEventListener('click', deleteAccount);
accountForm.addEventListener('submit', submitAccount);
accountForm.querySelectorAll('input[name="kind"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    const current = accountForm.elements.accountType ? accountForm.elements.accountType.value : null;
    renderAccountTypePicker(selectedKind(), current);
    updateAccountTitle();
  });
});
accountDialog.addEventListener('click', (e) => { if (e.target === accountDialog) closeAccountEditor(); });
$('#cancel-btn').addEventListener('click', closeEditor);
$('#delete-btn').addEventListener('click', deleteEntry);
form.addEventListener('submit', submitEntry);
form.querySelectorAll('input[name="type"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    const current = form.elements.category ? form.elements.category.value : null;
    renderCategoryPicker(selectedType(), current);
  });
});
// Antippen des abgedunkelten Hintergrunds schließt das Formular
dialog.addEventListener('click', (e) => { if (e.target === dialog) closeEditor(); });

$('#export-btn').addEventListener('click', exportData);
$('#import-file').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) importData(file);
  e.target.value = ''; // dieselbe Datei später erneut wählbar
});
$('#clear-btn').addEventListener('click', clearAll);

// Vermögen: "Verteilung" auf- und zuklappen
$('#dist-toggle').addEventListener('click', () => {
  const legend = $('#wealth-legend');
  legend.hidden = !legend.hidden;
  $('#dist-toggle').setAttribute('aria-expanded', String(!legend.hidden));
});

// Falls die App in einem zweiten Tab geändert wurde
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) { state.entries = loadEntries(); render(); }
  if (e.key === ACCOUNTS_KEY) { state.accounts = loadAccounts(); render(); }
  if (e.key === BUDGET_KEY) { state.budget = loadBudget(); render(); }
});

/* ---------- Start ---------- */
migrateAccounts();
render();

// Browser bitten, die Daten nicht automatisch zu löschen
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

// Service Worker registrieren → App funktioniert offline
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service Worker nicht registriert', err));
  });
}
