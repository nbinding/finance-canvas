// Spending: transactions from a bank statement, sorted into what they are against the plan.
//   bill      part of a planned payment (rent, a subscription…), linked to that item
//   budget    planned everyday spending (food, fuel…), linked to a budget item
//   unplanned ad-hoc spending the plan didn't expect
//   income    money in (linked to an income item if it matches one)
//   skip      not spending: a transfer between your own accounts, a refund, a card repayment from savings
// Pure functions, tested in Node. Transactions stay in the browser like the rest of the plan.

import { payeeKey, INCOME_WORDS } from './statement.js';
import { monthly, daysBetween, today, startOfMonth } from './engine.js';

export const KINDS = {
  bill: { label: 'Part of a bill', hint: 'A planned payment, like rent or a subscription' },
  budget: { label: 'A budget', hint: 'Planned everyday spending, like food or fuel' },
  unplanned: { label: 'Unplanned', hint: 'Something the plan didn’t expect' },
  income: { label: 'Money in', hint: 'Pay, benefits, maintenance, a refund' },
  skip: { label: 'Not spending', hint: 'A transfer between your own accounts' },
};

const GROCERY = /tesco|sainsbury|asda|aldi|lidl|morrisons|waitrose|co ?op|iceland|m&s|marks|ocado|farmfoods|spar\b/;
const FUEL = /shell|esso|texaco|\bbp\b|petrol|fuel|gulf|jet\b/;
const TRANSFER = /transfer|\btfr\b|to savings|from savings|own account|\bpot\b|isa\b/;
const budgetFor = (key, budgets) => {
  const named = re => budgets.find(b => re.test(b.name.toLowerCase()) || re.test((b.ref || '').toLowerCase()));
  if (GROCERY.test(key)) return named(/food|grocer|shop|supermarket|tesco|sainsbury|asda|aldi|lidl|morrisons|waitrose/);
  if (FUEL.test(key)) return named(/fuel|petrol|car|travel|shell|esso|\bbp\b/);
  return budgets.find(b => b.ref === 'st:' + key);
};

/** How alike a transaction is to a planned item: payee name and amount (or one of its parts). */
function billScore(tx, key, item) {
  const ik = item.ref?.startsWith('st:') ? item.ref.slice(3).replace(/^in:/, '') : payeeKey(item.name);
  const kw = key.split(' ').filter(w => w.length > 2), iw = ik.split(' ').filter(w => w.length > 2);
  const nameHit = ik && (ik === key || kw.some(w => iw.includes(w)));
  const amt = Math.abs(tx.amount);
  const near = a => Math.abs(a - amt) <= Math.max(1, a * 0.15);
  const amountHit = near(item.amount) || (item.parts || []).some(pt => near(pt.amount));
  return (nameHit ? 2 : 0) + (amountHit ? 1 : 0);
}

/** A learned rule for this payee: the same name, or one that starts with the other ('costa coffee' / 'costa coffee leeds'). */
function findRule(rules, key) {
  if (rules[key]) return rules[key];
  const hit = Object.keys(rules).filter(k => k.length > 3 && (key.startsWith(k + ' ') || k.startsWith(key + ' '))).sort((a, b) => b.length - a.length)[0];
  return hit ? rules[hit] : null;
}

/**
 * Sort transactions that haven't been sorted by hand. Order of evidence: a rule the person taught us for this payee,
 * then a matching planned bill (name, and ideally amount), a budget (supermarkets, fuel), transfers, money in.
 * Anything left is unsorted, for the person to decide. Returns new transaction objects.
 */
export function autoSort(plan, transactions = plan.transactions || []) {
  const items = (plan.items || []).filter(i => i.status !== 'cancelled');
  const bills = items.filter(i => i.tier !== 'income' && i.tier !== 'buffer');
  const budgets = items.filter(i => i.tier === 'buffer');
  const incomes = items.filter(i => i.tier === 'income');
  const rules = plan.sortRules || {};
  return transactions.map(tx => {
    if (tx.sort && !tx.sort.auto) return tx;
    const key = payeeKey(tx.description);
    const rule = findRule(rules, key);
    let sort = null;
    if (rule && (!rule.itemId || items.some(i => i.id === rule.itemId))) sort = { kind: rule.kind, itemId: rule.itemId };
    else if (tx.amount > 0) {
      const inc = incomes.map(i => [i, billScore(tx, key, i)]).filter(([, s]) => s >= 2).sort((a, b) => b[1] - a[1])[0];
      sort = TRANSFER.test(key) ? { kind: 'skip' } : { kind: 'income', itemId: inc?.[0].id };
    } else if (TRANSFER.test(key)) sort = { kind: 'skip' };
    else {
      const best = bills.map(i => [i, billScore(tx, key, i)]).filter(([, s]) => s >= 2).sort((a, b) => b[1] - a[1])[0];
      const budget = !best && budgetFor(key, budgets);
      if (best) sort = { kind: 'bill', itemId: best[0].id };
      else if (budget) sort = { kind: 'budget', itemId: budget.id };
    }
    return { ...tx, sort: sort ? { ...sort, auto: true } : null };
  });
}

