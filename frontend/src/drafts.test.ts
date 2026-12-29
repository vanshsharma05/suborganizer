import { describe, expect, it } from 'vitest';
import { foodPlan, lookAhead } from './ahead';
import type { Expense, Income, Loan, Transfer } from './api';
import { nextMoves } from './cash-flow';
import { questionFor, wordsFor } from './checks';
import { isRepeat, saveDraft } from './drafts';
import { openDebts } from './loans';
import { newMethod, type PaymentMethod } from './payment-methods';
import { asRepayment, readLine } from './understand';
import { pockets, worth } from './wallet';

const TODAY = '2026-12-29';
const SAID = '2026-12-29T03:00:00Z';
const LATER = '2026-12-29T09:00:00Z';
const same = (n: number): number => n;
const money = (n: number): string => `₹${n}`;

const place = (label: string, kind: PaymentMethod['kind'], balance: number | null, over: Partial<PaymentMethod> = {}): PaymentMethod =>
  ({ ...newMethod(label, kind), balance, balance_at: balance === null ? null : SAID, ...over });
const bank = place('HDFC Bank', 'bank', 20000);
const METHODS = [
  place('Cash', 'cash', 2000), bank, place('SBI', 'bank', 5000), place('GPay', 'upi', null, { bank_id: bank.id }),
  place('Axis card', 'card', 3000, { due_day: 5, statement_day: 18, billed: 3000 }),
];
const owes = (person: string, direction: Loan['direction'], amount: number): Loan => ({
  id: person, person, direction, amount, currency: 'INR', given_on: '2026-12-01', due_on: null, note: null, closed_on: null,
  payment_method: null, created_at: '2026-12-01T10:00:00Z', repayments: [],
});

/** Everything written down, and what it adds up to. */
function book() {
  const expenses: Expense[] = [];
  const incomes: Income[] = [];
  const transfers: Transfer[] = [];
  const loans = [owes('Riya', 'lent', 5000), owes('Papa', 'borrowed', 1000)];
  const debts = () => [...openDebts(loans, 'lent', TODAY, same), ...openDebts(loans, 'borrowed', TODAY, same)];
  const total = (direction: Loan['direction']): number => openDebts(loans, direction, TODAY, same).reduce((n, d) => n + d.amount, 0);
  const wallet = () => pockets(METHODS, { expenses, subs: [], changes: [], loans, incomes, transfers, today: TODAY, convert: same });

  const write = async (line: string): Promise<void> => {
    const read = readLine(line, TODAY, METHODS);
    if (!read) throw new Error(`Not understood: ${line}`);
    const draft = asRepayment(read, openDebts(loans, 'lent', TODAY, same), openDebts(loans, 'borrowed', TODAY, same));
    await saveDraft({ ...draft, method: draft.method ?? 'GPay' }, debts(), {
      currency: 'INR',
      saveExpense: async (_, x) => void expenses.push({ ...x, id: line, user_id: 'me', created_at: LATER }),
      saveIncome: async (_, x) => void incomes.push({ ...x, id: line, created_at: LATER }),
      saveLoan: async (_, x) => void loans.push({ ...x, id: line, created_at: LATER, repayments: [] }),
      moveMoney: async (x) => void transfers.push({ ...x, id: line, created_at: LATER }),
      settle: async (debt, x) => void loans.find((l) => l.person === debt.name)?.repayments.push({ ...x, id: line, created_at: LATER }),
    });
  };
  const sums = () => {
    const all = wallet();
    const until = '2027-01-29';
    const moves = nextMoves({ entries: [], subs: [], incomes, loans, pockets: all, today: TODAY, until, convert: same });
    const { have, owe } = worth(all);
    return {
      have, owe, theyOwe: total('lent'), iOwe: total('borrowed'),
      spent: expenses.reduce((n, e) => n + e.amount, 0), earned: incomes.reduce((n, i) => n + i.amount, 0),
      free: lookAhead({ have, food: foodPlan([], [], TODAY, same), moves, today: TODAY, until }).free,
    };
  };
  return { write, sums, expenses, loans, wallet };
}

