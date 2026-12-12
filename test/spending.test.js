import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoSort, sortOne, insights } from '../src/spending.js';
import { normalisePlan, cleanItem } from '../src/model.js';

const plan = () => ({
  items: [
    cleanItem({ id: 'rent', name: 'Rent', amount: 925, tier: 'must', ref: 'st:landlord rent' }),
    cleanItem({ id: 'energy', name: 'Octopus Energy', amount: 96, tier: 'must' }),
    cleanItem({ id: 'food', name: 'Food shop', amount: 80, frequency: 'weekly', tier: 'buffer' }),
    cleanItem({ id: 'pay', name: 'Acme Salary', amount: 1890, tier: 'income' }),
  ],
  transactions: [
    { id: 't1', date: '2026-11-01', description: 'SO LANDLORD RENT REF 4471', amount: -925 },
    { id: 't2', date: '2026-11-03', description: 'DD OCTOPUS ENERGY', amount: -112 },
    { id: 't3', date: '2026-11-07', description: 'CARD PAYMENT TO TESCO STORES 2041', amount: -76.4 },
    { id: 't4', date: '2026-11-08', description: 'CARD PAYMENT TO COSTA COFFEE', amount: -4.2 },
    { id: 't5', date: '2026-11-21', description: 'CARD PAYMENT TO COSTA COFFEE', amount: -3.9 },
    { id: 't6', date: '2026-11-28', description: 'BGC ACME LTD SALARY', amount: 1890 },
    { id: 't7', date: '2026-11-29', description: 'TRANSFER TO SAVINGS', amount: -200 },
    { id: 't8', date: '2026-12-05', description: 'CARD PAYMENT TO TESCO STORES 2041', amount: -81 },
  ],
});

test('auto-sorts bills, budgets, income and transfers, and leaves the rest', () => {
  const p = plan(); p.transactions = autoSort(p);
  const k = id => p.transactions.find(t => t.id === id).sort;
  assert.deepEqual([k('t1').kind, k('t1').itemId], ['bill', 'rent']);
  assert.deepEqual([k('t2').kind, k('t2').itemId], ['bill', 'energy'], 'name match even though the amount changed');
  assert.deepEqual([k('t3').kind, k('t3').itemId], ['budget', 'food']);
  assert.deepEqual([k('t6').kind, k('t6').itemId], ['income', 'pay']);
  assert.equal(k('t7').kind, 'skip');
  assert.equal(k('t4'), null, 'Costa is for the person to decide');
});

test('sorting one teaches the payee and sorts its twins', () => {
  const p = plan(); p.transactions = autoSort(p);
  const r = sortOne(p, 't4', { kind: 'unplanned' });
  assert.equal(r.alsoSorted, 1);
  assert.equal(r.transactions.find(t => t.id === 't5').sort.kind, 'unplanned');
  assert.equal(r.transactions.find(t => t.id === 't4').sort.auto, undefined, 'the one the person chose is not marked auto');
  const again = autoSort({ ...p, sortRules: r.sortRules }, [{ id: 'n', date: '2026-12-09', description: 'COSTA COFFEE LEEDS', amount: -5 }]);
  assert.equal(again[0].sort.kind, 'unplanned', 'remembered for next time');
});

test('insights: real budget cost, unplanned a month, bills that changed, this month so far', () => {
  const p = plan(); p.transactions = autoSort(p);
  Object.assign(p, sortOne(p, 't4', { kind: 'unplanned' }));
  const i = insights(p, '2026-12-12');
  assert.equal(i.unsorted, 0);
  assert.equal(i.budgets[0].name, 'Food shop');
  assert.ok(i.unplanned.monthly > 0 && i.unplanned.top[0].name.includes('COSTA'));
  assert.deepEqual(i.bills.map(b => [b.name, b.latest]), [['Octopus Energy', 112]]);
  assert.equal(i.thisMonth.food, 81);
});

test('transactions and rules survive cleaning; junk is dropped', () => {
  const p = normalisePlan({ format: 'finance-canvas', version: 1, transactions: [{ date: '2026-11-01', description: 'X', amount: -5, sort: { kind: 'unplanned', auto: true } }, { date: 'bad', amount: 1 }, { date: '2026-11-02', amount: 0 }], sortRules: { costa: { kind: 'unplanned' }, x: { kind: 'nope' } } });
  assert.equal(p.transactions.length, 1);
  assert.deepEqual(p.transactions[0].sort, { kind: 'unplanned', auto: true });
  assert.deepEqual(p.sortRules, { costa: { kind: 'unplanned' } });
});

import { sortByCategory } from '../src/spending.js';
test('a category column sorts into bills, budgets, unplanned, income and transfers', () => {
  const p = plan();
  const tx = [
    { id: 'a', date: '2026-12-05', description: 'Octopus', amount: -112, category: 'Octopus Energy' },
    { id: 'b', date: '2026-12-06', description: 'Tesco', amount: -60, category: 'Food shop' },
    { id: 'c', date: '2026-12-06', description: 'Costa', amount: -4, category: 'ad-hoc' },
    { id: 'd', date: '2026-12-06', description: 'Savings', amount: -100, category: 'Transfer' },
    { id: 'g', date: '2026-12-06', description: 'Bank', amount: -50, category: 'Transfer' },
    { id: 'e', date: '2026-11-28', description: 'Acme', amount: 1890, category: 'Salary' },
    { id: 'f', date: '2026-12-07', description: 'Vet', amount: -80, category: 'Pets' },
  ];
  p.items.push(cleanItem({ id: 'jt', name: 'Joint account transfer', amount: 200, tier: 'must' }));
  const r = sortByCategory(p, tx);
  const k = id => r.transactions.find(t => t.id === id).sort;
  assert.deepEqual([k('a').kind, k('a').itemId], ['bill', 'energy']);
  assert.deepEqual([k('b').kind, k('b').itemId], ['budget', 'food']);
  assert.equal(k('c').kind, 'unplanned');
  assert.equal(k('d').kind, 'skip', 'Transfer is not spending, even with a bill called "Joint account transfer"');
  assert.deepEqual([k('e').kind, k('e').itemId], ['income', 'pay']);
  assert.equal(k('f'), undefined);
  assert.deepEqual(r.unmatched, ['Pets']);
});
