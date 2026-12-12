import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drill, weekLabel, goneEarlier, spreadAmount, balanceToday, checks, addDays, addMonths, occurrences, amountIn, monthly, runway, describeRunway, stability, periods, project, liquid, payCycle, answers, dailyBalances } from '../src/engine.js';

const item = o => ({ id: 'x', name: 'x', amount: 100, frequency: 'monthly', tier: 'must', status: 'confirmed', ...o });
const plan = o => ({ settings: { inflation: 0 }, accounts: [], items: [], events: [], ...o });

test('addMonths clamps to the end of shorter months without drifting', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2027-01-31', 2), '2027-03-31');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
});

test('occurrences follow the anchor date, before and after it', () => {
  const rent = item({ nextDate: '2027-01-15' });
  assert.deepEqual(occurrences(rent, '2026-12-01', '2027-03-01'), ['2026-12-15', '2027-01-15', '2027-02-15']);
  const weekly = item({ frequency: 'weekly', nextDate: '2027-01-04' });
  assert.equal(occurrences(weekly, '2027-01-01', '2027-02-01').length, 4);
  assert.equal(occurrences(item({}), '2027-01-01', '2027-02-01'), null);
});

test('occurrences respect start and end dates', () => {
  const ends = item({ nextDate: '2027-01-01', endDate: '2027-03-01' });
  assert.equal(occurrences(ends, '2027-01-01', '2028-01-01').length, 3);
  const starts = item({ nextDate: '2027-01-01', startDate: '2027-06-01' });
  assert.equal(occurrences(starts, '2027-01-01', '2028-01-01').length, 7);
});

test('amountIn uses real dates for short periods and averages for long ones', () => {
  const rent = item({ amount: 950, nextDate: '2027-01-15' });
  assert.equal(amountIn(rent, '2027-01-11', '2027-01-18'), 950);
  assert.equal(amountIn(rent, '2027-01-18', '2027-01-25'), 0);
  assert.ok(Math.abs(amountIn(rent, '2027-01-01', '2028-01-01') - 950 * 12) < 15);
  assert.equal(amountIn(item({ frequency: 'once', amount: 3000, nextDate: '2027-03-01' }), '2027-01-01', '2027-12-31'), 3000);
});

test('monthly converts frequencies', () => {
  assert.ok(Math.abs(monthly(item({ frequency: 'weekly', amount: 12 })) - 52) < 1e-9);
  assert.equal(monthly(item({ frequency: 'annual', amount: 120 })), 10);
  assert.equal(monthly(item({ frequency: 'once' })), 0);
});

test('liquid counts cash and savings (overdrawn is negative) and leaves debts to their repayments', () => {
  const p = plan({ accounts: [
    { type: 'current', balance: 1200, status: 'confirmed' },
    { type: 'savings', balance: 800, status: 'confirmed' },
    { type: 'current', balance: -150, status: 'confirmed' },
    { type: 'credit', balance: 6900, status: 'confirmed' },
    { type: 'loan', balance: 5000, status: 'confirmed' },
    { type: 'current', balance: 999, status: 'proposed' },
  ] });
  assert.equal(liquid(p), 1850, 'card and loan debts are not taken off: their repayments are planned');
  assert.equal(liquid(p, { includeProposed: true }), 2849);
  p.accounts[3] = { ...p.accounts[3], balance: 300, countOwed: true };
  assert.equal(liquid(p), 1550, 'a card can opt in to being taken off');
});

test('runway = money available / monthly shortfall on essentials', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 3000, status: 'confirmed' }],
    items: [item({ amount: 1500, tier: 'must' }), item({ amount: 500, tier: 'buffer' }), item({ amount: 1000, tier: 'income' }), item({ amount: 50, tier: 'nice' })],
  });
  const r = runway(p);
  assert.equal(r.shortfall, 1000);
  assert.equal(r.months, 3);
  assert.match(describeRunway(r), /about 13 weeks|about 3 months/);
  assert.match(describeRunway(runway(plan({ items: p.items }))), /Add what’s in your accounts/);
});

