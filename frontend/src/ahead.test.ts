import { describe, expect, it } from 'vitest';
import type { Income, Loan, Subscription } from './api';
import { foodPlan, isClose, lookAhead, type FoodPlan } from './ahead';
import { nextMoves } from './cash-flow';
import { isPaidOff, lastPayment, paymentsLeft } from './instalments';
import type { Entry } from './month';
import { newMethod, type PaymentMethod } from './payment-methods';
import { pockets, worth } from './wallet';

const TODAY = '2026-12-29';
const SAID = '2026-12-29T03:00:00Z';
const same = (n: number): number => n;

const place = (label: string, kind: PaymentMethod['kind'], balance: number | null, over: Partial<PaymentMethod> = {}): PaymentMethod =>
  ({ ...newMethod(label, kind), balance, balance_at: balance === null ? null : SAID, ...over });
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'rent', name: 'Rent', amount: 18000, currency: 'INR', billing_cycle: 'monthly', category: 'Bills',
  next_renewal: '2027-01-02', status: 'active', created_at: SAID, payment_method: 'SBI', ...over,
});
const income = (over: Partial<Income> = {}): Income => ({
  id: 'salary', name: 'Salary', amount: 50000, currency: 'INR', starts_on: '2027-01-05', repeats: 'monthly',
  ended_on: null, sure: true, excluded: false, payment_method: 'SBI', created_at: SAID, ...over,
});
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'l', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-12-10',
  due_on: '2027-01-01', note: null, closed_on: null, payment_method: null, created_at: '2026-12-10T10:00:00Z', repayments: [], ...over,
});

const NO_FOOD: FoodPlan = { perDay: 0, today: 0 };
const UNTIL = '2027-01-29';

function see({ methods, subs = [], incomes = [], loans = [], food = NO_FOOD }: {
  methods: PaymentMethod[]; subs?: Subscription[]; incomes?: Income[]; loans?: Loan[]; food?: FoodPlan;
}) {
  const all = pockets(methods, { expenses: [], subs, changes: [], loans, incomes, transfers: [], today: TODAY, convert: same });
  const moves = nextMoves({ entries: [], subs, incomes, loans, pockets: all, today: TODAY, until: UNTIL, convert: same });
  return { all, ahead: lookAhead({ have: worth(all).have, food, moves, today: TODAY, until: UNTIL }) };
}

describe('lookAhead', () => {
  it('keeps back the rent that goes out before the salary', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 20000)], subs: [sub()], incomes: [income()] });
    expect(ahead).toMatchObject({ start: 20000, free: 2000, payday: '2027-01-05', short: null });
    expect(ahead.tightest.on).toBe('2027-01-02');
  });
  it('names the first day the money runs out, and by how much', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 10000)], subs: [sub()], incomes: [income()] });
    expect(ahead.short).toMatchObject({ on: '2027-01-02', sure: -8000 });
    expect(ahead.perDay).toBe(0);
  });
  it('does not rely on a friend, but shows what it would change', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 15000)], subs: [sub()], loans: [loan()] });
    expect(ahead.free).toBe(-3000);
    expect(ahead.short).toMatchObject({ sure: -3000, hoped: 2000 });
  });
  it('treats money that may not come the same way', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 1000)], incomes: [income({ sure: false })] });
    expect(ahead).toMatchObject({ free: 1000, payday: null });
  });
  it('keeps food for every day until the salary, and no longer', () => {
    // Six days of 100 before the 5th, then the salary pays for the rest.
    const { ahead } = see({ methods: [place('SBI', 'bank', 5000)], incomes: [income()], food: { perDay: 100, today: 0 } });
    expect(ahead).toMatchObject({ free: 4300, tightest: { on: '2027-01-04', food: 700 } });
  });
  it('takes food already bought today off the plan, not on top of it', () => {
    const free = (today: number) => see({ methods: [place('SBI', 'bank', 5000)], incomes: [income()], food: { perDay: 100, today } }).ahead.free;
    expect(free(60)).toBe(4360);
    expect(free(250)).toBe(4400);
  });
  it('does not use money that lands after the day it is needed', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 1000)], subs: [sub()], incomes: [income()] });
    expect(ahead).toMatchObject({ free: -17000, short: { on: '2027-01-02' } });
  });
  it('draws every day, and the lowest one before payday is what is free', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 20000)], subs: [sub()], incomes: [income()], food: { perDay: 200, today: 0 } });
    expect(ahead.line).toHaveLength(32);
    expect(ahead.line[0]).toEqual({ on: TODAY, sure: 19800, hoped: 19800 });
    for (const day of ahead.days) expect(ahead.line.find((l) => l.on === day.on)).toMatchObject({ sure: day.sure, hoped: day.hoped });
    expect(ahead.free).toBe(Math.min(...ahead.line.filter((l) => l.on < '2027-01-05').map((l) => l.sure)));
  });
  it('says when a bill waits for money of the same day', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 1000)], subs: [sub({ next_renewal: '2027-01-05' })], incomes: [income()] });
    expect(ahead.short).toBeNull();
    expect(isClose(ahead.days[0])).toBe(true);
  });
  it('never counts a payment on a card and its bill as two', () => {
    const { ahead } = see({
      methods: [place('SBI', 'bank', 10000), place('Card', 'card', 4000, { statement_day: 20, due_day: 8, billed: 3000 })],
      subs: [sub({ name: 'Netflix', amount: 500, payment_method: 'Card' })],
    });
    // The bill of 3000 in January. The rest is due in February, after the days shown.
    expect(ahead.free).toBe(7000);
    expect(ahead.days.map((d) => d.on)).toEqual(['2027-01-08']);
  });
  it('does not count a salary that landed today again', () => {
    const { ahead } = see({ methods: [place('SBI', 'bank', 50000)], incomes: [income({ starts_on: TODAY })] });
    expect(ahead.days.map((d) => d.on)).toEqual(['2027-01-29']);
  });
});

