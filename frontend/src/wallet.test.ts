import { describe, expect, it } from 'vitest';
import type { Expense, Income, Subscription } from './api';
import { newMethod, type PaymentMethod } from './payment-methods';
import { ownOnly, pockets, worth } from './wallet';

const TODAY = '2026-12-20';
const same = (amount: number): number => amount;
const NOTHING = { expenses: [], subs: [], incomes: [], loans: [], transfers: [], changes: [], today: TODAY, convert: same };

const bank: PaymentMethod = { ...newMethod('SBI', 'bank'), balance: 10_000, balance_at: '2026-12-01T06:00:00Z' };

const netflix: Subscription = {
  id: 'n', name: 'Netflix', amount: 199, currency: 'INR', billing_cycle: 'monthly', category: 'Entertainment',
  next_renewal: '2027-01-05', anchor_day: 5, status: 'active', created_at: '2026-10-01T06:00:00Z', payment_method: 'SBI',
};
const written: Expense = {
  id: 'e', user_id: 'u', merchant: 'Netflix', amount: 199, currency: 'INR', spent_on: '2026-12-06', category: 'Entertainment', payment_method: 'SBI',
  for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: '2026-12-06T06:00:00Z',
};
const left = (over: Partial<Parameters<typeof pockets>[1]>): number | null => pockets([bank], { ...NOTHING, ...over })[0].now;

describe('what is left in a place', () => {
  it('takes off a subscription paid since the amount was set', () => {
    expect(left({ subs: [netflix] })).toBe(9801);
  });
  it('takes it off once when the same payment was written down too', () => {
    expect(left({ subs: [netflix], expenses: [written] })).toBe(9801);
  });
  it('leaves what was paid before the amount was set', () => {
    expect(left({ expenses: [{ ...written, spent_on: '2026-11-06', created_at: '2026-11-06T06:00:00Z' }] })).toBe(10_000);
  });
});

describe('what is counted', () => {
  const gift: Income = {
    id: 'g', name: 'Bonus', amount: 500, currency: 'INR', starts_on: '2026-12-10', repeats: 'once', ended_on: null, sure: true, excluded: false,
    payment_method: 'SBI', created_at: '2026-12-10T06:00:00Z',
  };
  it('has no money that may not have come', () => {
    expect([left({ incomes: [gift] }), left({ incomes: [{ ...gift, sure: false }] })]).toEqual([10_500, 10_000]);
  });
  it('does not call held money mixed in when the bank has no amount', () => {
    const held: PaymentMethod = { ...newMethod('Office money', 'held'), balance: 4000, balance_at: bank.balance_at, bank_id: bank.id };
    expect(worth(pockets([{ ...bank, balance: null, balance_at: null }, held], NOTHING)).have).toBe(0);
    expect(worth(pockets([bank, held], NOTHING)).have).toBe(6000);
  });
});

describe('money kept for someone else', () => {
  const pool: PaymentMethod = { ...newMethod('Office money', 'held'), balance: 4000, balance_at: '2026-12-01T06:00:00Z' };

  it('is not what someone has', () => {
    expect(worth(pockets([bank, pool], NOTHING)).have).toBe(10_000);
  });
  it('keeps what comes into it apart', () => {
    const pay = (payment_method: string | null): Pick<Income, 'payment_method'> => ({ payment_method });
    expect(ownOnly([pay('SBI'), pay('Office money'), pay(null)], [bank, pool])).toEqual([pay('SBI'), pay(null)]);
  });
});
