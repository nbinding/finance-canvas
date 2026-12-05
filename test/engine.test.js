import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, occurrences, amountIn, monthly, runway, describeRunway, stability, periods, project, liquid } from '../src/engine.js';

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

test('liquid counts cash and savings, takes off credit card balances, ignores loans', () => {
  const p = plan({ accounts: [
    { type: 'current', balance: 1200, status: 'confirmed' },
    { type: 'savings', balance: 800, status: 'confirmed' },
    { type: 'credit', balance: 300, status: 'confirmed' },
    { type: 'loan', balance: 5000, status: 'confirmed' },
    { type: 'current', balance: 999, status: 'proposed' },
  ] });
  assert.equal(liquid(p), 1700);
  assert.equal(liquid(p, { includeProposed: true }), 2699);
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