describe('money that is not all yours', () => {
  const methods = [
    place('SBI', 'bank', 80000, { id: 'sbi' }), place('Pool', 'held', 30000, { bank_id: 'sbi' }),
    place('FD', 'savings', 100000), place('Funds', 'invested', 55000, { cost: 50000 }),
  ];
  it('leaves out money held for others and money put away', () => {
    expect(worth(see({ methods }).all)).toEqual({ have: 50000, owe: 0, saved: 100000, invested: 55000, held: 30000, mixedIn: 30000 });
  });
  it('spending held money leaves what is yours alone', () => {
    const expense = {
      id: 'e', user_id: 'u', merchant: 'Pool lunch', amount: 5000, currency: 'INR', spent_on: TODAY, category: 'Food',
      payment_method: 'Pool', for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: '2026-12-29T09:00:00Z',
    };
    const all = pockets(methods, { expenses: [expense], subs: [], changes: [], loans: [], incomes: [], transfers: [], today: TODAY, convert: same });
    expect(all.find((p) => p.method.label === 'SBI')?.now).toBe(75000);
    expect(worth(all)).toMatchObject({ have: 50000, held: 25000 });
  });
  it('putting more into an investment is not a gain', () => {
    const transfer = { id: 't', from_method: 'SBI', to_method: 'Funds', amount: 10000, currency: 'INR', moved_on: TODAY, created_at: '2026-12-29T09:00:00Z' };
    const all = pockets(methods, { expenses: [], subs: [], changes: [], loans: [], incomes: [], transfers: [transfer], today: TODAY, convert: same });
    expect(all.find((p) => p.method.label === 'Funds')).toMatchObject({ now: 65000, put: 60000 });
  });
});

describe('instalments', () => {
  const phone = (left: number) => sub({
    name: 'Phone', next_renewal: '2027-01-31', anchor_day: 31, last_on: lastPayment('2027-01-31', 'monthly', 31, left),
  });
  it('ends on the right day through a short month', () => {
    expect(phone(3).last_on).toBe('2027-03-31');
    expect(paymentsLeft(phone(3), TODAY)).toBe(3);
    expect(phone(1).last_on).toBe('2027-01-31');
  });
  it('counts down and then is paid off', () => {
    expect(paymentsLeft(phone(3), '2027-02-10')).toBe(2);
    expect(isPaidOff(phone(3), '2027-03-31')).toBe(false);
    expect(isPaidOff(phone(3), '2027-04-01')).toBe(true);
  });
  it('one without an end is never paid off', () => expect(isPaidOff(sub(), '2030-01-01')).toBe(false));
});

describe('foodPlan', () => {
  const entry = (category: string, amount: number, on = TODAY) => ({ category, amount, on }) as Entry;
  const budgets = [{ category: 'Food', amount: 6200, currency: 'INR' }, { category: 'Shopping', amount: 900, currency: 'INR' }];
  it('is a share for each day, whatever the days before cost', () => {
    expect(foodPlan(budgets, [entry('Food', 5000, '2026-12-20')], TODAY, same)).toEqual({ perDay: 200, today: 0 });
  });
  it('counts only food bought today', () => {
    expect(foodPlan(budgets, [entry('Food', 80), entry('Shopping', 100)], TODAY, same)).toEqual({ perDay: 200, today: 80 });
  });
});