test('runway is unlimited when income covers essentials, and ignores proposed items', () => {
  const p = plan({ items: [item({ amount: 500 }), item({ amount: 800, tier: 'income' }), item({ amount: 900, status: 'proposed' })] });
  assert.equal(runway(p).months, Infinity);
  assert.notEqual(runway(p, { includeProposed: true }).months, Infinity);
});

test('stability needs essentials covered (or 3 months) and no suggestions waiting', () => {
  const base = { items: [item({ amount: 500 }), item({ amount: 800, tier: 'income' })] };
  assert.equal(stability(plan(base)).stable, true);
  assert.equal(stability(plan({ items: [...base.items, item({ status: 'proposed' })] })).stable, false);
  assert.equal(stability(plan({ items: [item({ amount: 500 })] })).stable, false);
});

test('periods per horizon', () => {
  assert.equal(periods('now', '2026-12-05').length, 13);
  assert.equal(periods('now', '2026-12-05')[0].start, '2026-12-05');
  assert.equal(periods('now', '2026-12-05')[1].start, '2026-12-07');
  assert.equal(periods('year', '2026-12-05')[0].start, '2026-12-05');
  assert.equal(periods('year', '2026-12-05')[1].start, '2027-01-01');
  assert.equal(periods('five', '2026-12-05').length, 5);
  assert.equal(periods('lifetime', '2026-12-05').length, 8);
});

test('project carries the balance forward and includes events', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }],
    items: [item({ amount: 1000, nextDate: '2027-01-01' }), item({ amount: 800, tier: 'income', nextDate: '2027-01-01' })],
    events: [{ id: 'e', name: 'Settlement', date: '2027-02-10', amount: 5000, direction: 'in', status: 'confirmed' }],
  });
  const rows = project(p, 'year', '2027-01-01');
  assert.equal(rows[0].net, -200);
  assert.equal(rows[0].balance, 800);
  assert.equal(rows[1].balance, 800 - 200 + 5000);
  assert.equal(rows[0].tiers.must.items[0].amount, 1000);
  assert.deepEqual(rows[0].tiers.must.items[0].dates, ['2027-01-01']);
  assert.equal(rows[0].opening, 1000);
  assert.equal(rows[1].opening, 800);
});

test('project applies inflation from the second year', () => {
  const p = plan({ settings: { inflation: 0.1 }, items: [item({ amount: 100, nextDate: '2027-01-01' })] });
  const rows = project(p, 'five', '2027-01-01');
  assert.ok(Math.abs(rows[1].out / rows[0].out - 1.1) < 0.01);
});

test('weeks are always Monday to Sunday, even given a pay cycle', () => {
  const pay = item({ tier: 'income', frequency: 'four-weekly', nextDate: '2026-12-19' });
  const ps = periods('now', '2026-12-05', payCycle(pay));
  assert.equal(ps.length, 13);
  assert.equal(ps[1].start, '2026-12-07');
  assert.equal(payCycle(item({ frequency: 'annual', nextDate: '2027-01-01' })), null);
});

test('one-off changes: paid and skipped stop counting, amounts and dates can change', () => {
  const rent = item({ id: 'rent', amount: 900, nextDate: '2027-01-01' });
  const base = plan({ items: [rent], accounts: [{ type: 'current', balance: 5000, status: 'confirmed' }] });
  const ov = o => ({ ...base, overrides: { rent: o } });
  const total = (p, i) => project(p, 'year', '2027-01-01')[i].tiers.must?.total ?? 0;
  assert.equal(total(base, 0), 900);
  assert.equal(total(ov({ '2027-01-01': { status: 'skipped' } }), 0), 0);
  assert.equal(total(ov({ '2027-01-01': { status: 'paid' } }), 0), 0);
  assert.equal(total(ov({ '2027-01-01': { amount: 450 } }), 0), 450);
  const moved = ov({ '2027-01-01': { date: '2027-02-10' } });
  assert.equal(total(moved, 0), 0);
  assert.equal(total(moved, 1), 1800, 'Feb now has the moved January payment and its own');
  const row = project(moved, 'year', '2027-01-01')[1].tiers.must.items[0];
  assert.deepEqual(row.payments.map(p => [p.orig, p.date]), [['2027-01-01', '2027-02-10'], ['2027-02-01', '2027-02-01']]);
});

