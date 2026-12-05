// Finance Canvas engine: dates, amounts per period, runway and projections.
// Pure functions with no DOM, so the same code can run in the browser, in tests and (later) behind the MCP server.
// Dates are ISO strings (YYYY-MM-DD) in UTC; string comparison orders them correctly.

export const FREQUENCIES = {
  weekly: { label: 'a week', days: 7, perMonth: 52 / 12 },
  fortnightly: { label: 'a fortnight', days: 14, perMonth: 26 / 12 },
  'four-weekly': { label: 'every 4 weeks', days: 28, perMonth: 13 / 12 },
  monthly: { label: 'a month', months: 1, perMonth: 1 },
  quarterly: { label: 'a quarter', months: 3, perMonth: 1 / 3 },
  annual: { label: 'a year', months: 12, perMonth: 1 / 12 },
  once: { label: 'once', perMonth: 0 },
};

// Tiers that count as essential spending when working out the runway.
export const ESSENTIAL_TIERS = ['must', 'important', 'buffer'];
const DAYS_PER_MONTH = 365.25 / 12;

// ---------- dates ----------
const toDate = s => new Date(s + 'T00:00:00Z');
export const iso = d => d.toISOString().slice(0, 10);
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export function addMonths(s, n) {
  const d = toDate(s), day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return iso(target);
}
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const startOfMonth = s => s.slice(0, 8) + '01';
export const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)) - (b.slice(8) < a.slice(8) ? 1 : 0);
export function startOfWeek(s) { const dow = (toDate(s).getUTCDay() + 6) % 7; return addDays(s, -dow); }
const fmtDay = s => toDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtMonth = (s, year) => toDate(s).toLocaleDateString('en-GB', { month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

// ---------- items ----------
export const isOut = item => item.tier !== 'income';
export const counts = (item, { includeProposed = false } = {}) =>
  item.status === 'confirmed' || (includeProposed && item.status === 'proposed');

/** Average monthly amount of a recurring item (0 for one-offs). */
export const monthly = item => (item.amount || 0) * (FREQUENCIES[item.frequency]?.perMonth ?? 0);

function occurrenceAt(item, k) {
  const f = FREQUENCIES[item.frequency];
  return f.days ? addDays(item.nextDate, k * f.days) : addMonths(item.nextDate, k * f.months);
}

/** Payment dates of an item in [start, end). Null when a recurring item has no known date to anchor on. */
export function occurrences(item, start, end) {
  const within = d => d >= start && d < end && (!item.startDate || d >= item.startDate) && (!item.endDate || d <= item.endDate);
  if (item.frequency === 'once') { const d = item.nextDate || item.startDate; return d && within(d) ? [d] : []; }
  if (!item.nextDate || !FREQUENCIES[item.frequency]) return null;
  const f = FREQUENCIES[item.frequency], step = f.days || f.months * 30.44;
  let k = Math.floor(daysBetween(item.nextDate, start) / step) - 1;
  while (occurrenceAt(item, k) >= start) k--;
  const out = [];
  for (let guard = 0; guard < 4000; guard++, k++) {
    const d = occurrenceAt(item, k);
    if (d >= end) break;
    if (within(d)) out.push(d);
  }
  return out;
}

/**
 * Amount an item contributes to [start, end). Short periods use real payment dates when we have them;
 * long periods, or items without a date, use the monthly average spread over the days the item is active.
 */
export function amountIn(item, start, end) {
  const days = daysBetween(start, end);
  if (item.frequency === 'once') return (occurrences(item, start, end).length) * item.amount;
  if (days <= 92) { const occ = occurrences(item, start, end); if (occ) return occ.length * item.amount; }
  const from = item.startDate && item.startDate > start ? item.startDate : start;
  const to = item.endDate && addDays(item.endDate, 1) < end ? addDays(item.endDate, 1) : end;
  const active = Math.max(0, daysBetween(from, to));
  return monthly(item) * active / DAYS_PER_MONTH;
}

// ---------- accounts and runway ----------
/** Money available now: current, savings and cash count; a credit card balance owed is taken off. Loans are paid through items. */
export function liquid(plan, { includeProposed = false } = {}) {
  let total = 0;
  for (const a of plan.accounts || []) {
    if (!counts(a, { includeProposed })) continue;
    if (a.type === 'credit') total -= a.balance;
    else if (a.type !== 'loan' && a.liquid !== false) total += a.balance;
  }
  return round(total);
}

export function monthlyTotals(plan, { includeProposed = false } = {}) {
  const byTier = {};
  for (const item of plan.items || []) {
    if (!counts(item, { includeProposed })) continue;
    byTier[item.tier] = (byTier[item.tier] || 0) + monthly(item);
  }
  const essentials = ESSENTIAL_TIERS.reduce((s, t) => s + (byTier[t] || 0), 0);
  const allOut = Object.entries(byTier).reduce((s, [t, v]) => s + (t === 'income' ? 0 : v), 0);
  return { byTier, essentials: round(essentials), income: round(byTier.income || 0), allOut: round(allOut) };
}

/** How long the money lasts if income stays as it is and essentials keep going out. */
export function runway(plan, opts = {}) {
  const cash = liquid(plan, opts);
  const { essentials, income } = monthlyTotals(plan, opts);
  const shortfall = round(essentials - income);
  let months;
  if (shortfall <= 0) months = Infinity;
  else months = Math.max(0, cash) / shortfall;
  const accounts = (plan.accounts || []).filter(a => counts(a, opts)).length;
  return { liquid: cash, essentials, income, shortfall, months, weeks: months * 52 / 12, accounts };
}

/** Runway as a calm sentence. */
export function describeRunway(r) {
  if (r.essentials === 0 && r.income === 0) return 'Add what goes out and what comes in to see how long your money lasts.';
  if (r.months === Infinity) return 'Your money coming in covers your essentials each month.';
  if (r.accounts === 0) return 'Add what’s in your accounts to see how long your money lasts.';
  if (r.weeks < 1) return 'Your money covers less than a week of essentials. Let’s look at what can move.';
  if (r.weeks < 13) return `Your money covers about ${Math.floor(r.weeks)} ${Math.floor(r.weeks) === 1 ? 'week' : 'weeks'} of essentials.`;
  if (r.months < 24) return `Your money covers about ${Math.floor(r.months)} months of essentials.`;
  return `Your money covers about ${Math.floor(r.months / 12)} years of essentials.`;
}

/** Emergency mode until the essentials are covered (or there's 3 months' runway) and every suggestion has been reviewed. */
export function stability(plan) {
  const r = runway(plan);
  const proposed = [...(plan.items || []), ...(plan.accounts || [])].filter(x => x.status === 'proposed').length;
  const covered = r.essentials > 0 && r.income >= r.essentials;
  const buffer = r.months >= 3;
  const hasPlan = (plan.items || []).some(i => i.status === 'confirmed');
  const stable = hasPlan && (covered || buffer) && proposed === 0;
  return { stable, covered, buffer, proposed, runway: r };
}

// ---------- horizons and projection ----------
export const HORIZONS = {
  now: { label: 'Now', detail: 'Next 13 weeks' },
  year: { label: 'Year', detail: 'Next 12 months' },
  five: { label: '5 years', detail: 'Year by year' },
  lifetime: { label: 'Lifetime', detail: '5-year blocks, 40 years' },
};

/** Time periods for a horizon. The first one starts today, so payments earlier this week or month aren't counted against today's balance. */
export function periods(horizon, from) {
  const out = periodBlocks(horizon, from);
  if (out.length) out[0].start = from;
  return out;
}
function periodBlocks(horizon, from) {
  const out = [];
  if (horizon === 'now') {
    const ws = startOfWeek(from);
    for (let i = 0; i < 13; i++) { const start = addDays(ws, 7 * i); out.push({ start, end: addDays(start, 7), label: i === 0 ? 'This week' : 'w/c ' + fmtDay(start) }); }
  } else if (horizon === 'year') {
    const ms = startOfMonth(from);
    for (let i = 0; i < 12; i++) { const start = addMonths(ms, i); out.push({ start, end: addMonths(start, 1), label: fmtMonth(start, i === 0 || start.slice(5, 7) === '01') }); }
  } else if (horizon === 'five') {
    const ms = startOfMonth(from);
    for (let i = 0; i < 5; i++) { const start = addMonths(ms, 12 * i); const end = addMonths(start, 12); out.push({ start, end, label: `Year ${i + 1}`, sub: `${fmtMonth(start, true)} – ${fmtMonth(addDays(end, -1), true)}` }); }
  } else {
    const ms = startOfMonth(from);
    for (let i = 0; i < 8; i++) { const start = addMonths(ms, 60 * i); const end = addMonths(start, 60); out.push({ start, end, label: `Years ${5 * i + 1}–${5 * i + 5}`, sub: `${start.slice(0, 4)}–${addDays(end, -1).slice(0, 4)}` }); }
  }
  return out;
}

/**
 * Project the plan over a horizon. Only confirmed items, accounts and events count.
 * Recurring amounts rise with inflation from the second year on.
 */
export function project(plan, horizon, from = today()) {
  const inflation = plan.settings?.inflation ?? 0.025;
  let balance = liquid(plan);
  const items = (plan.items || []).filter(i => counts(i));
  const events = (plan.events || []).filter(e => e.status === 'confirmed');
  return periods(horizon, from).map(p => {
    const years = Math.max(0, Math.floor(monthsBetween(from, p.start) / 12));
    const factor = Math.pow(1 + inflation, years);
    const tiers = {};
    let moneyIn = 0, moneyOut = 0;
    for (const item of items) {
      const amt = amountIn(item, p.start, p.end) * (item.frequency === 'once' ? 1 : factor);
      if (amt <= 0) continue;
      (tiers[item.tier] ||= { total: 0, items: [] });
      tiers[item.tier].total += amt;
      const dates = daysBetween(p.start, p.end) <= 92 ? occurrences(item, p.start, p.end) : null;
      tiers[item.tier].items.push({ id: item.id, name: item.name, amount: round(amt), dates: dates || [], parts: item.parts?.length || 0 });
      if (isOut(item)) moneyOut += amt; else moneyIn += amt;
    }
    const evs = events.filter(e => e.date >= p.start && e.date < p.end);
    for (const e of evs) { if (e.direction === 'in') moneyIn += e.amount; else moneyOut += e.amount; }
    for (const t of Object.values(tiers)) { t.total = round(t.total); t.items.sort((a, b) => b.amount - a.amount); }
    const net = round(moneyIn - moneyOut);
    const opening = balance;
    balance = round(balance + net);
    return { ...p, opening, tiers, events: evs.map(e => ({ id: e.id, name: e.name, amount: e.amount, direction: e.direction, date: e.date })), in: round(moneyIn), out: round(moneyOut), net, balance };
  });
}

export const round = n => Math.round(n * 100) / 100;
