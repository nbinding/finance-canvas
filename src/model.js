// Finance Canvas plan model: the JSON file format, defaults, cleaning of imported data and merging of assistant suggestions.
// Everything that comes from a file or an assistant is treated as untrusted data: clipped, typed and given known values only.

import { FREQUENCIES, HORIZONS } from './engine.js';

export const FORMAT = 'finance-canvas';
export const PROPOSAL_FORMAT = 'finance-canvas-proposal';
export const VERSION = 1;

export const TIERS = [
  { id: 'income', label: 'Money in', hint: 'Pay, benefits, maintenance you receive, anything that comes in.' },
  { id: 'must', label: 'Must pay', hint: 'Can’t stop: rent or mortgage, council tax, energy, solicitor and legal costs.' },
  { id: 'important', label: 'Important', hint: 'Strongly recommended bills: insurance, phone, childcare, travel to work.' },
  { id: 'nice', label: 'Nice to have', hint: 'Entertainment and extras you’d miss but could pause.' },
  { id: 'cancel', label: 'Could cancel', hint: 'Easy to stop and not worth much to you right now.' },
  { id: 'buffer', label: 'Budgets & buffers', hint: 'Food, fuel, kids’ costs and a cushion for the unexpected.' },
];
export const tierById = id => TIERS.find(t => t.id === id);

export const ACCOUNT_TYPES = {
  current: 'Current account', savings: 'Savings', cash: 'Cash or wallet',
  investment: 'Investments', pension: 'Pension', property: 'Property',
  credit: 'Credit card or credit line', loan: 'Loan', mortgage: 'Mortgage',
};
/** Debts are held as what's owed (a positive number). Investments, pensions and property count towards net worth, not money to spend. */
export const DEBT_TYPES = ['credit', 'loan', 'mortgage'];
export const SPENDABLE_TYPES = ['current', 'savings', 'cash'];
export const isDebt = a => DEBT_TYPES.includes(a?.type ?? a);
export const SOURCES = { manual: 'Typed in', import: 'From a statement', assistant: 'From your assistant', bank: 'From your bank', sample: 'Example' };
export const FRAME_KINDS = ['runway', 'tier', 'board', 'events', 'list', 'note', 'sticky'];

/** Quick-add presets: tap one to fill the form. */
export const PRESETS = [
  { name: 'Rent', tier: 'must', frequency: 'monthly' },
  { name: 'Mortgage', tier: 'must', frequency: 'monthly' },
  { name: 'Council tax', tier: 'must', frequency: 'monthly' },
  { name: 'Energy', tier: 'must', frequency: 'monthly' },
  { name: 'Water', tier: 'must', frequency: 'monthly' },
  { name: 'Solicitor fees', tier: 'must', frequency: 'monthly' },
  { name: 'Childcare / nursery', tier: 'important', frequency: 'monthly' },
  { name: 'Phone', tier: 'important', frequency: 'monthly' },
  { name: 'Broadband', tier: 'important', frequency: 'monthly' },
  { name: 'Insurance', tier: 'important', frequency: 'monthly' },
  { name: 'Food shop', tier: 'buffer', frequency: 'weekly' },
  { name: 'Fuel / travel', tier: 'buffer', frequency: 'weekly' },
  { name: 'Unexpected costs', tier: 'buffer', frequency: 'monthly' },
  { name: 'Streaming', tier: 'nice', frequency: 'monthly' },
  { name: 'Gym', tier: 'cancel', frequency: 'monthly' },
  { name: 'Pay', tier: 'income', frequency: 'monthly' },
  { name: 'Child maintenance', tier: 'income', frequency: 'monthly' },
  { name: 'Universal Credit', tier: 'income', frequency: 'monthly' },
  { name: 'Child Benefit', tier: 'income', frequency: 'four-weekly' },
];