const START = { have: 27000, owe: 3000, theyOwe: 5000, iOwe: 1000, spent: 0, earned: 0, free: 24000 };

describe('each kind of entry changes only what it should', () => {
  it.each([
    ['Lunch 250 gpay', { have: 26750, spent: 250, free: 23750 }],
    ['Chai 20 cash', { have: 26980, spent: 20, free: 23980 }],
    // Owed now, but due on 5 February, which is past the month looked ahead at.
    ['Shoes 900 axis card', { owe: 3900, spent: 900 }],
    ['Got cashback 113.22', { have: 27113.22, earned: 113.22, free: 24113.22 }],
    ['Lent Karan 500', { have: 26500, theyOwe: 5500, free: 23500 }],
    ['Borrowed 700 from Sana', { have: 27700, iOwe: 1700, free: 24700 }],
    ['Riya paid back 2000', { have: 29000, theyOwe: 3000, free: 26000 }],
    // All of it: no longer owed, and not income.
    ['Got 5000 from Riya', { have: 32000, theyOwe: 0, free: 29000 }],
    ['I returned 400 to Papa', { have: 26600, iOwe: 600, free: 23600 }],
    ['Withdrew 2000 from SBI', {}],
    ['Transferred 1500 from HDFC to SBI', {}],
    ['Paid axis card bill 3000 from SBI', { have: 24000, owe: 0 }],
  ])('%s', async (line, changed) => {
    const { write, sums } = book();
    expect(sums()).toEqual(START);
    await write(line);
    const after = sums();
    for (const [key, value] of Object.entries({ ...START, ...changed })) expect(after[key as keyof typeof START], key).toBeCloseTo(value, 2);
  });

  it('a whole day in a row still adds up', async () => {
    const { write, sums } = book();
    for (const line of ['Lunch 250 gpay', 'Shoes 900 axis card', 'Lent Karan 500', 'Withdrew 2000 from SBI', 'Got 5000 from Riya', 'Paid axis card bill 3000 from HDFC']) await write(line);
    expect(sums()).toEqual({ have: 28250, owe: 900, theyOwe: 500, iOwe: 1000, spent: 1150, earned: 0, free: 28250 });
  });
  it('refuses a repayment from someone who owes nothing', async () => {
    await expect(book().write('Kabir paid back 300')).rejects.toThrow('Nothing is written down between you and Kabir');
  });
});

describe('questions', () => {
  const ask = (line: string, over: { expenses?: Expense[] } = {}) => {
    const { loans, wallet } = book();
    return questionFor(readLine(line, TODAY, METHODS)!, { expenses: [], incomes: [], transfers: [], loans, pockets: wallet(), today: TODAY, convert: same, ...over })?.ask ?? null;
  };
  it.each([
    ['Lunch 250 gpay', null],
    ['Lunch gpay', 'amount'],
    ['Transferred 9000 from SBI to HDFC', 'short'],
    ['Riya paid back 9000', 'debt'],
    ['transferred to cash to HDFC 500', 'way'],
  ])('%s asks %s', (line, question) => expect(ask(line)).toBe(question));

  it('asks about the same spend twice', async () => {
    const { write, expenses } = book();
    await write('Lunch 250 gpay');
    expect(ask('Lunch 250 gpay', { expenses })).toBe('again');
    expect(ask('Lunch 260 gpay', { expenses })).toBeNull();
  });
  it('sees two equal lines typed together', () => {
    const [a, b, c] = ['Tea 20 cash', 'tea 20 cash', 'Tea 25 cash'].map((l) => readLine(l, TODAY, METHODS)!);
    expect([isRepeat(a, b), isRepeat(a, c)]).toEqual([true, false]);
  });
  it('says each question in words with the amount or place in it', () => {
    const draft = readLine('Lunch 250 gpay', TODAY, METHODS)!;
    expect(wordsFor('again', draft, money).body).toBe('₹250 for Lunch is already written down for that day.');
    expect(wordsFor('short', draft, money).title).toBe('GPay does not have that much');
  });
});
