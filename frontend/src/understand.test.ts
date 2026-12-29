import { describe, expect, it } from 'vitest';
import type { Expense } from './api';
import { questionFor, walletDoubts, wordsFor } from './checks';
import { findPerson, isTypo } from './loans';
import { newMethod } from './payment-methods';
import { asRepayment, readLine, readScreenshot, readText, type Draft } from './understand';
import { pockets } from './wallet';

// A Tuesday.
const TODAY = '2026-12-29';
const METHODS = [
  newMethod('Cash', 'cash'), newMethod('HDFC Bank', 'bank'), newMethod('SBI', 'bank'), newMethod('GPay', 'upi'),
  newMethod('ICICI card', 'card'), newMethod('HDFC card', 'card'),
];
const read = (line: string) => readLine(line, TODAY, METHODS)!;

describe('readLine', () => {
  const cases: [string, Partial<Draft>][] = [
    ['lunch 250 gpay', { kind: 'spent', amount: 250, name: 'Lunch', method: 'GPay', on: TODAY, category: 'Food' }],
    ['spent 180 on uber yesterday', { kind: 'spent', amount: 180, name: 'Uber', on: '2026-12-28', category: 'Travel' }],
    ['₹1,250.50 groceries with icici card', { amount: 1250.5, name: 'Groceries', method: 'ICICI card', category: 'Groceries' }],
    ['petrol rs 1000 cash 5 dec', { amount: 1000, name: 'Petrol', method: 'Cash', on: '2026-12-05' }],
    ['shoes 2k', { amount: 2000, name: 'Shoes' }],
    ['₹500 kids shoes', { amount: 500, name: 'Kids shoes' }],
    ['rs 250 kirana', { amount: 250, name: 'Kirana' }],
    ['2 markers 60', { amount: 60, name: '2 markers' }],
    ['2 coffees 120', { amount: 120, name: '2 coffees' }],
    ['lent José 300', { kind: 'lent', amount: 300, name: 'José' }],
    ['rent 18000 from sbi on 1st', { amount: 18000, name: 'Rent', method: 'SBI', on: '2026-12-01' }],
    ['got salary 50000 in hdfc', { kind: 'got', amount: 50000, name: 'Salary', method: 'HDFC Bank' }],
    ['refund 499 amazon', { kind: 'got', amount: 499, name: 'Refund amazon' }],
    ['lent rahul 500', { kind: 'lent', amount: 500, name: 'Rahul' }],
    ['gave priya sharma 2000 due 5 jan', { kind: 'lent', amount: 2000, name: 'Priya Sharma', due: '2027-01-05', on: TODAY }],
    ['borrowed 800 from neha', { kind: 'borrowed', amount: 800, name: 'Neha' }],
    ['rahul returned 500', { kind: 'gotBack', amount: 500, name: 'Rahul' }],
    ['paid back neha 300', { kind: 'gaveBack', amount: 300, name: 'Neha' }],
    ['withdrew 2000 from sbi', { kind: 'moved', amount: 2000, method: 'SBI', to: 'Cash' }],
    ['deposited 3000 cash in hdfc', { kind: 'moved', amount: 3000, method: 'Cash', to: 'HDFC Bank' }],
    ['transferred 5000 from hdfc to sbi', { kind: 'moved', amount: 5000, method: 'HDFC Bank', to: 'SBI' }],
    ['petrol 500 hdfx', { amount: 500, name: 'Petrol', method: 'HDFC Bank' }],
    ['moved 2000 cash to hdfc', { kind: 'moved', method: 'Cash', to: 'HDFC Bank', unsure: false }],
    ['transferred 700 to cash to hdfc', { kind: 'moved', amount: 700, unsure: true }],
    ['transferred 5000 to sbi from hdfc', { kind: 'moved', method: 'HDFC Bank', to: 'SBI' }],
    ['priya paid back 200', { kind: 'gotBack', amount: 200, name: 'Priya' }],
    ['Priya gave back 200 yesterday gpay', { kind: 'gotBack', amount: 200, name: 'Priya', method: 'GPay' }],
    ['yesterday paid back neha 300', { kind: 'gaveBack', amount: 300, name: 'Neha' }],
    ['i returned 300 to neha', { kind: 'gaveBack', amount: 300, name: 'Neha' }],
    ['rahul borrowed 500', { kind: 'lent', amount: 500, name: 'Rahul' }],
    ['rahul took 500 from me', { kind: 'lent', amount: 500, name: 'Rahul' }],
    ['rahul lent me 500', { kind: 'borrowed', amount: 500, name: 'Rahul' }],
    ['papa gave me 2000', { kind: 'got', amount: 2000, name: 'Papa' }],
    ['priya sent me 200', { kind: 'got', amount: 200, name: 'Priya' }],
    ['gave 500 to rahul', { kind: 'lent', amount: 500, name: 'Rahul' }],
    ['neha returned 300 to me', { kind: 'gotBack', amount: 300, name: 'Neha' }],
    ['shoes 900 hdfc card', { kind: 'spent', amount: 900, method: 'HDFC card' }],
    ['took cab 200', { kind: 'spent', amount: 200 }],
    ['took cab from airport 300', { kind: 'spent', amount: 300 }],
    ['took 500 from neha', { kind: 'borrowed', amount: 500, name: 'Neha' }],
    ['took a loan from neha 500', { kind: 'borrowed', amount: 500, name: 'Neha' }],
    ['neha borrowed 500 from me', { kind: 'lent', amount: 500, name: 'Neha' }],
    ['loan emi 5000', { kind: 'spent', amount: 5000, name: 'Loan emi' }],
    ['back pain cream 90', { kind: 'spent', amount: 90, method: null }],
    ['cart repair 90', { kind: 'spent', amount: 90, method: null }],
    ['paid icici card bill 12000 from hdfc', { kind: 'moved', amount: 12000, method: 'HDFC Bank', to: 'ICICI card' }],
  ];
  it.each(cases)('%s', (line, wanted) => expect(read(line)).toMatchObject(wanted));

  it('says so when there is no amount', () => expect(read('dinner with friends').amount).toBeNull());
  it('does not take a date for an amount', () => expect(read('dinner 5 dec').amount).toBeNull());
  it('skips blank lines', () => {
    expect(readText('chai 20\n\n  \nauto 60', TODAY, METHODS).map((d) => d.draft.name)).toEqual(['Chai', 'Auto']);
  });
});