export const uid = () => (globalThis.crypto?.randomUUID?.() || 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

// ---------- cleaning ----------
const str = (v, max = 120) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const text = (v, max = 2000) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, max);
const signed = v => { const n = Number(String(v ?? '').replace(/[£,\s]/g, '').replace(/^[−–]/, '-')); return Number.isFinite(n) ? Math.max(-1e9, Math.min(1e9, Math.round(n * 100) / 100)) : 0; };
const num = (v, max = 1e9) => { const n = Math.abs(Number(String(v ?? '').replace(/[£,\s]/g, ''))); return Number.isFinite(n) ? Math.min(max, Math.round(n * 100) / 100) : 0; };
const date = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) ? v : undefined);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const id = v => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : uid());
const coord = v => (Number.isFinite(Number(v)) ? Math.round(Math.max(-20000, Math.min(20000, Number(v)))) : 0);
const TIER_IDS = TIERS.map(t => t.id);
const STATUSES = ['proposed', 'confirmed', 'cancelled'];

export function cleanItem(raw = {}, defaults = {}) {
  const tierAliases = { mandatory: 'must', essential: 'must', recommended: 'important', discretionary: 'nice', entertainment: 'nice', 'get-rid-of': 'cancel', low: 'cancel', budget: 'buffer', buffers: 'buffer', in: 'income' };
  const tier = oneOf(tierAliases[raw.tier] || raw.tier, TIER_IDS, defaults.tier || 'important');
  return {
    id: id(raw.id),
    ref: raw.ref ? str(raw.ref, 80) : undefined,
    name: str(raw.name) || 'Untitled',
    amount: num(raw.amount),
    frequency: oneOf(raw.frequency, Object.keys(FREQUENCIES), 'monthly'),
    tier,
    status: oneOf(raw.status, STATUSES, defaults.status || 'confirmed'),
    source: oneOf(raw.source, Object.keys(SOURCES), defaults.source || 'manual'),
    nextDate: date(raw.nextDate),
    startDate: date(raw.startDate),
    endDate: date(raw.endDate),
    reason: raw.reason ? str(raw.reason, 300) : undefined,
    confidence: raw.confidence != null ? Math.max(0, Math.min(1, Number(raw.confidence) || 0)) : undefined,
    notes: raw.notes ? text(raw.notes) : undefined,
    // In Budgets & buffers: a buffer is a cushion for the unexpected; anything else there is a budget (planned spending).
    cushion: tier === 'buffer' ? (raw.cushion != null ? !!raw.cushion : /unexpected|buffer|emergenc|cushion|contingen|rainy/i.test(String(raw.name || ''))) : undefined,
    // What one payment is made of, e.g. an Apple bill = iCloud + Apple Music + an app subscription.
    parts: Array.isArray(raw.parts) && raw.parts.length
      ? raw.parts.slice(0, 50).map(pt => ({ id: id(pt?.id), name: str(pt?.name) || 'Part', amount: num(pt?.amount) }))
      : undefined,
  };
}

export const partsTotal = item => Math.round((item.parts || []).reduce((s, p) => s + p.amount, 0) * 100) / 100;

export function cleanAccount(raw = {}, defaults = {}) {
  return {
    id: id(raw.id),
    ref: raw.ref ? str(raw.ref, 80) : undefined,
    name: str(raw.name) || 'Account',
    type: oneOf(raw.type, Object.keys(ACCOUNT_TYPES), 'current'),
    // Cards and loans: what's owed, as a positive number. Other accounts can be negative (overdrawn).
    balance: DEBT_TYPES.includes(raw.type) ? num(raw.balance) : signed(raw.balance),
    liquid: raw.liquid !== false,
    countOwed: DEBT_TYPES.includes(raw.type) && raw.countOwed === true ? true : undefined,
    // A credit card or credit line can have a limit, to show what's still available.
    limit: raw.type === 'credit' && num(raw.limit) ? num(raw.limit) : undefined,
    asOf: date(raw.asOf),
    status: oneOf(raw.status, STATUSES, defaults.status || 'confirmed'),
    source: oneOf(raw.source, Object.keys(SOURCES), defaults.source || 'manual'),
  };
}

