import { describe, expect, it } from 'vitest';
import type { Loan, Repayment } from './api';
import { openDebts, owedOn, reminderText, splitRepayment } from './loans';

const TODAY = '2026-12-29';
const same = (n: number): number => n;
const back = (amount: number): Repayment => ({
  id: `r${amount}`, amount, paid_on: TODAY, payment_method: null, created_at: `${TODAY}T10:00:00Z`,
});
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'a', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-12-01',
  due_on: '2027-01-29', note: null, closed_on: null, payment_method: 'Cash', created_at: '2026-12-01T10:00:00Z', repayments: [], ...over,
});

describe('owedOn', () => {
  it('takes off what came back', () => expect(owedOn(loan({ repayments: [back(1200)] }))).toBe(3800));
  it('never goes below zero', () => expect(owedOn(loan({ repayments: [back(6000)] }))).toBe(0));
  it('is not fooled by fractions', () => {
    expect(owedOn(loan({ amount: 0.3, repayments: [back(0.1), back(0.2)] }))).toBe(0);
  });
});

describe('openDebts', () => {
  const open = (loans: Loan[]) => openDebts(loans, 'lent', TODAY, same);

  it('adds up one friend however the name was typed', () => {
    const [rahul, ...rest] = open([loan(), loan({ id: 'b', person: ' rahul ', amount: 500, due_on: '2026-12-20' })]);
    expect(rest).toEqual([]);
    expect(rahul).toMatchObject({ amount: 5500, due: '2026-12-20', days: -9 });
  });
  it('leaves out what is settled and the other direction', () => {
    expect(open([loan({ repayments: [back(5000)] }), loan({ id: 'b', direction: 'borrowed' })])).toEqual([]);
  });
  it('puts the largest first and allows no date', () => {
    const debts = open([loan({ amount: 100, due_on: null }), loan({ id: 'b', person: 'Meera' })]);
    expect(debts.map((d) => d.name)).toEqual(['Meera', 'Rahul']);
    expect(debts[1].days).toBeNull();
  });
});

describe('splitRepayment', () => {
  const two = [loan({ id: 'late', due_on: '2027-02-01', amount: 1000 }), loan({ id: 'soon', due_on: '2027-01-01', amount: 300 })];
  it('settles the earliest first and carries on', () => {
    expect(splitRepayment(two, 500)).toEqual([{ loan_id: 'soon', amount: 300 }, { loan_id: 'late', amount: 200 }]);
  });
  it('never pays more than is owed', () => {
    expect(splitRepayment(two, 9000).reduce((n, r) => n + r.amount, 0)).toBe(1300);
  });
  it('pays each loan in its own currency', () => {
    const mixed = [loan({ id: 'rupees', amount: 880, due_on: '2027-01-01' }), loan({ id: 'dollars', amount: 20, currency: 'USD', due_on: '2027-02-01' })];
    const inDollars = (l: Loan): number => (l.currency === 'USD' ? 1 : 1 / 88);
    expect(splitRepayment(mixed, 15, inDollars)).toEqual([{ loan_id: 'rupees', amount: 880 }, { loan_id: 'dollars', amount: 5 }]);
  });
});

describe('reminderText', () => {
  const text = (over: Partial<Loan>) => reminderText(openDebts([loan(over)], 'lent', TODAY, same)[0], (n) => `₹${n}`, (d) => d);
  it('says when it was due', () => expect(text({ due_on: '2026-12-20' })).toContain('It was due on 2026-12-20'));
  it('says when it is due', () => expect(text({})).toContain('the ₹5000 from 2026-12-01. It is due on 2027-01-29.'));
  it('manages without a date', () => expect(text({ due_on: null })).toContain('when you can'));
});