test('what-if exclusions and the three answers', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 500, status: 'confirmed' }],
    items: [item({ id: 'rent', amount: 900, nextDate: '2026-12-07' }), item({ id: 'gym', amount: 40, tier: 'cancel', nextDate: '2026-12-08' }), item({ id: 'pay', amount: 1200, tier: 'income', nextDate: '2026-12-29' })],
  });
  const a = answers(p, '2026-12-05');
  assert.equal(a.mustNow, 0, 'nothing must-pay this (partial) week');
  assert.equal(a.lowest.balance, 500 - 900 - 40);
  assert.equal(a.lowest.date, '2026-12-08');
  assert.equal(a.couldStop, 40);
  const b = answers(p, '2026-12-05', { exclude: new Set(['gym']) });
  assert.equal(b.lowest.balance, 500 - 900);
  assert.equal(b.couldStop, 0);
  assert.equal(b.stopped, 40);
  assert.equal(answers(plan({ items: p.items }), '2026-12-05').lowest, null, 'no lowest point without accounts');
});

test('daily balances land payments on their day and match the period totals', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }],
    items: [item({ id: 'rent', amount: 900, nextDate: '2026-12-09' }), item({ id: 'pay', amount: 1500, tier: 'income', nextDate: '2026-12-11' })],
  });
  const ps = periods('now', '2026-12-05');
  const days = dailyBalances(p, ps);
  assert.equal(days[0].date, '2026-12-05');
  assert.equal(days.find(d => d.date === '2026-12-09').balance, 100);
  assert.deepEqual(days.find(d => d.date === '2026-12-09').moves, [{ name: 'x', amount: -900 }]);
  assert.equal(days.find(d => d.date === '2026-12-11').balance, 1600);
  const rows = project(p, 'now', '2026-12-05');
  for (const r of rows) assert.equal(days.find(d => d.date === addDays(r.end, -1)).balance, r.balance, 'last day of each week = week balance');
  // The week ending 13 Dec ends at £1,600, but the lowest point was £100 on the 9th
  assert.equal(answers(p, '2026-12-05').lowest.balance, 100);
  assert.equal(dailyBalances(p, periods('five', '2026-12-05')), null, 'long periods have no daily line');
});

test('balances entered days ago are rolled forward to today', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed', asOf: '2026-12-01' }],
    items: [item({ id: 'rent', amount: 900, nextDate: '2026-12-03' }), item({ id: 'gym', amount: 40, tier: 'cancel', nextDate: '2026-12-05' }), item({ id: 'pay', amount: 1500, tier: 'income', nextDate: '2026-12-20' })],
  });
  const bt = balanceToday(p, '2026-12-05');
  assert.equal(bt.amount, 100, 'rent on the 3rd has gone; gym is due today, so it is in the first week instead');
  assert.deepEqual(bt.moves.map(m => m.name), ['x']);
  assert.equal(project(p, 'now', '2026-12-05')[0].opening, 100);
  const paid = { ...p, overrides: { rent: { '2026-12-03': { status: 'paid' } } } };
  assert.equal(balanceToday(paid, '2026-12-05').amount, 1000, 'marked paid means the balance already includes it');
  assert.equal(balanceToday(p, '2026-12-01').amount, 1000, 'nothing to roll on the day it was entered');
});

