import { describe, expect, it } from 'vitest';
import type { Expense, Income, Loan, Subscription } from './api';
import { monthFlow, nextMoves } from './cash-flow';
import { arrivals, incomeDates } from './income';
import { buildEntries } from './month';
import type { PaymentMethod } from './payment-methods';
import { pockets } from './wallet';

const TODAY = '2026-12-29';
const same = (n: number): number => n;

const salary = (over: Partial<Income> = {}): Income => ({
  id: 'salary', name: 'Salary', amount: 62000, currency: 'INR', starts_on: '2026-10-31', repeats: 'monthly',
  ended_on: null, payment_method: 'Bank', created_at: '2026-10-31T10:00:00Z', ...over,
});
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'l', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-12-10',
  due_on: '2027-01-05', payment_method: 'Cash', created_at: '2026-12-10T10:00:00Z', repayments: [], ...over,
});
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'netflix', name: 'Netflix', amount: 649, currency: 'INR', billing_cycle: 'monthly', category: 'Entertainment',
  next_renewal: '2026-12-31', anchor_day: 31, status: 'active', created_at: '2026-12-02T09:00:00Z',
  payment_method: 'GPay', ...over,
});
const spend = (over: Partial<Expense> = {}): Expense => ({
  id: 'e', user_id: 'u', merchant: 'Lunch', amount: 200, currency: 'INR', spent_on: TODAY, category: 'Food',
  payment_method: 'Cash', for_work: false, notes: null, created_at: `${TODAY}T12:00:00Z`, ...over,
});

