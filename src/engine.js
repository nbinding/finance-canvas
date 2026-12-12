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
/**
 * Which balance an outgoing belongs to. 'bills': everything listed except Budgets & buffers (the true balance);
 * 'budgets': planned spending in Budgets & buffers (food, fuel); 'buffers': cushions for the unexpected.
 */
export const spendKind = item => (item.tier !== 'buffer' ? 'bills' : item.cushion ? 'buffers' : 'budgets');
/** What the second, all-in balance includes: budgets only, or budgets and buffers (the default). */
export const secondIncludes = plan => (plan.settings?.second === 'budgets' ? 'budgets' : 'all');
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
/**
 * Money available now: current accounts, savings and cash (an overdrawn account counts as negative).
 * What's owed on cards and loans is NOT taken off, because the repayments are already planned as payments (Must pay);
 * taking off the whole debt as well would count it twice. A card can opt in with `countOwed` (e.g. a statement
 * balance that's due before any planned repayment).
 */
const DEBTS = ['credit', 'loan', 'mortgage'], SPENDABLE = ['current', 'savings', 'cash'];

/**
 * Net worth: everything you have (everyday money, savings, investments, pensions, property) minus everything you owe
 * (cards and credit lines, loans, mortgages). Confirmed accounts only.
 */
export function netWorth(plan) {
  const groups = { everyday: 0, saving: 0, pension: 0, property: 0, debt: 0 };
  const groupOf = t => (t === 'current' || t === 'cash' ? 'everyday' : t === 'savings' || t === 'investment' ? 'saving' : t === 'pension' ? 'pension' : t === 'property' ? 'property' : 'debt');
  for (const a of (plan.accounts || []).filter(a => counts(a))) groups[groupOf(a.type)] += a.balance;
  const have = groups.everyday + groups.saving + groups.pension + groups.property;
  const available = (plan.accounts || []).filter(a => counts(a) && a.type === 'credit' && a.limit).reduce((s, a) => s + Math.max(0, a.limit - a.balance), 0);
  return { groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, round(v)])), have: round(have), owe: round(groups.debt), total: round(have - groups.debt), creditAvailable: round(available) };
}

export function liquid(plan, { includeProposed = false } = {}) {
  let total = 0;
  for (const a of plan.accounts || []) {
    if (!counts(a, { includeProposed })) continue;
    if (DEBTS.includes(a.type)) { if (a.countOwed) total -= a.balance; }
    else if (SPENDABLE.includes(a.type) && a.liquid !== false) total += a.balance;
  }
  return round(total);
}

/** What's owed on cards and loans (shown alongside, not taken off the money available). */
export function owed(plan) {
  return round((plan.accounts || []).filter(a => counts(a) && DEBTS.includes(a.type)).reduce((s, a) => s + a.balance, 0));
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
  const cash = balanceToday(plan, opts.from || today(), opts).amount;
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
  now: { label: 'Weeks', detail: 'The next 13 weeks' },
  year: { label: 'Months', detail: 'The next 12 months' },
  five: { label: 'Years', detail: 'The next 5 years' },
  lifetime: { label: 'Lifetime', detail: '40 years, in 5-year blocks' },
};

/**
 * A pay cycle from a recurring income item (its next date and how often it comes), used for pay months.
 * Returns null when the item can't define a cycle (no date, or paid less often than monthly).
 */
export function payCycle(item) {
  if (!item?.nextDate || !['weekly', 'fortnightly', 'four-weekly', 'monthly'].includes(item.frequency)) return null;
  return { anchor: item.nextDate, frequency: item.frequency, name: item.name };
}
/**
 * Time periods for a horizon. The first one starts today, so payments earlier this week or month aren't counted against
 * today's balance. Weeks are always Monday to Sunday; on Months, a pay cycle turns the columns into pay months.
 */
export function periods(horizon, from, cycle = null) {
  const out = horizon === 'year' && cycle && ['monthly', 'four-weekly'].includes(cycle.frequency) ? payMonths(cycle, from)
    : periodBlocks(horizon, from);
  // `natural` is where the first period really began (last Monday, the 1st, or the last payday), before today.
  if (out.length) { out[0].natural = out[0].start; out[0].start = from; }
  return out;
}