test('checks find what could make the weeks wrong', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed', asOf: '2026-11-28' }],
    items: [item({ id: 'ct', name: 'Council tax', amount: 150 }), item({ id: 's', name: 'Suggested', amount: 20, status: 'proposed', nextDate: '2026-12-10' }), item({ id: 'o', name: 'Deposit', frequency: 'once', amount: 500 })],
  });
  const ids = checks(p, '2026-12-05').map(c => c.id);
  assert.deepEqual(ids, ['stale', 'proposed', 'undated', 'once', 'everyday']);
  assert.equal(checks(p, '2026-12-05').find(c => c.id === 'proposed').monthlyOut, 20);
});

test('suggestions can be previewed as if confirmed', () => {
  const p = plan({ accounts: [{ type: 'current', balance: 500, status: 'confirmed' }], items: [item({ id: 'a', amount: 100, nextDate: '2026-12-08', status: 'proposed' })] });
  assert.equal(project(p, 'now', '2026-12-05')[1].balance, 500);
  assert.equal(project(p, 'now', '2026-12-05', { includeProposed: true })[1].balance, 400);
});

test('three balances: bills only (true), with budgets, and all in with buffers', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }],
    items: [
      item({ id: 'rent', amount: 600, nextDate: '2026-12-08' }),
      item({ id: 'food', amount: 80, tier: 'buffer', frequency: 'weekly', nextDate: '2026-12-07' }),
      item({ id: 'cush', amount: 50, tier: 'buffer', frequency: 'weekly', nextDate: '2026-12-07', cushion: true }),
    ],
  });
  const w = project(p, 'now', '2026-12-05')[1]; // w/c 7 Dec
  assert.equal(w.outBills, 600); assert.equal(w.outBudgets, 80); assert.equal(w.outBuffers, 50);
  assert.equal(w.balanceBills, 400);
  assert.equal(w.balanceBudgets, 320);
  assert.equal(w.balance, 270);
  assert.equal(project(p, 'now', '2026-12-05')[2].openingBills, 400, 'each balance carries on from its own last week');
  const d = dailyBalances(p, periods('now', '2026-12-05')).find(x => x.date === '2026-12-13');
  assert.deepEqual([d.bills, d.budgets, d.balance], [400, 320, 270]);
  const a = answers(p, '2026-12-05');
  assert.ok(a.lowest.balance > a.lowestAll.balance, 'the true balance is never lower than all in');
  assert.equal(answers({ ...p, settings: { second: 'budgets' } }, '2026-12-05').lowestAll.balance, a.rows.reduce((m, r) => Math.min(m, r.balanceBudgets), Infinity));
});

test('an undated bill marked as already paid this month is not charged again', () => {
  const ct = item({ id: 'ct', name: 'Council tax', amount: 150 }); // no date: spread evenly
  const p = plan({ accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }], items: [ct] });
  const dec = project(p, 'year', '2026-12-05')[0];
  assert.ok(dec.outBills > 120, 'spread over the rest of December: ' + dec.outBills);
  const paid = { ...p, overrides: { ct: { '2026-12': { status: 'paid' } } } };
  const dec2 = project(paid, 'year', '2026-12-05')[0];
  assert.equal(dec2.outBills, 0);
  assert.equal(dec2.balanceBills, 1000);
  assert.ok(project(paid, 'year', '2026-12-05')[1].outBills > 140, 'January still counts');
  assert.equal(dec2.tiers.must.items[0].paidMonths, true);
  assert.equal(spreadAmount(paid, ct, '2026-12-20', '2027-01-03').toFixed(2), (150 / (365.25 / 12) * 2).toFixed(2), 'only the January days');
});

test('payments earlier this month are listed as already gone', () => {
  const p = plan({ items: [item({ id: 'rent', name: 'Rent', amount: 900, nextDate: '2026-12-01' }), item({ id: 'pay', name: 'Pay', amount: 2000, tier: 'income', nextDate: '2026-12-28' })] });
  assert.deepEqual(goneEarlier(p, '2026-12-05', 'year').map(g => [g.name, g.date]), [['Rent', '2026-12-01']]);
  assert.equal(project(p, 'year', '2026-12-05')[0].outBills, 0, 'rent on the 1st is not counted again in December');
});