describe('incomeDates', () => {
  it('returns to the 31st after a short month', () => {
    expect(incomeDates(salary(), '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('includes both ends', () => expect(incomeDates(salary(), '2026-12-31', '2026-12-31')).toEqual(['2026-12-31']));
  it('never comes before the first day', () => {
    expect(incomeDates(salary(), '2026-01-01', '2026-11-30')).toEqual(['2026-10-31', '2026-11-30']);
  });
  it('stops on the day it ended', () => {
    expect(incomeDates(salary({ ended_on: '2026-12-31' }), '2026-12-01', '2027-03-01')).toEqual([]);
  });
  it('comes once when it does not repeat', () => {
    const gift = salary({ repeats: 'once', starts_on: '2026-12-20' });
    expect(incomeDates(gift, '2026-12-01', '2027-12-31')).toEqual(['2026-12-20']);
    expect(incomeDates(gift, '2026-12-21', '2027-12-31')).toEqual([]);
  });
  it('sorts several together', () => {
    const list = arrivals([salary(), salary({ id: 'rent', starts_on: '2026-12-05' })], '2026-12-01', '2026-12-31', same);
    expect(list.map((a) => a.id)).toEqual(['rent:2026-12-05', 'salary:2026-12-31']);
  });
});

describe('monthFlow', () => {
  const flow = (over: Partial<Parameters<typeof monthFlow>[0]> = {}) =>
    monthFlow({ entries: [], subs: [], incomes: [salary()], loans: [], today: TODAY, convert: same, ...over });

  it('counts a salary before it lands, and says so', () => {
    expect(flow()).toMatchObject({ income: 62000, expected: 62000, left: 62000 });
  });
  it('sets aside bills still to come', () => {
    expect(flow({ subs: [sub()] })).toMatchObject({ due: 649, left: 61351 });
  });
  it('spreads what is left over the days that remain', () => {
    expect(flow().perDay).toBeCloseTo(62000 / 3);
  });
  it('counts lent money as gone until it is back', () => {
    expect(flow({ loans: [loan()] }).left).toBe(57000);
    const part = loan({ repayments: [{ id: 'r', amount: 2000, paid_on: TODAY, payment_method: 'Cash', created_at: '' }] });
    expect(flow({ loans: [part] })).toMatchObject({ lent: 5000, gotBack: 2000, left: 59000 });
  });
  it('treats borrowed money the other way round', () => {
    expect(flow({ loans: [loan({ direction: 'borrowed' })] })).toMatchObject({ borrowed: 5000, left: 67000 });
  });
  it('ignores loans from other months', () => {
    expect(flow({ loans: [loan({ given_on: '2026-11-10' })] }).left).toBe(62000);
  });
  it('goes below zero but never tells anyone to spend less than nothing', () => {
    const entries = buildEntries({ expenses: [spend({ amount: 70000 })], subs: [], changes: [], today: TODAY, convert: same });
    expect(flow({ entries })).toMatchObject({ left: -8000, perDay: 0 });
  });
});

describe('nextMoves', () => {
  const next = (over: object = {}) => nextMoves({
    subs: [sub()], incomes: [salary()], loans: [loan()], today: TODAY, until: '2027-01-10', convert: same, ...over,
  });
  it('mixes money out and money in by date', () => {
    expect(next().map((m) => [m.kind, m.on, m.amount])).toEqual([
      ['charge', '2026-12-31', -649], ['income', '2026-12-31', 62000], ['debt', '2027-01-05', 5000],
    ]);
  });
  it('puts late money on today', () => {
    expect(next({ loans: [loan({ due_on: '2026-12-01' })] })[0]).toMatchObject({ kind: 'debt', on: TODAY });
  });
  it('shows money to give back as going out', () => {
    expect(next({ subs: [], incomes: [], loans: [loan({ direction: 'borrowed' })] })[0].amount).toBe(-5000);
  });
  it('leaves out debts with no date', () => {
    expect(next({ subs: [], incomes: [], loans: [loan({ due_on: null })] })).toEqual([]);
  });
});

describe('pockets', () => {
  const method = (label: string, kind: PaymentMethod['kind'], balance: number | null = null): PaymentMethod => ({
    id: label, label, kind, balance, balance_at: balance === null ? null : `${TODAY}T10:00:00Z`,
  });
  const now = (methods: PaymentMethod[], over: object = {}) =>
    Object.fromEntries(pockets(methods, {
      expenses: [], subs: [], changes: [], loans: [], incomes: [], today: '2026-12-31', convert: same, ...over,
    }).map((p) => [p.method.label, p.now]));

  it('says nothing until its owner does', () => expect(now([method('Cash', 'cash')])).toEqual({ Cash: null }));
  it('takes off only what was written after the balance', () => {
    const expenses = [
      spend(), spend({ id: 'b', amount: 50, created_at: `${TODAY}T08:00:00Z` }),
      spend({ id: 'c', amount: 30, spent_on: '2026-12-20', created_at: '2026-12-30T08:00:00Z' }),
    ];
    expect(now([method('Cash', 'cash', 1000)], { expenses })).toEqual({ Cash: 800 });
  });
  it('takes UPI payments and bills out of the bank', () => {
    const methods = [method('Bank', 'bank', 10000), method('GPay', 'upi')];
    expect(now(methods, { subs: [sub()] })).toEqual({ Bank: 9351, GPay: null });
  });
  it('leaves cards alone', () => {
    const methods = [method('Bank', 'bank', 10000), method('Visa', 'card')];
    expect(now(methods, { expenses: [spend({ payment_method: 'Visa' })] })).toEqual({ Bank: 10000, Visa: null });
  });
  it('follows salary, lending and repayments', () => {
    const lent = loan({
      given_on: '2026-12-30', created_at: '2026-12-30T10:00:00Z',
      repayments: [{ id: 'r', amount: 2000, paid_on: '2026-12-31', payment_method: 'Bank', created_at: '2026-12-31T10:00:00Z' }],
    });
    const methods = [method('Cash', 'cash', 6000), method('Bank', 'bank', 0)];
    expect(now(methods, { loans: [lent], incomes: [salary()] })).toEqual({ Cash: 1000, Bank: 64000 });
  });
});
