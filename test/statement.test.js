import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, parseDate, readCSV, readOFX, readPasted, payeeKey, findRegular } from '../src/statement.js';

test('CSV with quotes, commas in quotes and CRLF', () => {
  assert.deepEqual(parseCSV('a,b\r\n"x, y","he said ""hi"""\r\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
});

test('dates in UK formats', () => {
  for (const [v, want] of [['05/12/2026', '2026-12-05'], ['5-12-26', '2026-12-05'], ['2026-12-05', '2026-12-05'], ['05 Dec 2026', '2026-12-05'], ['5 December 2026', '2026-12-05'], ['20261205120000', '2026-12-05'], ['nonsense', null]]) assert.equal(parseDate(v), want, v);
});

test('reads a paid in / paid out CSV with a balance column', () => {
  const csv = 'Account statement\nDate,Type,Description,Paid out,Paid in,Balance\n01/12/2026,DD,OCTOPUS ENERGY,96.00,,1204.00\n28/11/2026,BGC,ACME LTD SALARY,,1890.00,1300.00\n';
  const { transactions, balance } = readCSV(csv);
  assert.deepEqual(transactions.map(t => t.amount), [-96, 1890]);
  assert.deepEqual(balance, { amount: 1204, date: '2026-12-01' });
});

test('reads a signed-amount CSV (Monzo / Starling style)', () => {
  const { transactions } = readCSV('Transaction ID,Date,Time,Type,Name,Emoji,Category,Amount\ntx1,05/12/2026,09:00,Card payment,Netflix,,Entertainment,-10.99\n');
  assert.deepEqual(transactions, [{ date: '2026-12-05', description: 'Netflix', amount: -10.99, category: 'Entertainment' }]);
});

test('reads OFX', () => {
  const ofx = '<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-925.00<NAME>RENT LANDLORD</STMTTRN><LEDGERBAL><BALAMT>1240.20<DTASOF>20261205</LEDGERBAL></OFX>';
  const r = readOFX(ofx);
  assert.equal(r.transactions[0].amount, -925);
  assert.deepEqual(r.balance, { amount: 1240.2, date: '2026-12-05' });
});

test('payee names group despite references and card details', () => {
  assert.equal(payeeKey('CARD PAYMENT TO NETFLIX.COM ON 05-12'), payeeKey('Card payment to NETFLIX.COM on 05-11'));
  assert.equal(payeeKey('DD OCTOPUS ENERGY REF 123456'), payeeKey('DD OCTOPUS ENERGY REF 998877'));
});

test('finds regular payments, income and everyday budgets', () => {
  const tx = [];
  for (const [m, d] of [['09', '01'], ['10', '01'], ['11', '01'], ['12', '01']]) tx.push({ date: `2026-${m}-${d}`, description: 'SO RENT LANDLORD', amount: -925 });
  for (const m of ['09', '10', '11']) tx.push({ date: `2026-${m}-28`, description: 'ACME LTD SALARY', amount: 1890 });
  for (const m of ['09', '10', '11']) tx.push({ date: `2026-${m}-15`, description: 'NETFLIX.COM', amount: -10.99 });
  for (let i = 0; i < 12; i++) tx.push({ date: `2026-${String(9 + Math.floor(i / 4)).padStart(2, '0')}-${String(3 + (i % 4) * 7).padStart(2, '0')}`, description: 'TESCO STORES 2041', amount: -(60 + i) });
  tx.push({ date: '2026-10-09', description: 'ONE OFF SHOP', amount: -40 });
  const found = findRegular(tx);
  const by = n => found.find(f => f.name.toLowerCase().includes(n));
  assert.equal(found[0].tier, 'income', 'income first');
  assert.deepEqual([by('acme').frequency, by('acme').amount, by('acme').nextDate], ['monthly', 1890, '2026-12-28']);
  assert.deepEqual([by('rent').tier, by('rent').nextDate], ['must', '2027-01-01']);
  assert.equal(by('netflix').tier, 'nice');
  assert.deepEqual([by('tesco').tier, by('tesco').frequency], ['buffer', 'weekly']);
  assert.equal(by('one off'), undefined, 'a single payment is not regular');
});

test('a simple CSV: merchant, description, positive amounts, category', () => {
  const csv = 'Date,Merchant,Description,Amount,Category\n05/12/2026,Octopus Energy,DD OCTOPUS,112.00,Octopus Energy\n06/12/2026,Costa,Card payment,4.20,Ad hoc\n28/11/2026,Acme,Salary,1890,Income\n';
  const { transactions } = readCSV(csv);
  assert.deepEqual(transactions.map(t => [t.description, t.amount, t.category]), [['Octopus Energy', -112, 'Octopus Energy'], ['Costa', -4.2, 'Ad hoc'], ['Acme', 1890, 'Income']]);
  assert.equal(transactions[0].detail, 'DD OCTOPUS');
});

test('pasted rows without a header: date, merchant, amount, category; positive amounts are money out unless income', () => {
  const r = readPasted('12/12/2026, Tesco, 40.50, Food shop\n11/12/2026,Costa,Coffee with Jo,3.20,Ad hoc\n10/12/2026, Sold bike, 120, Income\nnot a row');
  assert.deepEqual(r.transactions.map(t => [t.date, t.description, t.amount, t.category]), [
    ['2026-12-12', 'Tesco', -40.5, 'Food shop'],
    ['2026-12-11', 'Costa', -3.2, 'Ad hoc'],
    ['2026-12-10', 'Sold bike', 120, 'Income'],
  ]);
  assert.equal(r.transactions[1].detail, 'Coffee with Jo');
  assert.deepEqual(r.skipped, [4]);
});

test('pasted rows from a spreadsheet (tabs) and with a header row', () => {
  assert.equal(readPasted('12/12/2026\tTesco\t-40\n').transactions[0].amount, -40);
  const h = readPasted('Date,Merchant,Amount\n2026-12-01,Octopus,-96\n');
  assert.deepEqual(h.transactions.map(t => [t.description, t.amount]), [['Octopus', -96]]);
  assert.deepEqual(readPasted('').transactions, []);
  assert.deepEqual(readPasted('12/12/2026, Tesco').skipped, [1]);
});
