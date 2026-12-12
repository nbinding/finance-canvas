// Bank statements: read a CSV or OFX/QFX export, then find the regular payments and income in it.
// Everything happens in the browser; the file never leaves the device. Pure functions, tested in Node.

import { addDays, addMonths, daysBetween } from './engine.js';

// ---------- reading ----------
/** Split CSV text into rows, handling quotes, commas inside quotes and CRLF line endings. */
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  const first = s.split('\n')[0], count = ch => first.split(ch).length - 1;
  // Commas, or semicolons (some European exports), or tabs (pasted from a spreadsheet).
  const delim = [';', '\t'].find(ch => count(ch) > count(',')) || ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim())) rows.push(row);
  return rows;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** Dates as UK banks write them: 05/12/2026, 05-12-26, 2026-12-05, 05 Dec 2026, 5 December 2026, 20261205. */
export function parseDate(v) {
  const s = String(v || '').trim();
  let m;
  const pad = n => String(n).padStart(2, '0');
  const ok = (y, mo, d) => (y > 1990 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(mo)}-${pad(d)}` : null);
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ok(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})/))) return ok(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) return ok(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{2,4})/))) return ok(+m[3] < 100 ? 2000 + +m[3] : +m[3], MONTHS[m[2].toLowerCase().slice(0, 4)] || MONTHS[m[2].toLowerCase().slice(0, 3)], +m[1]);
  return null;
}

const money = v => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^[-−–]/.test(s) || /\bDR\b/i.test(s);
  const n = Number(s.replace(/[£$€,\s()]|CR|DR/gi, '').replace(/^[-−–+]/, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
};

const find = (headers, patterns) => headers.findIndex(h => patterns.some(p => p.test(h)));

/**
 * Turn CSV rows into transactions. Finds the header row and the date, description, amount (or paid in / paid out)
 * and balance columns by name, which covers the exports of most UK banks.
 * Returns { transactions: [{ date, description, amount }], balance: { amount, date } | null }. Out is negative.
 */
export function readCSV(text) {
  const rows = parseCSV(text);
  const hi = rows.findIndex(r => r.some(c => /date/i.test(c)) && r.some(c => /amount|paid|debit|credit|money|value|out|in\b/i.test(c)));
  if (hi < 0) throw new Error('We couldn’t find the columns in this file. It needs a date and an amount (or money in and money out).');
  const h = rows[hi].map(c => c.trim().toLowerCase());
  const col = {
    date: find(h, [/^(transaction |posting |value )?date$/, /date/]),
    desc: find(h, [/description|narrative|details|reference|memo|transaction$/]),
    merchant: find(h, [/merchant|payee|counter ?party|^name$|^shop$|^company$/]),
    category: find(h, [/^category$|categor|^bill$|attached to|^tag|^what (it|was) (is|it)/]),
    amount: find(h, [/^amount|^value$|amount \(/]),
    out: find(h, [/paid out|money out|debit|withdraw|spent|^out$/]),
    in: find(h, [/paid in|money in|credit|deposit|received|^in$/]),
    balance: find(h, [/balance/]),
  };
  if (col.desc < 0 && col.merchant >= 0) { col.desc = col.merchant; }
  if (col.date < 0 || (col.amount < 0 && col.out < 0 && col.in < 0)) throw new Error('We couldn’t find the columns in this file. It needs a date and an amount (or money in and money out).');
  const transactions = [];
  let balance = null;
  for (const r of rows.slice(hi + 1)) {
    const date = parseDate(r[col.date]);
    if (!date) continue;
    let amount = col.amount >= 0 ? money(r[col.amount]) : null;
    if (amount == null) amount = (money(r[col.in]) || 0) - Math.abs(money(r[col.out]) || 0);
    if (!amount) continue;
    const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
    const merchant = col.merchant >= 0 ? clean(r[col.merchant]) : '', detail = clean(r[col.desc]);
    const category = col.category >= 0 ? clean(r[col.category]) : '';
    const tx = { date, description: merchant || detail || 'Unknown', amount: Math.round(amount * 100) / 100 };
    if (merchant && detail && detail !== merchant) tx.detail = detail;
    if (category) tx.category = category.slice(0, 80);
    transactions.push(tx);
    const b = col.balance >= 0 ? money(r[col.balance]) : null;
    if (b != null && (!balance || date >= balance.date)) balance = { amount: b, date };
  }
  if (!transactions.length) throw new Error('There were no transactions we could read in this file.');
  // A simple spreadsheet often writes charges as positive amounts. If nothing is negative, read them as money going
  // out, except rows whose category says it's money in.
  if (col.amount >= 0 && transactions.every(t => t.amount > 0)) {
    for (const t of transactions) if (!INCOME_WORDS.test(t.category || '')) t.amount = -t.amount;
  }
  return { transactions, balance };
}
export const INCOME_WORDS = /\b(income|salary|wages|pay|paid in|money in|benefit|universal credit|child benefit|maintenance received|refund)\b/i;

/** OFX/QFX (the 'Money' or 'Quicken' download): one <STMTTRN> per transaction, plus <LEDGERBAL>. */
export function readOFX(text) {
  const tag = (block, name) => (block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i')) || [])[1]?.trim();
  const transactions = [];
  for (const block of String(text).split(/<STMTTRN>/i).slice(1)) {
    const date = parseDate(tag(block, 'DTPOSTED'));
    const amount = Number(tag(block, 'TRNAMT'));
    if (!date || !Number.isFinite(amount) || !amount) continue;
    const description = [tag(block, 'NAME'), tag(block, 'MEMO')].filter(Boolean)[0] || 'Unknown';
    transactions.push({ date, description: description.replace(/\s+/g, ' '), amount: Math.round(amount * 100) / 100 });
  }
  if (!transactions.length) throw new Error('There were no transactions we could read in this file.');
  const lb = String(text).split(/<LEDGERBAL>/i)[1];
  const balance = lb && Number.isFinite(Number(tag(lb, 'BALAMT'))) ? { amount: Number(tag(lb, 'BALAMT')), date: parseDate(tag(lb, 'DTASOF')) || transactions.map(t => t.date).sort().at(-1) } : null;
  return { transactions, balance };
}

const HEADER = ['Date', 'Merchant', 'Description', 'Amount', 'Category'];
const isAmount = v => /^\s*[-−–(+]?\s*[£$€]?\s*\d[\d,]*(\.\d+)?\)?\s*(CR|DR)?\s*$/i.test(String(v ?? ''));
/**
 * Rows typed or pasted in, one per line, with or without a header row. Without one, each line is read as
 * date, merchant[, description], amount[, category]: the first number after the date is the amount.
 * Returns { transactions, balance, rows, skipped: [line numbers we couldn't read], csv } so the caller can show progress.
 */
export function readPasted(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { transactions: [], balance: null, rows: 0, skipped: [], csv: '' };
  const hasHeader = rows[0].some(c => /date/i.test(c)) && !parseDate(rows[0][0]);
  if (hasHeader) {
    try { return { ...readCSV(text), rows: rows.length - 1, skipped: [], csv: text }; }
    catch { return { transactions: [], balance: null, rows: rows.length - 1, skipped: [], csv: text }; }
  }
  const out = [HEADER], skipped = [];
  rows.forEach((r, n) => {
    const cells = r.map(c => c.trim());
    const ai = cells.findIndex((c, i) => i > 0 && isAmount(c));
    if (!parseDate(cells[0]) || ai < 0) return skipped.push(n + 1);
    const between = cells.slice(1, ai);
    out.push([cells[0], between[0] || '', between.slice(1).join(' '), cells[ai], cells.slice(ai + 1).join(' ')]);
  });
  const q = s => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const csv = out.map(r => r.map(q).join(',')).join('\n');
  if (out.length < 2) return { transactions: [], balance: null, rows: rows.length, skipped, csv };
  try { return { ...readCSV(csv), rows: rows.length, skipped, csv }; }
  catch { return { transactions: [], balance: null, rows: rows.length, skipped, csv }; }
}

export function readStatement(text, name = '') {
  return /<OFX>|<STMTTRN>/i.test(text) || /\.(ofx|qfx)$/i.test(name) ? readOFX(text) : readCSV(text);
}

// ---------- finding regular payments ----------
/** A payee's name without card numbers, dates, references and the like, so repeat payments group together. */
export function payeeKey(description) {
  return String(description).toLowerCase()
    .replace(/\.(com|co\.uk|net|org)\b/g, ' ')
    .replace(/\b(card payment|contactless|direct debit|dd|standing order|so|faster payment|fpo|fpi|bgc|pos|visa|debit card|online|payment to|payment from|to|from|ref|on|cd)\b/g, ' ')
    .replace(/\d{2}[/-]\d{2}([/-]\d{2,4})?/g, ' ')
    .replace(/[*#]\w+/g, ' ')
    .replace(/\b\d+\b|\b\w*\d{3,}\w*\b/g, ' ') // numbers and references, but not names like O2
    .replace(/[^a-z0-9& ]/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .split(' ').slice(0, 3).join(' ');
}
const title = s => s.replace(/\b\w/g, c => c.toUpperCase()).replace(/\b(Uk|Ltd|Plc|Dd|Tv|Ee|Bt|Hmrc|Dwp|Tfl)\b/g, w => w.toUpperCase()).replace(/\bO2\b/i, 'O2');

// Short names (EE, O2, BT, TfL…) must be whole words, so 'netflix' isn't read as TfL.
const RULES = [
  [/rent|letting|landlord|mortgage|council|\bwater\b|severn|thames|anglian|united utilities|british gas|octopus|\bedf\b|e\.?on\b|\bovo\b|scottish power|\bsse\b|energy|solicitor|legal|child maintenance|tv licen/, 'must'],
  [/netflix|spotify|disney|\bprime\b|amazon|apple|itunes|youtube|now tv|audible|deliveroo|uber eats|just eat|playstation|xbox|steam/, 'nice'],
  [/\bgym\b|fitness|pure ?gym|david lloyd|nuffield|magazine|patreon/, 'cancel'],
  [/insur|aviva|admiral|direct line|\bo2\b|\bee\b|vodafone|\bthree\b|giffgaff|tesco mobile|\bsky\b|virgin|\bbt\b|broadband|plusnet|talktalk|nursery|childcare|\btfl\b|trainline|\brail\b|\bbus\b/, 'important'],
  [/tesco|sainsbury|asda|aldi|lidl|morrisons|waitrose|co ?op|iceland|m&s|marks|ocado|shell|esso|texaco|\bbp\b|petrol|fuel|boots|superdrug/, 'buffer'],
];
const guessTier = (key, income) => (income ? 'income' : (RULES.find(([re]) => re.test(key)) || [null, 'important'])[1]);
const nice = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

/**
 * Find regular payments and income: the same payee at a steady interval (weekly, fortnightly, four-weekly, monthly,
 * quarterly, yearly) at least twice, or everyday spending (supermarkets, fuel) as a weekly budget.
 * Returns proposal items: { ref, name, amount, frequency, tier, nextDate?, reason, confidence }.
 */
export function findRegular(transactions) {
  const groups = new Map();
  for (const t of transactions) {
    const key = payeeKey(t.description) || t.description.toLowerCase();
    const income = t.amount > 0;
    const k = (income ? 'in:' : 'out:') + key;
    if (!groups.has(k)) groups.set(k, { key, income, list: [] });
    groups.get(k).list.push(t);
  }
  const first = transactions.map(t => t.date).sort()[0], last = transactions.map(t => t.date).sort().at(-1);
  const spanDays = Math.max(7, daysBetween(first, last) + 1);
  const out = [];
  for (const { key, income, list } of groups.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const tier = guessTier(key, income);
    const name = title(key) || 'Unknown';
    const amounts = list.map(t => Math.abs(t.amount));
    // Everyday spending: a weekly budget from the average, rather than a payment on a date.
    if (tier === 'buffer' && list.length >= 3) {
      const weekly = Math.round(amounts.reduce((s, a) => s + a, 0) / (spanDays / 7));
      if (weekly >= 1) out.push({ ref: 'st:' + key, name, amount: weekly, frequency: 'weekly', tier: 'buffer', reason: `${list.length} payments over ${Math.round(spanDays / 7)} weeks, about £${weekly} a week`, confidence: 0.6 });
      continue;
    }
    if (list.length < 2) continue;
    const gaps = list.slice(1).map((t, i) => daysBetween(list[i].date, t.date)).filter(g => g > 0);
    if (!gaps.length) continue;
    const g = median(gaps);
    const freq = g >= 6 && g <= 8 ? 'weekly' : g >= 13 && g <= 15 ? 'fortnightly' : g >= 27 && g <= 28 && gaps.every(x => x === 28) ? 'four-weekly'
      : g >= 26 && g <= 33 ? 'monthly' : g >= 84 && g <= 96 ? 'quarterly' : g >= 350 && g <= 380 ? 'annual' : null;
    if (!freq) continue;
    if (freq === 'weekly' && list.length < 3) continue;
    const steady = gaps.filter(x => Math.abs(x - g) <= Math.max(3, g * 0.15)).length / gaps.length;
    if (steady < 0.6) continue;
    const recent = amounts.slice(-3), amount = Math.round(median(recent) * 100) / 100;
    const varies = Math.max(...recent) - Math.min(...recent) > amount * 0.1;
    const lastDate = list.at(-1).date;
    let nextDate = freq === 'monthly' ? addMonths(lastDate, 1) : freq === 'quarterly' ? addMonths(lastDate, 3) : freq === 'annual' ? addMonths(lastDate, 12)
      : addDays(lastDate, { weekly: 7, fortnightly: 14, 'four-weekly': 28 }[freq]);
    out.push({ ref: 'st:' + (income ? 'in:' : '') + key, name, amount, frequency: freq, tier, nextDate,
      reason: `${list.length} ${income ? 'payments in' : 'payments'} ${freq === 'monthly' ? 'about a month apart' : freq === 'four-weekly' ? 'every 4 weeks' : freq === 'annual' ? 'a year apart' : freq === 'quarterly' ? 'every 3 months' : freq === 'weekly' ? 'every week' : 'every 2 weeks'}${varies ? ', the amount varies' : ''}; last on ${nice(lastDate)}`,
      confidence: Math.min(0.95, 0.5 + list.length * 0.1 + (varies ? -0.1 : 0.1)) });
  }
  return out.sort((a, b) => (b.tier === 'income') - (a.tier === 'income') || b.amount - a.amount);
}