export function cleanEvent(raw = {}, defaults = {}) {
  return {
    id: id(raw.id),
    ref: raw.ref ? str(raw.ref, 80) : undefined,
    name: str(raw.name) || 'Event',
    date: date(raw.date) || new Date().toISOString().slice(0, 10),
    amount: num(raw.amount),
    direction: raw.direction === 'in' ? 'in' : 'out',
    status: oneOf(raw.status, STATUSES, defaults.status || 'confirmed'),
    source: oneOf(raw.source, Object.keys(SOURCES), defaults.source || 'manual'),
    notes: raw.notes ? text(raw.notes) : undefined,
  };
}

export function cleanFrame(raw = {}, order = 0) {
  const kind = oneOf(raw.kind, FRAME_KINDS, 'list');
  const frame = { id: id(raw.id), kind, title: str(raw.title, 80), order: Number.isFinite(raw.order) ? raw.order : order, collapsed: !!raw.collapsed, hidden: !!raw.hidden };
  if (kind === 'tier') frame.tier = oneOf(raw.tier, TIER_IDS, 'must');
  // On Months, columns can run payday to payday: `monthCycle` is the id of the income item whose paydays split them.
  // (Weeks are always Monday to Sunday; an old `cycle` setting for Weeks is dropped.)
  if (kind === 'board') { frame.horizon = oneOf(raw.horizon, Object.keys(HORIZONS), 'now'); frame.showAll = !!raw.showAll; if (typeof raw.monthCycle === 'string' && /^[\w-]{1,64}$/.test(raw.monthCycle)) frame.monthCycle = raw.monthCycle; }
  if (kind === 'tier' || kind === 'list' || kind === 'events') frame.orientation = raw.orientation === 'horizontal' ? 'horizontal' : raw.orientation === 'vertical' ? 'vertical' : (kind === 'events' ? 'horizontal' : 'vertical');
  if (kind === 'list') frame.members = Array.isArray(raw.members) ? raw.members.filter(m => typeof m === 'string').slice(0, 500) : [];
  if (kind === 'note' || kind === 'sticky') frame.body = text(raw.body, kind === 'sticky' ? 1000 : 5000);
  return frame;
}

/** Transactions from a statement, with how each was sorted (see spending.js). Kept on this device only. */
const SORT_KINDS = ['bill', 'budget', 'unplanned', 'income', 'skip'];
export function cleanTransactions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-5000).map(t => {
    const d = date(t?.date); if (!d) return null;
    const amount = Number(t.amount);
    if (!Number.isFinite(amount) || !amount) return null;
    const s = t.sort && SORT_KINDS.includes(t.sort.kind) ? { kind: t.sort.kind, ...(typeof t.sort.itemId === 'string' && /^[\w-]{1,64}$/.test(t.sort.itemId) ? { itemId: t.sort.itemId } : {}), ...(t.sort.auto ? { auto: true } : {}) } : null;
    return { id: id(t.id), date: d, description: str(t.description, 140) || 'Unknown', amount: Math.round(Math.max(-1e9, Math.min(1e9, amount)) * 100) / 100, sort: s };
  }).filter(Boolean);
}
function cleanRules(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw).slice(0, 2000)) if (k.length <= 80 && v && SORT_KINDS.includes(v.kind)) out[str(k, 80)] = { kind: v.kind, ...(typeof v.itemId === 'string' && /^[\w-]{1,64}$/.test(v.itemId) ? { itemId: v.itemId } : {}) };
  return out;
}