/** The person sorted one: remember it for this payee, and sort the other unsorted ones from the same payee the same way. */
export function sortOne(plan, txId, sort) {
  const tx = plan.transactions.find(t => t.id === txId);
  const key = payeeKey(tx.description);
  const rules = { ...(plan.sortRules || {}), [key]: { kind: sort.kind, itemId: sort.itemId } };
  let alsoSorted = 0;
  const transactions = plan.transactions.map(t => {
    if (t.id === txId) return { ...t, sort: { kind: sort.kind, itemId: sort.itemId } };
    if ((!t.sort || t.sort.auto) && payeeKey(t.description) === key && Math.sign(t.amount) === Math.sign(tx.amount)) {
      if (!t.sort) alsoSorted++;
      return { ...t, sort: { kind: sort.kind, itemId: sort.itemId, auto: true } };
    }
    return t;
  });
  return { transactions, sortRules: rules, alsoSorted };
}

/**
 * What the statement says about the plan: per budget, what's really spent a month; how much unplanned spending there
 * is a month (and on what); bills whose latest amount differs from the plan; and this month's budget use so far.
 */
export function insights(plan, from = today()) {
  const tx = plan.transactions || [];
  if (!tx.length) return null;
  const dates = tx.map(t => t.date).sort();
  const months = Math.max(1, daysBetween(dates[0], dates.at(-1)) / (365.25 / 12));
  const out = (kind, id) => tx.filter(t => t.amount < 0 && t.sort?.kind === kind && (!id || t.sort.itemId === id));
  const sum = list => list.reduce((s, t) => s + Math.abs(t.amount), 0);
  const items = plan.items || [];
  const budgets = items.filter(i => i.tier === 'buffer' && i.status !== 'cancelled').map(b => {
    const spent = out('budget', b.id);
    return { id: b.id, name: b.name, planned: monthly(b), actual: sum(spent) / months, count: spent.length };
  }).filter(b => b.count);
  const unplannedList = out('unplanned');
  const byPayee = new Map();
  for (const t of unplannedList) { const k = t.description; byPayee.set(k, (byPayee.get(k) || 0) + Math.abs(t.amount)); }
  const bills = items.filter(i => i.tier !== 'buffer' && i.tier !== 'income' && i.status !== 'cancelled').map(b => {
    const paid = out('bill', b.id).sort((x, y) => x.date.localeCompare(y.date));
    const latest = paid.length ? Math.abs(paid.at(-1).amount) : null;
    return { id: b.id, name: b.name, planned: b.amount, latest, count: paid.length };
  }).filter(b => b.latest != null && Math.abs(b.latest - b.planned) > Math.max(1, b.planned * 0.05) && !(items.find(i => i.id === b.id)?.parts?.length));
  const monthStart = startOfMonth(from);
  const thisMonth = {};
  for (const t of tx) if (t.date >= monthStart && t.date <= from && t.amount < 0 && t.sort?.kind === 'budget' && t.sort.itemId) thisMonth[t.sort.itemId] = (thisMonth[t.sort.itemId] || 0) + Math.abs(t.amount);
  return {
    from: dates[0], to: dates.at(-1), months, count: tx.length,
    unsorted: tx.filter(t => !t.sort).length, auto: tx.filter(t => t.sort?.auto).length,
    budgets, bills, thisMonth,
    unplanned: { monthly: sum(unplannedList) / months, count: unplannedList.length, top: [...byPayee.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, total]) => ({ name, total })) },
  };
}

const ADHOC = /\b(ad ?-?hoc|unplanned|one-?off|misc|miscellaneous|other|random)\b/i;
const TRANSFER_WORDS = /\b(transfer|to savings|from savings|own account|not spending)\b/i;

/**
 * Sort by the category column of a CSV, if it has one: a bill or budget named in the plan attaches to it; 'ad hoc',
 * 'unplanned' or 'one-off' is unplanned; income words are money in; 'transfer' isn't spending. Unrecognised
 * categories are left for the person to sort. Returns { transactions, matched, unmatched: [category names] }.
 */
export function sortByCategory(plan, transactions) {
  const items = (plan.items || []).filter(i => i.status !== 'cancelled');
  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const exact = c => items.find(i => norm(i.name) === norm(c));
  const partial = c => { const n = norm(c); return n.length > 2 ? items.find(i => norm(i.name).includes(n) || n.includes(norm(i.name))) : null; };
  const incomeFor = t => items.filter(i => i.tier === 'income').find(i => norm(t.description).includes(norm(i.name)) || norm(i.name).includes(norm(t.description)));
  let matched = 0;
  const unmatched = new Set();
  const out = transactions.map(t => {
    if (!t.category) return t;
    // A bill or budget named exactly, then the special words, then a bill or budget whose name contains it.
    const asItem = item => ({ kind: item.tier === 'income' ? 'income' : item.tier === 'buffer' ? 'budget' : 'bill', itemId: item.id });
    let sort = null, item = exact(t.category);
    if (item) sort = asItem(item);
    else if (TRANSFER_WORDS.test(t.category)) sort = { kind: 'skip' };
    else if (ADHOC.test(t.category)) sort = { kind: 'unplanned' };
    else if (INCOME_WORDS.test(t.category) || t.amount > 0) { const inc = incomeFor(t); sort = { kind: 'income', ...(inc ? { itemId: inc.id } : {}) }; }
    else if ((item = partial(t.category))) sort = asItem(item);
    else if (/\bbudget\b/i.test(t.category)) { const b = items.find(i => i.tier === 'buffer' && !i.cushion); if (b) sort = { kind: 'budget', itemId: b.id }; }
    if (sort) { matched++; return { ...t, sort }; }
    unmatched.add(t.category);
    return t;
  });
  return { transactions: out, matched, unmatched: [...unmatched] };
}
