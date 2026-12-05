import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, normalisePlan, mergeProposal, detect, cleanItem } from '../src/model.js';

test('a new plan round-trips through JSON', () => {
  const p = createPlan('Test');
  const back = normalisePlan(JSON.parse(JSON.stringify(p)));
  assert.equal(back.meta.name, 'Test');
  assert.equal(back.frames.length, p.frames.length);
});

test('normalise rejects other files and cleans bad values', () => {
  assert.throws(() => normalisePlan({ hello: 1 }), /isn’t a Finance Canvas/);
  const p = normalisePlan({ format: 'finance-canvas', version: 1, items: [{ name: '<b>x</b>'.repeat(50), amount: '£1,234.567', frequency: 'hourly', tier: 'mandatory', nextDate: '2027-13-40' }] });
  const i = p.items[0];
  assert.equal(i.name.length, 120);
  assert.equal(i.amount, 1234.57);
  assert.equal(i.frequency, 'monthly');
  assert.equal(i.tier, 'must');
  assert.equal(i.nextDate, undefined);
});

test('detect tells plans from proposals', () => {
  assert.equal(detect(createPlan()), 'plan');
  assert.equal(detect({ items: [] }), 'proposal');
  assert.throws(() => detect('nope'));
});

test('proposals arrive as proposed, dedupe by ref, and never overwrite confirmed items', () => {
  const plan = createPlan();
  plan.items.push(cleanItem({ name: 'Rent', amount: 950, frequency: 'monthly', tier: 'must' }));
  const proposal = { format: 'finance-canvas-proposal', items: [
    { ref: 'r1', name: 'Netflix', amount: 10.99, tier: 'nice' },
    { name: 'Rent', amount: 950, frequency: 'monthly' },
  ], lists: [{ title: 'Things to check', items: ['r1'] }] };
  const a = mergeProposal(plan, proposal);
  assert.equal(a.added, 2);
  assert.equal(a.skipped, 1);
  const netflix = a.plan.items.find(i => i.name === 'Netflix');
  assert.equal(netflix.status, 'proposed');
  assert.equal(netflix.source, 'assistant');
  assert.deepEqual(a.plan.frames.at(-1).members, [netflix.id]);
  const b = mergeProposal(a.plan, { items: [{ ref: 'r1', name: 'Netflix', amount: 12.99 }] });
  assert.equal(b.updated, 1);
  assert.equal(b.plan.items.find(i => i.ref === 'r1').amount, 12.99);
  assert.equal(plan.items.length, 1, 'original plan is untouched');
});

test('items keep a cleaned list of parts', () => {
  const i = cleanItem({ name: 'Apple', amount: 21.97, parts: [{ name: 'iCloud+', amount: '2.99' }, { name: '<script>', amount: -10.99 }, 'junk'] });
  assert.equal(i.parts.length, 3);
  assert.equal(i.parts[0].amount, 2.99);
  assert.equal(i.parts[1].amount, 10.99);
  assert.equal(i.parts[2].name, 'Part');
  assert.equal(cleanItem({ name: 'x', parts: [] }).parts, undefined);
});

test('overdrawn accounts stay negative; card debts stay positive', () => {
  const p = normalisePlan({ format: 'finance-canvas', version: 1, accounts: [{ name: 'Current', type: 'current', balance: '-£250.50' }, { name: 'Card', type: 'credit', balance: -900 }] });
  assert.equal(p.accounts[0].balance, -250.5);
  assert.equal(p.accounts[1].balance, 900);
});

test('sticky notes keep their text', () => {
  const p = normalisePlan({ format: 'finance-canvas', version: 1, frames: [{ id: 's1', kind: 'sticky', body: 'Call the council', order: 0 }] });
  assert.equal(p.frames[0].kind, 'sticky');
  assert.equal(p.frames[0].body, 'Call the council');
});

test('items in Budgets & buffers are budgets unless they look like a cushion', () => {
  assert.equal(cleanItem({ name: 'Food shop', tier: 'buffer' }).cushion, false);
  assert.equal(cleanItem({ name: 'Unexpected costs', tier: 'buffer' }).cushion, true);
  assert.equal(cleanItem({ name: 'Food shop', tier: 'buffer', cushion: true }).cushion, true);
  assert.equal(cleanItem({ name: 'Rent', tier: 'must' }).cushion, undefined);
});

test('month overrides for undated bills survive cleaning', () => {
  const p = normalisePlan({ format: 'finance-canvas', version: 1, overrides: { ct: { '2026-12': { status: 'paid' }, '2026-13': { status: 'paid' }, '2026-11': { amount: 5 } } } });
  assert.deepEqual(p.overrides, { ct: { '2026-12': { status: 'paid' } } });
});

test('an old second 12-month board is merged into the one zoomable board', () => {
  const p = normalisePlan({ format: 'finance-canvas', version: 1, frames: [
    { id: 'w', kind: 'board', horizon: 'now', title: 'The next 13 weeks', order: 0 },
    { id: 'y', kind: 'board', horizon: 'year', title: 'The next 12 months', order: 1 },
    { id: 'mine', kind: 'board', horizon: 'five', title: 'Retirement', order: 2 },
  ] });
  assert.deepEqual(p.frames.map(f => f.id), ['w', 'mine']);
  assert.equal(p.frames[0].title, '', 'title follows the zoom now');
  assert.equal(p.frames[1].title, 'Retirement');
});

test('assistant lists that repeat the rows are skipped; others are kept', () => {
  const r = mergeProposal(createPlan(), { items: [{ ref: 'a', name: 'Rent', amount: 900, tier: 'must' }], lists: [{ title: 'Fixed and hard to move', items: ['a'] }, { title: 'Could stop this week', items: ['a'] }, { title: 'Ask the solicitor', items: ['a'] }] });
  assert.equal(r.skippedLists, 2);
  assert.deepEqual(r.plan.frames.filter(f => f.kind === 'list').map(f => f.title), ['Ask the solicitor']);
});