describe('readScreenshot', () => {
  const scan = (...blocks: string[]) => readScreenshot(blocks, TODAY, METHODS);
  it('reads a UPI payment', () => {
    expect(scan('To Swiggy Instamart', '₹540', 'Completed', '27 Dec 2026, 8:15 pm', 'HDFC Bank 4821', 'UPI transaction ID\n436598712345')).toMatchObject({
      kind: 'spent', amount: 540, name: 'Swiggy Instamart', on: '2026-12-27', method: 'HDFC Bank', category: 'Groceries', failed: false, ref: '436598712345',
    });
  });
  it('reads a bank message', () => {
    expect(scan('Rs.1,299.00 debited from a/c XX4821 on 28-12-26 to VPA myntra@icici. Avl Bal Rs.45,210.10')).toMatchObject({
      kind: 'spent', amount: 1299, name: 'Myntra', on: '2026-12-28',
    });
  });
  it('knows money coming in', () => {
    expect(scan('Received from\nRAHUL VERMA', '₹2,000', '28 December 2026')).toMatchObject({ kind: 'got', amount: 2000, name: 'Rahul Verma' });
  });
  it('notices a payment that failed', () => expect(scan('Paid to\nZomato', '₹310', 'Payment failed')?.failed).toBe(true));
  it('finds nothing in a picture without money', () => expect(scan('Good morning', 'Have a nice day')).toBeNull());
  it('does not take a transaction number for money', () => expect(scan('Hello', '436598712345')).toBeNull());
});