test('pay months run payday to payday on the Months view', () => {
  const pay = item({ id: 'pay', tier: 'income', amount: 4000, nextDate: '2026-12-28' });
  const ps = periods('year', '2026-12-05', payCycle(pay));
  assert.equal(ps.length, 12);
  assert.deepEqual([ps[0].natural, ps[0].start, ps[0].end], ['2026-11-28', '2026-12-05', '2026-12-28']);
  assert.deepEqual([ps[1].start, ps[1].end], ['2026-12-28', '2027-01-28']);
  const p = plan({ accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }], items: [pay, item({ id: 'rent', amount: 900, nextDate: '2027-01-01' })] });
  const rows = project(p, 'year', '2026-12-05', { cycle: payCycle(pay) });
  assert.equal(rows[0].balance, 1000, 'nothing due before payday');
  assert.equal(rows[1].in, 4000);
  assert.equal(rows[1].out, 900, 'January rent is paid from the December salary');
  assert.equal(rows[1].balance, 4100, 'closes the day before the next pay');
  assert.equal(periods('year', '2026-12-05', payCycle(item({ tier: 'income', frequency: 'weekly', nextDate: '2026-12-11' })))[0].natural, '2026-12-01', 'weekly pay keeps calendar months');
  assert.equal(goneEarlier(plan({ items: [item({ id: 'r', name: 'Rent', amount: 900, nextDate: '2026-11-30' })] }), '2026-12-05', 'year', '2026-11-28').length, 1, 'since payday, not since the 1st');
});

test('a month opens into its weeks in place, and balances still run across', () => {
  const p = plan({ accounts: [{ type: 'current', balance: 1000, status: 'confirmed' }], items: [item({ id: 'rent', amount: 600, nextDate: '2027-01-15' })] });
  const closed = project(p, 'year', '2026-12-12');
  const open = project(p, 'year', '2026-12-12', { drill: new Set([1]) });
  const jan = open.filter(r => r.parent === 1);
  assert.deepEqual(jan.map(r => r.label), ['1–3 Jan', '4–10 Jan', '11–17 Jan', '18–24 Jan', '25–31 Jan']);
  assert.equal(jan.find(r => r.label === '11–17 Jan').out, 600);
  assert.equal(jan.at(-1).balance, closed[1].balance, 'the last week ends where the month did');
  assert.equal(open.at(-1).balance, closed.at(-1).balance);
  assert.equal(open[0].index, 0);
  assert.equal(weekLabel('2026-12-29', '2027-01-04'), '29 Dec – 4 Jan');
  assert.equal(drill([{ start: '2026-12-12', end: '2027-01-01' }], new Set([0]))[0].start, '2026-12-12', 'starts today, not last Monday');
});

import { netWorth, budgetLeft, pastWeeks } from '../src/engine.js';

test('net worth: everything you have minus everything you owe; only everyday money and savings are spendable', () => {
  const p = plan({ accounts: [
    { type: 'current', balance: 1200, status: 'confirmed' }, { type: 'savings', balance: 3000, status: 'confirmed' },
    { type: 'pension', balance: 40000, status: 'confirmed' }, { type: 'property', balance: 250000, status: 'confirmed' },
    { type: 'mortgage', balance: 180000, status: 'confirmed' }, { type: 'credit', balance: 600, limit: 2000, status: 'confirmed' },
  ] });
  const w = netWorth(p);
  assert.equal(w.have, 294200); assert.equal(w.owe, 180600); assert.equal(w.total, 113600); assert.equal(w.creditAvailable, 1400);
  assert.equal(liquid(p), 4200, 'pensions, property and debts are not money to spend');
});