/** One-off changes to single payments: { itemId: { 'YYYY-MM-DD' (date it was due): { status, amount, date } } }. */
export function cleanOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [itemId, byDate] of Object.entries(raw).slice(0, 2000)) {
    if (!/^[\w-]{1,64}$/.test(itemId) || !byDate || typeof byDate !== 'object') continue;
    for (const [d, o] of Object.entries(byDate).slice(0, 400)) {
      // A date (one payment) or a month (YYYY-MM: an undated bill already paid or skipped that month).
      const isMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(d);
      if ((!date(d) && !isMonth) || !o || typeof o !== 'object') continue;
      if (isMonth) { if (o.status === 'paid' || o.status === 'skipped') (out[itemId] ||= {})[d] = { status: o.status }; continue; }
      const c = {};
      if (o.status === 'paid' || o.status === 'skipped') c.status = o.status;
      if (o.amount != null && o.amount !== '') c.amount = num(o.amount);
      if (date(o.date) && o.date !== d) c.date = o.date;
      if (Object.keys(c).length) (out[itemId] ||= {})[d] = c;
    }
  }
  return out;
}

function cleanLayouts(raw = {}, frameIds) {
  const out = {};
  for (const cls of ['ultrawide', 'desktop']) {
    const src = raw?.[cls];
    if (!src || typeof src !== 'object') continue;
    out[cls] = {};
    for (const [fid, p] of Object.entries(src)) {
      if (!frameIds.has(fid) || !p) continue;
      out[cls][fid] = { x: coord(p.x), y: coord(p.y), w: Math.max(200, coord(p.w)), h: Math.max(120, coord(p.h)) };
      if (p.minH) out[cls][fid].minH = Math.max(120, coord(p.minH));
    }
  }
  return out;
}

// ---------- plans ----------
/**
 * New plans open on the Weeks: the 13-week board first and full width, then money and accounts, then what's coming up.
 * Tier lists exist but start hidden; their rows on the board (and the row drawers) do the same job with dates.
 */
export function defaultFrames() {
  const f = (kind, extra = {}) => ({ id: uid(), kind, title: '', collapsed: false, hidden: false, ...extra });
  const frames = [
    f('board', { horizon: 'now' }),
    f('runway', { title: 'Money and accounts' }),
    f('events', { title: 'Coming up', orientation: 'horizontal' }),
    ...['must', 'important', 'nice', 'cancel', 'buffer', 'income'].map(t => f('tier', { tier: t, orientation: 'vertical', hidden: true })),
  ];
  return frames.map((fr, i) => ({ ...fr, order: i }));
}

export function createPlan(name = 'My plan') {
  const now = new Date().toISOString();
  return { format: FORMAT, version: VERSION, meta: { name, createdAt: now, updatedAt: now }, settings: { inflation: 0.025 }, accounts: [], items: [], events: [], overrides: {}, transactions: [], sortRules: {}, checkpoints: [], frames: defaultFrames(), layouts: {} };
}

/** Turn any parsed JSON into a valid plan, or throw a message a person can act on. */
export function normalisePlan(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('This file doesn’t contain a plan.');
  if (raw.format !== FORMAT) throw new Error('This isn’t a Finance Canvas plan file.');
  if (raw.version > VERSION) throw new Error('This plan was saved by a newer version. Refresh the page and try again.');
  let frames = (Array.isArray(raw.frames) && raw.frames.length ? raw.frames : defaultFrames()).slice(0, 200).map(cleanFrame);
  // Older plans had a separate 12-month board beside the 13-week one; one board now zooms between them. Drop that
  // leftover (only while it's still the old default), and let default board titles follow the zoom.
  const OLD_TITLES = ['The next 13 weeks', 'The next 12 months'];
  for (const f of frames) if (f.kind === 'board' && OLD_TITLES.includes(f.title)) f.title = '';
  const weeks = frames.find(f => f.kind === 'board' && f.horizon === 'now');
  if (weeks) frames = frames.filter(f => !(f.kind === 'board' && f !== weeks && f.horizon === 'year' && !f.title && !f.monthCycle));
  frames.sort((a, b) => a.order - b.order).forEach((f, i) => { f.order = i; });
  return {
    format: FORMAT, version: VERSION,
    meta: { name: str(raw.meta?.name) || 'My plan', createdAt: str(raw.meta?.createdAt, 40), updatedAt: str(raw.meta?.updatedAt, 40) },
    settings: { inflation: Math.min(0.2, Math.max(0, Number(raw.settings?.inflation ?? 0.025) || 0)), second: raw.settings?.second === 'budgets' ? 'budgets' : 'all' },
    accounts: (raw.accounts || []).slice(0, 100).map(a => cleanAccount(a)),
    items: (raw.items || []).slice(0, 2000).map(i => cleanItem(i)),
    events: (raw.events || []).slice(0, 500).map(e => cleanEvent(e)),
    overrides: cleanOverrides(raw.overrides),
    transactions: cleanTransactions(raw.transactions),
    checkpoints: (Array.isArray(raw.checkpoints) ? raw.checkpoints : []).slice(-500).map(c => (date(c?.date) && Number.isFinite(Number(c.amount)) ? { date: c.date, amount: signed(c.amount) } : null)).filter(Boolean),
    sortRules: cleanRules(raw.sortRules),
    frames,
    layouts: cleanLayouts(raw.layouts, new Set(frames.map(f => f.id))),
  };
}