describe('questionFor', () => {
  const at = '2026-12-29T03:00:00Z';
  const methods = METHODS.map((m) => (m.label === 'Cash' ? { ...m, balance: 100, balance_at: at } : m));
  const expense = (over: Partial<Expense> = {}): Expense => ({
    id: 'e', user_id: 'u', merchant: 'Chai', amount: 20, currency: 'INR', spent_on: TODAY, category: 'Food', payment_method: null,
    for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: `${TODAY}T10:00:00Z`, ...over,
  });
  const ask = (line: string, expenses: Expense[] = []) => questionFor(read(line), {
    expenses, incomes: [], loans: [], transfers: [], today: TODAY, convert: (n) => n,
    pockets: pockets(methods, { expenses: [], subs: [], changes: [], loans: [], incomes: [], transfers: [], today: TODAY, convert: (n) => n }),
  });
  it('stops for a missing amount', () => expect(ask('dinner')).toEqual({ stops: true, ask: 'amount' }));
  it('stops for a missing person', () => expect(ask('lent 500')).toEqual({ stops: true, ask: 'name' }));
  it('stops when nobody owes that', () => expect(ask('rahul returned 500')).toEqual({ stops: true, ask: 'debt' }));
  it('asks about the same thing twice in a day', () => expect(ask('chai 20', [expense()])).toEqual({ stops: false, ask: 'again' }));
  it('asks when there is not that much cash', () => expect(ask('dinner 500 cash')).toEqual({ stops: false, ask: 'short' }));
  it('asks about ten times the usual', () => {
    const before = [1, 2, 3].map((n) => expense({ id: `${n}`, spent_on: `2026-12-0${n}` }));
    expect(ask('chai 2000', before)).toEqual({ stops: false, ask: 'large' });
  });
  it('stops for the same screenshot twice', () => {
    const draft = { ...read('chai 20'), ref: '436598712345' };
    expect(questionFor(draft, {
      expenses: [expense({ message_id: '436598712345' })], incomes: [], loans: [], transfers: [], pockets: [], today: TODAY, convert: (n) => n,
    })).toEqual({ stops: true, ask: 'same' });
  });
  it('asks which way when it is not clear', () => expect(ask('transferred 700 to cash to hdfc')).toEqual({ stops: true, ask: 'way' }));
  it('has no question about an ordinary spend', () => expect(ask('chai 20')).toBeNull());

  it('lets a salary be written down before it comes', () => {
    const salary = { ...read('salary 50000'), on: '2027-01-05' };
    const none = { expenses: [], incomes: [], loans: [], transfers: [], pockets: [], today: TODAY, convert: (n: number) => n };
    expect(questionFor(salary, none)).toBeNull();
    expect(questionFor({ ...salary, kind: 'spent' }, none)).toEqual({ stops: false, ask: 'future' });
  });
  it('asks in words that name the amount and the place', () => {
    const { title, body } = wordsFor('short', read('dinner 500 cash'), (n) => `₹${n}`);
    expect(`${title}. ${body}`).toBe('Cash does not have that much. Going by your wallet, ₹500 is more than is in it.');
  });
});

describe('money from someone who owes it', () => {
  const lent = [{ key: 'priya sharma', name: 'Priya Sharma' }, { key: 'rahul', name: 'Rahul' }];
  it('settles the debt instead of counting as income', () => {
    expect(asRepayment(read('got 5000 from priya'), lent, [])).toMatchObject({ kind: 'gotBack', name: 'Priya Sharma', amount: 5000 });
    expect(asRepayment(read('rahl returned 500'), lent, [])).toMatchObject({ kind: 'gotBack', name: 'Rahul' });
  });
  it('leaves other income alone', () => expect(asRepayment(read('got salary 50000'), lent, []).kind).toBe('got'));
  it('does not guess between two people with one name', () => {
    expect(findPerson([{ key: 'priya s' }, { key: 'priya k' }], 'Priya')).toBeNull();
  });
  it('knows a slip of the finger from another word', () => {
    expect([isTypo('hdfx', 'hdfc'), isTypo('hfdc', 'hdfc'), isTypo('hdf', 'hdfc'), isTypo('cash', 'axis')]).toEqual([true, true, true, false]);
  });
});

describe('walletDoubts', () => {
  const at = '2026-12-01T03:00:00Z';
  const look = (over: object) => walletDoubts(pockets(
    [{ ...newMethod('ICICI card', 'card'), balance: 9000, balance_at: at, statement_day: 28, due_day: 15, ...over }],
    { expenses: [], subs: [], changes: [], loans: [], incomes: [], transfers: [], today: TODAY, convert: (n) => n },
  )).map((d) => d.kind);
  it('asks about a bill that has passed its date', () => expect(look({ billed: 9000 })).toEqual(['overdue']));
  it('says when a card is over its limit', () => expect(look({ billed: 0, credit_limit: 5000 })).toEqual(['limit']));
});