test('a balance typed in for a past day becomes the starting point, rolled forward', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 2000, status: 'confirmed', asOf: '2026-11-20' }],
    items: [item({ id: 'rent', amount: 900, nextDate: '2026-12-01' })],
    checkpoints: [{ date: '2026-11-29', amount: 1500 }],
  });
  const bt = balanceToday(p, '2026-12-05');
  assert.equal(bt.base, 1500);
  assert.equal(bt.amount, 600, 'from 1,500 on the 29th, rent on the 1st has gone');
  assert.equal(project(p, 'now', '2026-12-05')[0].opening, 600);
});

test('past weeks use the statement where it covers them and meet today exactly', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed', asOf: '2026-12-05' }],
    items: [item({ id: 'rent', name: 'Rent', amount: 900, nextDate: '2026-12-01' }), item({ id: 'food', name: 'Food', amount: 70, frequency: 'weekly', tier: 'buffer', nextDate: '2026-11-07' })],
    transactions: [
      { id: 'a', date: '2026-11-23', description: 'RENT', amount: -900, sort: { kind: 'bill', itemId: 'rent' } },
      { id: 'b', date: '2026-11-25', description: 'COSTA', amount: -4.5, sort: { kind: 'unplanned' } },
      { id: 'c', date: '2026-11-26', description: 'TO SAVINGS', amount: -100, sort: { kind: 'skip' } },
    ],
    checkpoints: [{ date: '2026-11-22', amount: 1700 }],
  });
  assert.deepEqual(pastWeeks('2026-12-05', 2).map(w => w.label), ['16–22 Nov', '23–29 Nov', 'Earlier this week']);
  const rows = project(p, 'now', '2026-12-05', { pastWeeks: 2 });
  const w = rows.find(r => r.label === '23–29 Nov');
  assert.equal(w.past, true); assert.equal(w.actual, true);
  assert.equal(w.out, 974.5, 'rent and Costa from the statement (not the transfer), plus the food shop on the 28th, after the statement ends');
  assert.equal(w.estimated, true);
  assert.deepEqual(w.tiers.must.items.map(i => [i.name, i.amount, i.actual]), [['Rent', 900, true]]);
  assert.deepEqual(w.tiers.buffer.items.map(i => [i.name, !!i.actual]).sort(), [['Food', false], ['Unplanned', true]]);
  const first = rows.find(r => !r.past);
  assert.equal(rows[rows.indexOf(first) - 1].balance, first.opening, 'the last past period ends where today starts');
  const cpWeek = rows.find(r => r.label === '16–22 Nov');
  assert.equal(cpWeek.checkpoint.amount, 1700, 'the typed-in balance is shown on its week');
  assert.equal(typeof cpWeek.gap, 'number');
});

test('budget already spent this month comes off the rest of the month', () => {
  const p = plan({
    accounts: [{ type: 'current', balance: 1000, status: 'confirmed', asOf: '2026-12-12' }],
    items: [item({ id: 'food', name: 'Food', amount: 400, frequency: 'monthly', tier: 'buffer' })],
    transactions: [{ id: 'a', date: '2026-12-03', description: 'TESCO', amount: -300, sort: { kind: 'budget', itemId: 'food' } }],
  });
  const l = budgetLeft(p, '2026-12-12');
  assert.equal(l.get('food').spent, 300);
  const dec = project(p, 'year', '2026-12-12')[0];
  assert.ok(Math.abs(dec.outBuffers + dec.outBudgets - 100) < 0.5, `only £100 of the £400 is left to spend in December (got ${dec.outBudgets + dec.outBuffers})`);
  const jan = project(p, 'year', '2026-12-12')[1];
  assert.ok(Math.abs(jan.outBudgets + jan.outBuffers - 400) < 15, 'January is the full budget');
});

test('past weeks work with bills that have no date', () => {
  const p = plan({ accounts: [{ type: 'current', balance: 500, status: 'confirmed' }], items: [item({ id: 'ct', name: 'Council tax', amount: 150 })] });
  const past = project(p, 'now', '2026-12-12', { pastWeeks: 2 }).filter(r => r.past);
  const chip = past[0].tiers.must.items[0];
  assert.equal(chip.spread, true);
  assert.deepEqual(chip.months, ['2026-11']);
});
