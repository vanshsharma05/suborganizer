import { describe, expect, it } from 'vitest';
import type { Expense, PriceChange, Subscription } from './api';
import {
  biggestMove, buildEntries, chargesOf, compareMonth, groupBy, lastDay, monthOf,
  monthsEnding, monthTotals, savedByCancelling, shiftMonth, stillToPay, sum,
} from './month';
import { upcomingCharges } from './upcoming';

const TODAY = '2026-12-20';
const same = (amount: number): number => amount;

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'netflix', name: 'Netflix', amount: 199, currency: 'INR', billing_cycle: 'monthly',
  category: 'Entertainment', next_renewal: '2027-01-05', anchor_day: 5, status: 'active',
  created_at: '2026-10-12T09:00:00Z', ...over,
});

const spend = (over: Partial<Expense> = {}): Expense => ({
  id: 'e1', user_id: 'u', merchant: 'Chai Point', amount: 40, currency: 'INR',
  spent_on: '2026-12-18', category: 'Food', payment_method: 'Cash', for_work: false, excluded: false, posted_on: null, message_id: null, notes: null,
  created_at: '2026-12-18T09:00:00Z', ...over,
});

const build = (expenses: Expense[], subs: Subscription[] = [], changes: PriceChange[] = []) =>
  buildEntries({ expenses, subs, changes, today: TODAY, convert: same });