/** What kind of JSON is this? 'plan', 'proposal', or throws. */
export function detect(raw) {
  if (raw?.format === FORMAT) return 'plan';
  if (raw?.format === PROPOSAL_FORMAT || (raw && typeof raw === 'object' && (Array.isArray(raw.items) || Array.isArray(raw.accounts)))) return 'proposal';
  throw new Error('That doesn’t look like a plan or a set of suggestions.');
}

const sameItem = (a, b) => (a.ref && b.ref && a.ref === b.ref) ||
  (a.name.toLowerCase() === b.name.toLowerCase() && Math.abs(a.amount - b.amount) < 0.01 && a.frequency === b.frequency);

/**
 * Merge an assistant's suggestions into a plan. New things arrive as "proposed" and never overwrite confirmed numbers.
 * Returns { plan, added, updated, skipped }.
 */
export function mergeProposal(plan, raw, { source = 'assistant' } = {}) {
  const next = structuredClone(plan);
  const res = { added: 0, updated: 0, skipped: 0 };
  const defaults = { status: 'proposed', source };
  const take = (list, incoming, clean, same) => {
    for (const r of (incoming || []).slice(0, 1000)) {
      const c = clean({ ...r, id: undefined, status: 'proposed', source }, defaults);
      const existing = list.find(x => same(x, c));
      if (!existing) { list.push(c); res.added++; }
      else if (existing.status === 'proposed') { Object.assign(existing, { ...c, id: existing.id }); res.updated++; }
      else res.skipped++;
    }
  };
  take(next.items, raw.items, cleanItem, sameItem);
  take(next.accounts, raw.accounts, cleanAccount, (a, b) => (a.ref && a.ref === b.ref) || a.name.toLowerCase() === b.name.toLowerCase());
  take(next.events, raw.events, cleanEvent, (a, b) => (a.ref && a.ref === b.ref) || (a.name.toLowerCase() === b.name.toLowerCase() && a.date === b.date));
  // Lists that just repeat the rows ('Fixed and hard to move', 'Could stop this week'...) are skipped: each payment's
  // row already says the same thing, and two places for one idea is confusing.
  const rowLike = /\b(fixed|hard to move|must|essential|priority|important|could (stop|cancel)|cancel|nice to have|discretionary|budget|buffer|income|money in)\b/i;
  for (const l of (raw.lists || []).slice(0, 20)) {
    if (rowLike.test(String(l.title || ''))) { res.skippedLists = (res.skippedLists || 0) + 1; continue; }
    const refs = new Set((l.items || []).map(String));
    const members = next.items.filter(i => (i.ref && refs.has(i.ref)) || refs.has(i.name)).map(i => i.id);
    next.frames.push(cleanFrame({ kind: 'list', title: str(l.title, 80) || 'From your assistant', members, orientation: 'vertical' }, next.frames.length));
    res.added++;
  }
  return { plan: next, ...res };
}