/**
 * Pay months: on the Months view, each column runs from a payday to the day before the next, for a year.
 * So each closing balance is the one just before the next pay arrives - the real test of whether it lasts.
 */
function payMonths(cycle, from) {
  const f = FREQUENCIES[cycle.frequency];
  const at = k => (f.days ? addDays(cycle.anchor, k * f.days) : addMonths(cycle.anchor, k * f.months));
  let k = 0;
  while (at(k) > from) k--;
  while (at(k + 1) <= from) k++;
  const count = f.days ? 13 : 12, out = [];
  for (let i = 0; i < count; i++) {
    const start = at(k + i), end = at(k + i + 1);
    out.push({ start, end, label: i === 0 ? 'This pay month' : 'Paid ' + fmtDay(start), sub: 'to ' + fmtDay(addDays(end, -1)), payday: start });
  }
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

// A payment that's been paid has already left the account (so it's in today's balance); a skipped one won't go out.
const settled = status => status === 'paid' || status === 'skipped';

/**
 * Every payment of an item between two dates, with any one-off changes applied: paid, skipped, a different amount,
 * or moved to another date. `orig` is the date it was due before any move.
 */
export function payments(plan, item, start, end) {
  const occ = occurrences(item, addDays(start, -62), addDays(end, 62));
  if (!occ) return null;
  const ov = plan.overrides?.[item.id] || {};
  return occ.map(d => ({ orig: d, date: ov[d]?.date || d, amount: ov[d]?.amount ?? item.amount, status: ov[d]?.status || 'due', changed: !!ov[d] }))
    .filter(pm => pm.date >= start && pm.date < end);
}

/**
 * Bills with no date are spread evenly, day by day. A month can be marked as already paid (or skipped) for an undated
 * bill - overrides[itemId]['YYYY-MM'] - so the rest of that month isn't charged again on top of a balance that already
 * includes it.
 */
export const monthSettled = (plan, item, d) => settled(plan.overrides?.[item.id]?.[d.slice(0, 7)]?.status);
export function spreadAmount(plan, item, start, end) {
  if (daysBetween(start, end) > 92) return amountIn(item, start, end); // long periods: a monthly average is fine
  const perDay = monthly(item) / DAYS_PER_MONTH;
  let total = 0;
  for (let d = start; d < end; d = addDays(d, 1)) {
    if ((item.startDate && d < item.startDate) || (item.endDate && d > item.endDate) || monthSettled(plan, item, d)) continue;
    total += perDay;
  }
  return total;
}

/**
 * Project the plan over a horizon. Only confirmed items, accounts and events count. Items in `exclude` are left out
 * (for what-if previews). Short periods use real payment dates and one-off changes; long periods use monthly averages.
 * Recurring amounts rise with inflation from the second year on.
 */
export function project(plan, horizon, from = today(), opts = {}) {
  let ps = drill(periods(horizon, from, opts.cycle), opts.drill, from);
  if (horizon === 'now' && opts.pastWeeks) ps = [...pastWeeks(from, opts.pastWeeks), ...ps];
  return projectPeriods(plan, ps, from, opts);
}

/** The last `n` weeks before today, Monday to Sunday, plus 'earlier this week' if today isn't a Monday. */
export function pastWeeks(from, n) {
  const ws = startOfWeek(from), out = [];
  for (let i = n; i >= 1; i--) { const start = addDays(ws, -7 * i); out.push({ start, end: addDays(start, 7), label: weekLabel(start, addDays(start, 6)), past: true }); }
  if (ws < from) out.push({ start: ws, end: from, label: daysBetween(ws, from) === 1 ? 'Yesterday' : 'Earlier this week', sub: weekLabel(ws, addDays(from, -1)), past: true });
  return out;
}

/**
 * Open some periods into their weeks, in place: each period whose index is in `open` is replaced by its Monday-to-Sunday
 * weeks (clipped to the period, the first starting no earlier than today). The weeks carry `parent` (the period's
 * index) so a table can group them under their month.
 */
export function drill(ps, open, from) {
  if (!open || !open.size) return ps;
  const out = [];
  ps.forEach((p, i) => {
    if (!open.has(i)) { out.push({ ...p, index: i }); return; }
    let s = p.start;
    while (s < p.end) {
      const e = [addDays(startOfWeek(s), 7), p.end].sort()[0];
      out.push({ start: s, end: e, label: weekLabel(s, addDays(e, -1)), parent: i, week: true });
      s = e;
    }
  });
  return out;
}

/** '1–7 Dec', or '29 Dec – 4 Jan' across a month end, or '5 Dec' for a single day. */
export function weekLabel(a, b) {
  const [da, db] = [a, b].map(d => new Date(d + 'T00:00:00Z'));
  const day = d => d.getUTCDate(), mon = d => d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  if (a === b) return `${day(da)} ${mon(da)}`;
  return mon(da) === mon(db) ? `${day(da)}–${day(db)} ${mon(db)}` : `${day(da)} ${mon(da)} – ${day(db)} ${mon(db)}`;
}

// ---------- actuals (from a statement) and balances you've typed in ----------
/** The dates the statement covers: [from, to] or null. */
export function coverage(plan) {
  const d = (plan.transactions || []).map(t => t.date).sort();
  return d.length ? { from: d[0], to: d.at(-1) } : null;
}
/** Transactions that moved money (not transfers between your own accounts) in [s, e). */
/** The part of [s, e) a statement covering cov.from..cov.to includes, as [start, end), or [null, null]. */
export function covered(cov, s, e) {
  if (!cov) return [null, null];
  const a = cov.from > s ? cov.from : s, b = addDays(cov.to, 1) < e ? addDays(cov.to, 1) : e;
  return a < b ? [a, b] : [null, null];
}
const actualIn = (plan, s, e) => (plan.transactions || []).filter(t => t.date >= s && t.date < e && t.sort?.kind !== 'skip');

/**
 * Budgets this month: what's already been spent (from sorted statement transactions) is taken off what's still to come,
 * so the rest of the month only plans the budget that's left. Returns itemId -> factor for planned budget spending
 * between `from` and the end of the month (1 = as planned, 0 = nothing left).
 */
export function budgetLeft(plan, from) {
  const out = new Map(), ms = startOfMonth(from), me = addMonths(ms, 1);
  for (const item of (plan.items || []).filter(i => i.tier === 'buffer' && counts(i))) {
    const spent = (plan.transactions || []).filter(t => t.date >= ms && t.date < from && t.amount < 0 && t.sort?.kind === 'budget' && t.sort.itemId === item.id).reduce((s, t) => s - t.amount, 0);
    if (!spent) continue;
    const list = payments(plan, item, from, me);
    const rest = list ? list.filter(pm => !settled(pm.status)).reduce((s, pm) => s + pm.amount, 0) : spreadAmount(plan, item, from, me);
    if (rest > 0) out.set(item.id, { factor: Math.max(0, monthly(item) - spent) / rest, until: me, spent: round(spent) });
  }
  return out;
}
const leftFactor = (left, item, date, from) => { const l = left.get(item.id); return l && date >= from && date < l.until ? l.factor : 1; };

/** A balance you've typed in for the end of a day: [{ date, amount }]. The latest one before `from`. */
const latestCheckpoint = (plan, from) => (plan.checkpoints || []).filter(c => c.date < from).sort((a, b) => a.date.localeCompare(b.date)).at(-1) || null;

/** Project the plan over any list of periods (see project()). */
export function projectPeriods(plan, ps, from = today(), { exclude = null, includeProposed = false } = {}) {
  const inflation = plan.settings?.inflation ?? 0.025;
  // Three running balances: everything (balance), bills only (the true balance) and bills + budgets.
  let balance = balanceToday(plan, from, { exclude, includeProposed }).amount, balanceBills = balance, balanceBudgets = balance;
  const left = budgetLeft(plan, from);
  const past = ps.filter(p => p.past), future = ps.filter(p => !p.past);
  const pastRows = past.length ? pastPeriods(plan, past, from, balance, { exclude, includeProposed }) : [];
  ps = future;
  if (!ps.length) return pastRows;
  const short = ps.every(p => daysBetween(p.start, p.end) <= 92);
  const items = (plan.items || []).filter(i => counts(i, { includeProposed }) && !exclude?.has(i.id));
  const events = (plan.events || []).filter(e => e.status === 'confirmed');
  const pays = new Map(short ? items.map(i => [i, payments(plan, i, ps[0].start, ps.at(-1).end)]) : []);
  const rows = ps.map(p => {
    const years = Math.max(0, Math.floor(monthsBetween(from, p.start) / 12));
    const factor = Math.pow(1 + inflation, years);
    const tiers = {};
    let moneyIn = 0, moneyOut = 0;
    const outBy = { bills: 0, budgets: 0, buffers: 0 };
    for (const item of items) {
      const list = pays.get(item);
      let amt, here = [];
      if (list) {
        here = list.filter(pm => pm.date >= p.start && pm.date < p.end);
        if (!here.length) continue;
        amt = here.filter(pm => !settled(pm.status)).reduce((s, pm) => s + pm.amount * leftFactor(left, item, pm.date, from), 0) * (item.frequency === 'once' ? 1 : factor);
      } else if (item.frequency === 'once') {
        amt = amountIn(item, p.start, p.end);
        if (amt <= 0) continue;
      } else {
        const l = left.get(item.id), cut = l && p.start < l.until ? [l.until, p.end].sort()[0] : p.start;
        amt = (spreadAmount(plan, item, p.start, cut) * (l ? l.factor : 1) + spreadAmount(plan, item, cut, p.end)) * factor;
        if (amt <= 0 && !(item.frequency !== 'once' && amountIn(item, p.start, p.end) > 0)) continue;
      }
      (tiers[item.tier] ||= { total: 0, items: [] });
      tiers[item.tier].total += amt;
      // `amount` is what still counts; `full` includes payments already made or skipped, for showing on the chip.
      const spread = !list && item.frequency !== 'once';
      const full = list ? here.reduce((s, pm) => s + pm.amount, 0) * (item.frequency === 'once' ? 1 : factor) : spread ? amountIn(item, p.start, p.end) * factor : amt;
      // For an undated bill: the months this period touches, and whether they're all marked paid already.
      const months = spread ? [...new Set([p.start.slice(0, 7), addDays(p.end, -1).slice(0, 7)])] : [];
      const paidMonths = spread && months.every(m => settled(plan.overrides?.[item.id]?.[m]?.status));
      tiers[item.tier].items.push({ id: item.id, name: item.name, amount: round(amt), full: round(full), dates: here.map(pm => pm.date), payments: here, parts: item.parts?.length || 0, spread, months, paidMonths, proposed: item.status === 'proposed' });
      if (isOut(item)) { moneyOut += amt; outBy[spendKind(item)] += amt; } else moneyIn += amt;
    }
    const evs = events.filter(e => e.date >= p.start && e.date < p.end);
    for (const e of evs) { if (e.direction === 'in') moneyIn += e.amount; else { moneyOut += e.amount; outBy.bills += e.amount; } }
    for (const t of Object.values(tiers)) { t.total = round(t.total); t.items.sort((a, b) => b.amount - a.amount); }
    const net = round(moneyIn - moneyOut);
    const opening = balance, openingBills = balanceBills, openingBudgets = balanceBudgets;
    balance = round(balance + net);
    balanceBills = round(balanceBills + moneyIn - outBy.bills);
    balanceBudgets = round(balanceBudgets + moneyIn - outBy.bills - outBy.budgets);
    return { ...p, opening, openingBills, openingBudgets, tiers, budgetLeft: left, events: evs.map(e => ({ id: e.id, name: e.name, amount: e.amount, direction: e.direction, date: e.date })),
      in: round(moneyIn), out: round(moneyOut), outBills: round(outBy.bills), outBudgets: round(outBy.budgets), outBuffers: round(outBy.buffers), net, balance, balanceBills, balanceBudgets };
  });
  return pastRows.length ? [...pastRows, ...rows] : rows;
}

/**
 * Past periods. Where the statement covers them, what really happened (sorted into rows: a bill shows in its item's row,
 * budgets and unplanned spending in Budgets & buffers, money in as money in); otherwise the plan's estimate.
 * Balances are worked back from today's balance, so the past always meets the present. A balance you typed in for the
 * end of a week is shown as yours, with anything the payments don't explain as 'not accounted for'.
 */
function pastPeriods(plan, ps, from, todayBalance, { exclude, includeProposed }) {
  const cov = coverage(plan);
  const items = new Map((plan.items || []).map(i => [i.id, i]));
  const planned = (plan.items || []).filter(i => counts(i, { includeProposed }) && !exclude?.has(i.id));
  const rows = ps.map(p => {
    const tiers = {}, push = (tier, chip) => { const t = (tiers[tier] ||= { total: 0, items: [] }); t.total += chip.amount; const same = t.items.find(c => c.id === chip.id); if (same) { same.amount = round(same.amount + chip.amount); same.count++; same.dates.push(...chip.dates); } else t.items.push({ ...chip, count: 1 }); };
    let moneyIn = 0, moneyOut = 0;
    // The part of this period the statement covers (if any) uses what really happened; the rest, the plan.
    const [cs, ce] = covered(cov, p.start, p.end);
    const actual = cs ? actualIn(plan, cs, ce) : [];
    for (const t of actual) {
      const item = items.get(t.sort?.itemId), kind = t.sort?.kind;
      const tier = t.amount > 0 ? 'income' : kind === 'bill' && item ? item.tier : 'buffer';
      const id = t.amount > 0 ? (item ? item.id : 'tx:in') : kind === 'bill' && item ? item.id : kind === 'budget' && item ? item.id : kind ? 'tx:unplanned' : 'tx:unsorted';
      const name = item && kind !== 'unplanned' ? item.name : t.amount > 0 ? 'Other money in' : kind === 'unplanned' ? 'Unplanned' : 'Not sorted yet';
      push(tier, { id, name, amount: Math.abs(t.amount), dates: [t.date], payments: [], actual: true, txIds: [t.id] });
      if (t.amount > 0) moneyIn += t.amount; else moneyOut -= t.amount;
    }
    // Days in this period the statement doesn't cover: the plan's estimate.
    const gaps = (cs ? [[p.start, cs], [ce, p.end]] : [[p.start, p.end]]).filter(([s, e]) => s < e);
    for (const [s, e] of gaps) {
      for (const item of planned) {
        const list = payments(plan, item, s, e);
        const amt = list ? list.filter(pm => !settled(pm.status)).reduce((a, pm) => a + pm.amount, 0) : item.frequency === 'once' ? amountIn(item, s, e) : spreadAmount(plan, item, s, e);
        if (amt <= 0.005) continue;
        const spread = !list && item.frequency !== 'once', months = spread ? [...new Set([s.slice(0, 7), addDays(e, -1).slice(0, 7)])] : [];
        push(item.tier, { id: item.id, name: item.name, amount: round(amt), dates: (list || []).map(pm => pm.date), payments: list || [], estimate: true, spread, months, paidMonths: spread && months.every(m => settled(plan.overrides?.[item.id]?.[m]?.status)) });
        if (isOut(item)) moneyOut += amt; else moneyIn += amt;
      }
      for (const ev of (plan.events || []).filter(x => x.status === 'confirmed' && x.date >= s && x.date < e)) { push(ev.direction === 'in' ? 'income' : 'must', { id: 'ev:' + ev.id, name: ev.name, amount: ev.amount, dates: [ev.date], payments: [] }); if (ev.direction === 'in') moneyIn += ev.amount; else moneyOut += ev.amount; }
    }
    for (const t of Object.values(tiers)) { t.total = round(t.total); t.items.sort((a, b) => b.amount - a.amount); }
    return { ...p, tiers, events: [], in: round(moneyIn), out: round(moneyOut), outBills: round(moneyOut), outBudgets: 0, outBuffers: 0, net: round(moneyIn - moneyOut), actual: actual.length > 0, estimated: gaps.length > 0 };
  });
  // Work back from today, so the last past week always meets the present.
  let closing = todayBalance;
  const back = [];
  for (let i = rows.length - 1; i >= 0; i--) { back[i] = round(closing); closing -= rows[i].net; }
  // Then run forward from any balance you typed in, until the next thing the plan knows (a newer account balance or a
  // later correction). Where they disagree, that week shows how much isn't accounted for since your balance.
  const cash = (plan.accounts || []).filter(a => counts(a) && SPENDABLE.includes(a.type) && a.liquid !== false && a.asOf);
  const asOf = cash.map(a => a.asOf).sort().at(-1);
  let fwd = null, since = null;
  rows.forEach((r, i) => {
    const opening = i === 0 ? round(back[0] - r.net) : rows[i - 1].balance;
    const cp = (plan.checkpoints || []).filter(c => c.date >= r.start && c.date < r.end).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    const computed = round((fwd ?? opening) + r.net);
    let balance;
    if (cp) { balance = cp.amount; r.checkpoint = cp; r.gap = round(cp.amount - computed); fwd = cp.amount; since = cp.date; }
    else if (fwd != null && (asOf && asOf >= r.start && asOf < r.end || i === rows.length - 1)) { balance = back[i]; r.gap = round(back[i] - computed); r.gapSince = since; fwd = null; }
    else if (fwd != null) { balance = computed; fwd = computed; }
    else balance = back[i];
    r.opening = r.openingBills = r.openingBudgets = round(i === 0 ? opening : rows[i - 1].balance);
    r.balance = r.balanceBills = r.balanceBudgets = round(balance);
  });
  return rows;
}

/**
 * The balance at the end of each day across a set of short periods, and what moved it. Dated payments land on their
 * day (with one-off changes applied); items without a date are spread evenly; events land on their date.
 * The last day of each period matches that period's balance in project().
 */
export function dailyBalances(plan, ps, opts = {}) {
  const { exclude = null, includeProposed = false } = opts;
  if (!ps.length || !ps.every(p => daysBetween(p.start, p.end) <= 92)) return null;
  const pastPs = ps.filter(p => p.past), futurePs = ps.filter(p => !p.past);
  if (pastPs.length) {
    const fut = futurePs.length ? dailyBalances(plan, futurePs, opts) : [];
    const todayBal = balanceToday(plan, futurePs[0]?.start || pastPs.at(-1).end, opts).amount;
    const pStart = pastPs[0].start, pEnd = pastPs.at(-1).end, n = daysBetween(pStart, pEnd), cov = coverage(plan);
    const net = new Array(n).fill(0), moves = Array.from({ length: n }, () => []);
    const at = d => daysBetween(pStart, d);
    const [cs, ce] = covered(cov, pStart, pEnd);
    if (cs) for (const tx of actualIn(plan, cs, ce)) { net[at(tx.date)] += tx.amount; moves[at(tx.date)].push({ name: tx.description, amount: tx.amount }); }
    for (const [s, e] of (cs ? [[pStart, cs], [ce, pEnd]] : [[pStart, pEnd]]).filter(([s, e]) => s < e)) {
      for (const item of (plan.items || []).filter(i => counts(i, { includeProposed }) && !exclude?.has(i.id))) {
        const sign = isOut(item) ? -1 : 1, list = payments(plan, item, s, e);
        if (list) for (const pm of list) { if (!settled(pm.status)) { net[at(pm.date)] += sign * pm.amount; moves[at(pm.date)].push({ name: item.name, amount: sign * pm.amount }); } }
        else if (item.frequency !== 'once') { const perDay = monthly(item) / DAYS_PER_MONTH; for (let d = s; d < e; d = addDays(d, 1)) net[at(d)] += sign * perDay; }
      }
    }
    const past = [];
    let bal = todayBal;
    for (let k = n - 1; k >= 0; k--) { const b = round(bal); past.unshift({ date: addDays(pStart, k), balance: b, bills: b, budgets: b, moves: moves[k], past: true }); bal -= net[k]; }
    return [...past, ...(fut || [])];
  }
  const start = ps[0].start, end = ps.at(-1).end, n = daysBetween(start, end);
  const left = budgetLeft(plan, start);
  // A day's change for each kind of money: in (income and events in), bills, budgets, buffers.
  const delta = { in: new Array(n).fill(0), bills: new Array(n).fill(0), budgets: new Array(n).fill(0), buffers: new Array(n).fill(0) };
  const moves = Array.from({ length: n }, () => []);
  const add = (d, kind, amount, name) => { const k = daysBetween(start, d); if (k >= 0 && k < n) { delta[kind][k] += amount; moves[k].push({ name, amount: round(kind === 'in' ? amount : -amount) }); } };
  for (const item of (plan.items || []).filter(i => counts(i, { includeProposed }) && !exclude?.has(i.id))) {
    const kind = isOut(item) ? spendKind(item) : 'in';
    const list = payments(plan, item, start, end);
    if (list) { for (const pm of list) if (!settled(pm.status)) add(pm.date, kind, pm.amount * leftFactor(left, item, pm.date, start), item.name); }
    else { const perDay = monthly(item) / DAYS_PER_MONTH; for (let k = 0; k < n; k++) { const d = addDays(start, k); if (!monthSettled(plan, item, d)) delta[kind][k] += perDay * leftFactor(left, item, d, start); } }
  }
  for (const e of (plan.events || []).filter(e => e.status === 'confirmed')) add(e.date, e.direction === 'in' ? 'in' : 'bills', e.amount, e.name);
  const start0 = balanceToday(plan, start, { exclude, includeProposed }).amount;
  let all = start0, bills = start0, budgets = start0;
  return delta.in.map((inn, k) => {
    bills += inn - delta.bills[k]; budgets += inn - delta.bills[k] - delta.budgets[k]; all += inn - delta.bills[k] - delta.budgets[k] - delta.buffers[k];
    return { date: addDays(start, k), balance: round(all), bills: round(bills), budgets: round(budgets), moves: moves[k] };
  });
}

/**
 * The balance to start from today. Account balances are a snapshot on the day they were entered or imported (`asOf`);
 * if that was before today, everything due since then (and not marked paid or skipped) is assumed to have gone out,
 * and money due in to have arrived. Undated items are spread over those days. Returns the amount and the working.
 */
export function balanceToday(plan, from = today(), { exclude = null, includeProposed = false } = {}) {
  let base = liquid(plan, { includeProposed });
  const cash = (plan.accounts || []).filter(a => counts(a, { includeProposed }) && SPENDABLE.includes(a.type) && a.liquid !== false && a.asOf);
  let asOf = cash.map(a => a.asOf).sort().at(-1);
  // A balance you typed in for a past day is newer evidence than an older account snapshot.
  const cp = latestCheckpoint(plan, from);
  let checkpoint = null;
  if (cp && (!asOf || cp.date >= asOf)) { base = cp.amount; asOf = cp.date; checkpoint = cp; }
  if (!asOf || asOf >= from || daysBetween(asOf, from) > 92) return { amount: base, base, asOf: asOf || null, days: 0, moves: [], checkpoint };
  const start = addDays(asOf, 1), days = daysBetween(asOf, from);
  let amount = base;
  const moves = [];
  // Where the statement covers the days since, use what really happened; after it, what the plan expected.
  const cov = coverage(plan), actualTo = cov && cov.to >= start ? [addDays(cov.to, 1), from].sort()[0] : start;
  for (const t of actualIn(plan, start, actualTo)) { amount += t.amount; moves.push({ name: t.description, amount: t.amount, date: t.date, actual: true }); }
  const planFrom = actualTo;
  if (planFrom < from) {
    for (const item of (plan.items || []).filter(i => counts(i, { includeProposed }) && !exclude?.has(i.id))) {
      const sign = isOut(item) ? -1 : 1;
      const list = days > 1 ? payments(plan, item, planFrom, from) : [];
      if (list) for (const pm of list) { if (!settled(pm.status)) { amount += sign * pm.amount; moves.push({ name: item.name, amount: round(sign * pm.amount), date: pm.date }); } }
      else if (days > 1) amount += sign * spreadAmount(plan, item, planFrom, from);
    }
    for (const e of (plan.events || []).filter(e => e.status === 'confirmed' && e.date >= planFrom && e.date < from)) {
      const v = e.direction === 'in' ? e.amount : -e.amount; amount += v; moves.push({ name: e.name, amount: v, date: e.date });
    }
  }
  return { amount: round(amount), base, asOf, days, moves, checkpoint };
}

/**
 * What could make the projected balances wrong, so the person can see it and fix it:
 * stale balances, suggestions not yet counted, payments without a date, no everyday spending, one-offs with no date.
 */
export function checks(plan, from = today()) {
  const out = [];
  const bt = balanceToday(plan, from);
  if (bt.asOf && daysBetween(bt.asOf, from) >= 2) out.push({ id: 'stale', asOf: bt.asOf, days: daysBetween(bt.asOf, from), change: round(bt.amount - bt.base), moves: bt.moves });
  const proposed = (plan.items || []).filter(i => i.status === 'proposed');
  if (proposed.length) out.push({ id: 'proposed', count: proposed.length, monthlyOut: round(proposed.filter(isOut).reduce((s, i) => s + monthly(i), 0)), monthlyIn: round(proposed.filter(i => !isOut(i)).reduce((s, i) => s + monthly(i), 0)), accounts: (plan.accounts || []).filter(a => a.status === 'proposed').length });
  else if ((plan.accounts || []).some(a => a.status === 'proposed')) out.push({ id: 'proposed', count: 0, monthlyOut: 0, monthlyIn: 0, accounts: (plan.accounts || []).filter(a => a.status === 'proposed').length });
  const undated = (plan.items || []).filter(i => counts(i) && !i.nextDate && ['fortnightly', 'four-weekly', 'monthly', 'quarterly', 'annual'].includes(i.frequency) && i.tier !== 'buffer');
  if (undated.length) out.push({ id: 'undated', items: undated.map(i => ({ id: i.id, name: i.name })) });
  const once = (plan.items || []).filter(i => counts(i) && i.frequency === 'once' && !i.nextDate && !i.startDate);
  if (once.length) out.push({ id: 'once', items: once.map(i => ({ id: i.id, name: i.name })) });
  if ((plan.items || []).some(i => counts(i)) && !(plan.items || []).some(i => counts(i) && i.tier === 'buffer')) out.push({ id: 'everyday' });
  return out;
}

/**
 * Payments with a date that went out earlier in the current week or month, before today. They're already in today's
 * balance, so they aren't counted again; listing them shows why the first column's 'out' looks small.
 */
export function goneEarlier(plan, from, horizon, natural = null) {
  const start = natural || (horizon === 'year' ? startOfMonth(from) : startOfWeek(from));
  if (start >= from) return [];
  const out = [];
  for (const item of (plan.items || []).filter(i => counts(i))) {
    for (const pm of payments(plan, item, start, from) || []) if (pm.status !== 'skipped') out.push({ id: item.id, name: item.name, date: pm.date, amount: pm.amount, income: !isOut(item) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The three answers for the Weeks: what must be paid now, the lowest point ahead (to the day), and what could stop. */
export function answers(plan, from = today(), opts = {}) {
  const rows = project(plan, 'now', from, opts);
  const first = rows[0];
  const must = first.tiers.must;
  const mustCount = must ? must.items.reduce((n, i) => n + i.payments.filter(pm => !settled(pm.status)).length, 0) : 0;
  const hasAccounts = (plan.accounts || []).some(a => a.status === 'confirmed');
  // The lowest point is found day by day, so a dip between paydays inside a week isn't hidden by the week's total.
  // Lowest points, found day by day: on the true balance (bills only) and all in (with budgets, and buffers if chosen).
  const days = dailyBalances(plan, rows, opts) || [];
  const second = secondIncludes(plan) === 'budgets' ? 'budgets' : 'balance';
  const lowestOf = key => {
    let low = null;
    for (const d of days) if (!low || d[key] < low.balance) low = { balance: d[key], date: d.date };
    if (!low) return null;
    low.index = rows.findIndex(r => low.date >= r.start && low.date < r.end);
    low.label = new Date(low.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return low;
  };
  const lowest = lowestOf('bills'), lowestAll = lowestOf(second);
  const couldStop = (plan.items || []).filter(i => i.tier === 'cancel' && counts(i) && !opts.exclude?.has(i.id)).reduce((s, i) => s + monthly(i), 0);
  const stopped = (plan.items || []).filter(i => opts.exclude?.has(i.id)).reduce((s, i) => s + monthly(i), 0);
  return { rows, mustNow: must?.total || 0, mustCount, firstLabel: first.label, hasAccounts, lowest: hasAccounts ? lowest : null, lowestAll: hasAccounts ? lowestAll : null, couldStop: round(couldStop), stopped: round(stopped) };
}

export const round = n => Math.round(n * 100) / 100;