describe('months', () => {
  it('steps across a year end both ways', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('knows short months and leap years', () => {
    expect(lastDay('2026-02')).toBe('2026-02-28');
    expect(lastDay('2028-02')).toBe('2028-02-29');
  });
  it('lists months oldest first', () => {
    expect(monthsEnding('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
  });
});

describe('a payment written down and worked out', () => {
  it('goes with the charge it is closest to', () => {
    const two = [sub({ id: 'a', next_renewal: '2027-01-05' }), sub({ id: 'b', next_renewal: '2027-01-08', anchor_day: 8 })];
    const written = [spend({ id: '8', merchant: 'Netflix', amount: 199, spent_on: '2026-12-12' }), spend({ id: '5', merchant: 'Netflix', amount: 199, spent_on: '2026-12-05' })];
    expect(build(written, two).filter((e) => e.on >= '2026-12-01')).toHaveLength(2);
  });
});

describe('chargesOf', () => {
  const days = (s: Subscription) => chargesOf(s, [], TODAY).map((c) => c.on);

  it('counts from the start of the month it was added', () => {
    expect(days(sub())).toEqual(['2026-12-05', '2026-11-05', '2026-10-05']);
  });
  it('does not charge during a free trial', () => {
    expect(days(sub({ is_trial: true, trial_ends: '2027-01-05' }))).toEqual([]);
  });
  it('keeps the money each price was in', () => {
    const change: PriceChange = {
      id: 'c', subscription_id: 'netflix', old_amount: 5, new_amount: 199, old_currency: 'USD', currency: 'INR', changed_at: '2026-11-20T09:00:00Z',
    };
    expect(chargesOf(sub(), [change], TODAY).map((c) => [c.amount, c.currency])).toEqual([[199, 'INR'], [5, 'USD'], [5, 'USD']]);
  });
  it('starts charging the day the trial ends', () => {
    expect(days(sub({ is_trial: true, trial_ends: TODAY, next_renewal: TODAY, anchor_day: 20 }))).toEqual([TODAY]);
    expect(days(sub({ is_trial: true, trial_ends: '2026-12-05' }))).toEqual(['2026-12-05']);
  });
  it('keeps what was paid before cancelling', () => {
    expect(days(sub({ status: 'cancelled', ended_on: '2026-12-01' }))).toEqual(['2026-11-05', '2026-10-05']);
  });
  it('claims nothing when it is unknown when it stopped', () => {
    expect(days(sub({ status: 'cancelled', ended_on: null }))).toEqual([]);
  });
  it('uses the price that applied at the time', () => {
    const rise: PriceChange = {
      id: 'p', subscription_id: 'netflix', old_amount: 149, new_amount: 199, currency: 'INR',
      changed_at: '2026-11-20T00:00:00Z',
    };
    expect(chargesOf(sub(), [rise], TODAY).map((c) => c.amount)).toEqual([199, 149, 149]);
  });
});

describe('a subscription that was changed', () => {
  const from = (over: Partial<PriceChange>): PriceChange => ({
    id: 'c', subscription_id: 'netflix', old_amount: 199, new_amount: 199, currency: 'INR', old_method: 'SBI', old_status: 'active',
    changed_at: '2026-11-20T09:00:00Z', ...over,
  });
  const paid = (s: Subscription, ...changes: PriceChange[]) => chargesOf(s, changes, TODAY).map((c) => `${c.on} ${c.amount} ${c.method}`);

  it('leaves old payments on the card they were made with', () => {
    expect(paid(sub({ payment_method: 'HDFC card' }), from({}))).toEqual(['2026-12-05 199 HDFC card', '2026-11-05 199 SBI', '2026-10-05 199 SBI']);
  });
  it('was not paid while it was stopped', () => {
    const stopped = from({ changed_at: '2026-10-20T09:00:00Z' });
    expect(paid(sub({ payment_method: 'SBI' }), stopped, from({ old_status: 'cancelled' }))).toEqual(['2026-12-05 199 SBI', '2026-10-05 199 SBI']);
  });
  it('keeps the monthly payments after going yearly', () => {
    const yearly = sub({ amount: 1999, billing_cycle: 'yearly', next_renewal: '2027-11-28', anchor_day: 28, payment_method: 'SBI' });
    expect(paid(yearly, from({ old_cycle: 'monthly', old_renewal: '2026-12-05' }))).toEqual(['2026-11-28 1999 SBI', '2026-11-05 199 SBI', '2026-10-05 199 SBI']);
  });
  it('takes a change made on the first day for a mistake put right', () => {
    expect(paid(sub({ payment_method: 'SBI' }), from({ old_amount: 9999, old_method: 'Cash', changed_at: '2026-10-12T10:00:00Z' }))).toHaveLength(3);
    expect(paid(sub({ payment_method: 'SBI' }), from({ old_amount: 9999, changed_at: '2026-10-12T10:00:00Z' }))[2]).toBe('2026-10-05 199 SBI');
  });
});

describe('a bill paid a few days early', () => {
  const soon = sub({ next_renewal: '2026-12-22', anchor_day: 22, created_at: '2026-12-10T09:00:00Z' });
  const left = (on: string) => stillToPay(upcomingCharges([soon], TODAY, '2027-01-31'), build([spend({ merchant: 'Netflix', amount: 199, spent_on: on })], [soon]));

  it('is not still to pay', () => expect(left('2026-12-19').map((c) => c.on)).toEqual(['2027-01-22']));
  it('is, when that was for something else', () => expect(left('2026-12-12')).toHaveLength(2));
});

describe('buildEntries', () => {
  it('puts both kinds in one list, newest first', () => {
    const list = build([spend()], [sub({ created_at: '2026-12-01' })]);
    expect(list.map((e) => [e.kind, e.on])).toEqual([['expense', '2026-12-18'], ['subscription', '2026-12-05']]);
  });
  it('counts a subscription payment once when it is also written down', () => {
    const written = spend({ merchant: 'NETFLIX.COM', amount: 199, spent_on: '2026-12-06', category: 'Entertainment' });
    const list = build([written], [sub({ created_at: '2026-12-01' })]);
    expect(sum(list)).toBe(199);
    expect(list[0].kind).toBe('expense');
  });
  it('lets one written payment stand in for one charge only', () => {
    const weekly = sub({ billing_cycle: 'weekly', next_renewal: '2026-12-22', created_at: '2026-12-01' });
    const written = spend({ merchant: 'Netflix', amount: 199, spent_on: '2026-12-15' });
    expect(build([written], [weekly])).toHaveLength(3);
  });
  it('keeps different payments that only share an amount', () => {
    const list = build([spend({ merchant: 'Petrol', amount: 199, spent_on: '2026-12-05' })], [sub({ created_at: '2026-12-01' })]);
    expect(sum(list)).toBe(398);
  });
  it('reads names and methods from older versions', () => {
    const [fuel] = build([spend({ category: 'Fuel', payment_method: 'upi|Google Pay||1' })]);
    expect([fuel.category, fuel.method]).toEqual(['Travel', 'Google Pay']);
  });
  it('converts every amount', () => {
    const list = buildEntries({ expenses: [spend({ amount: 2, currency: 'USD' })], subs: [], changes: [], today: TODAY, convert: (a, c) => (c === 'USD' ? a * 90 : a) });
    expect(sum(list)).toBe(180);
  });
});

describe('totals', () => {
  const list = build([
    spend({ id: 'a', amount: 100, spent_on: '2026-12-02' }),
    spend({ id: 'b', amount: 50, spent_on: '2026-12-03', category: 'Travel' }),
    spend({ id: 'c', amount: 300, spent_on: '2026-11-10', category: 'Travel' }),
    spend({ id: 'd', amount: 70, spent_on: '2026-11-28' }),
  ]);

  it('groups biggest first and loses nothing', () => {
    const groups = groupBy(list, (e) => e.category);
    expect(groups.map((g) => [g.key, g.amount])).toEqual([['Travel', 350], ['Food', 170]]);
    expect(groups.reduce((n, g) => n + g.amount, 0)).toBe(sum(list));
  });
  it('shows empty months as zero', () => {
    expect(monthTotals(list, monthsEnding('2026-12', 3)).map((m) => m.amount)).toEqual([0, 370, 150]);
  });
  it('compares the same number of days while a month is going', () => {
    expect(compareMonth(list, '2026-12', TODAY)).toEqual({ difference: -150, previousMonth: '2026-11', soFar: true });
  });
  it('compares whole months once they are over', () => {
    expect(compareMonth(list, '2026-12', '2027-01-03')).toMatchObject({ difference: -220, soFar: false });
  });
  it('has nothing to say about a first month', () => {
    expect(compareMonth(list, '2026-11', TODAY)).toBeNull();
    expect(biggestMove(list, '2026-11', TODAY)).toBeNull();
  });
  it('names the category that moved most', () => {
    expect(biggestMove(list, '2026-12', TODAY)).toEqual({ category: 'Travel', difference: -250 });
  });
});

describe('savedByCancelling', () => {
  it('counts the payments that never went out', () => {
    const gone = sub({ status: 'cancelled', ended_on: '2026-10-20' });
    expect(savedByCancelling([gone], TODAY, same)).toEqual({ amount: 398, count: 1 });
  });
  it('ignores what is paused, active, or stopped on an unknown day', () => {
    const list = [sub(), sub({ status: 'paused', ended_on: '2026-10-20' }), sub({ status: 'cancelled' })];
    expect(savedByCancelling(list, TODAY, same)).toEqual({ amount: 0, count: 0 });
  });
});

it('reads a month from a day', () => expect(monthOf('2026-12-20')).toBe('2026-12'));
