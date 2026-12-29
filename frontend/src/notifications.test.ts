import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loan, Subscription } from './api';
import { newMethod } from './payment-methods';
import { pockets } from './wallet';

type Sent = { identifier: string; content: { title: string }; trigger: { date: Date } };

const { sent } = vi.hoisted(() => ({ sent: [] as Sent[] }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: () => {},
  getPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
  getAllScheduledNotificationsAsync: async () => [],
  cancelAllScheduledNotificationsAsync: async () => {},
  scheduleNotificationAsync: async (one: Sent) => void sent.push(one),
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
}));
vi.mock('./currency', () => ({ fmtMoney: (n: number) => `₹${n}` }));

/* eslint-disable import/first -- the mocks have to be in place before this loads. */
import { clearReminders, rescheduleReminders } from './notifications';

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'rent', name: 'Rent', amount: 9000, currency: 'INR', billing_cycle: 'monthly', category: 'Bills',
  next_renewal: '2026-12-30', anchor_day: 30, status: 'active', created_at: '2026-12-01T06:00:00Z', reminder_days_before: 3, ...over,
});
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'l', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-12-01', due_on: '2027-01-05',
  note: null, closed_on: null, payment_method: null, created_at: '2026-12-01T06:00:00Z', repayments: [], ...over,
});

/** What the phone is asked to say, and when. */
async function said(about: Partial<Parameters<typeof rescheduleReminders>[0]>): Promise<string[]> {
  sent.length = 0;
  await rescheduleReminders({ subs: [], loans: [], pockets: [], currency: 'INR', ...about });
  return sent.map((n) => `${n.trigger.date.getMonth() + 1}/${n.trigger.date.getDate()} ${n.content.title}`);
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 29, 12), toFake: ['Date'] });
  await clearReminders();
});
afterEach(() => vi.useRealTimers());

describe('reminders', () => {
  it('moves on to the next month once this one is too close to warn about', async () => {
    expect(await said({ subs: [sub()] })).toEqual(['1/27 Rent takes ₹9000 in 3 days']);
  });
  it('waits until after what was already kept', async () => {
    expect(await said({ subs: [sub({ next_renewal: '2027-01-10', anchor_day: 10, snoozed_until: '2027-01-10' })] })).toEqual(['1/7 Rent takes ₹9000 in 3 days']);
    expect(await said({ subs: [sub({ next_renewal: '2027-01-10', anchor_day: 10, snoozed_until: '2027-01-11' })] })).toEqual(['2/7 Rent takes ₹9000 in 3 days']);
  });
  it('has nothing to say about a payment after the last one', async () => {
    expect(await said({ subs: [sub({ last_on: '2026-12-30' })] })).toEqual([]);
  });
  it('still speaks of what is due next when something else is late', async () => {
    const late = loan({ id: 'old', amount: 100, due_on: '2026-12-20' });
    expect(await said({ loans: [late, loan()] })).toEqual(['1/3 Rahul gives back ₹5000 in 2 days', '1/5 Rahul gives back ₹5000 today']);
  });
  it('speaks of the next card bill that has something on it', async () => {
    const card = { ...newMethod('Visa', 'card'), id: 'visa', balance: 3000, balance_at: '2026-12-28T06:00:00Z', due_day: 5 };
    const all = pockets([card], { expenses: [], subs: [], incomes: [], loans: [], transfers: [], changes: [], today: '2026-12-29', convert: (n) => n });
    expect(await said({ pockets: all })).toEqual(['1/2 Visa bill is due in 3 days', '1/5 Visa bill is due today']);
  });
});
