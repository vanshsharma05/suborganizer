import { describe, expect, it } from 'vitest';
import type { Change } from './api';
import { describeChange } from './history';

const money = (n: number, currency: string): string => `${currency === 'USD' ? '$' : '₹'}${n}`;
const say = (item: Change['item'], before: Change['before'], after: Change['after'] = null) => {
  const { title, detail, canUndo } = describeChange({ item, action: after ? 'changed' : 'deleted', before, after }, money, 'INR');
  return [title, detail, canUndo];
};

describe('describeChange', () => {
  const lunch = { merchant: 'Lunch', amount: 250, currency: 'INR', spent_on: '2026-12-28', payment_method: 'GPay', category: 'Food' };

  it('says what was deleted', () => expect(say('expenses', lunch)).toEqual(['Lunch', 'Deleted, ₹250', true]));
  it('says what an amount was and is', () =>
    expect(say('expenses', lunch, { ...lunch, amount: 350 })).toEqual(['Lunch', '₹250 became ₹350', true]));
  it('names a new date and a new name', () =>
    expect(say('expenses', lunch, { ...lunch, merchant: 'Dinner', spent_on: '2026-12-27' })[1]).toBe('Renamed to Dinner, 28 Dec became 27 Dec'));
  it('gives each side its own currency', () =>
    expect(say('expenses', { ...lunch, amount: 800 }, { ...lunch, amount: 10, currency: 'USD' })[1]).toBe('₹800 became $10'));
  it('uses the words on the screens', () =>
    expect(say('expenses', lunch, { ...lunch, category: 'Entertainment', payment_method: 'upi|Google Pay||1' })[1]).toBe('Paid with Google Pay, Moved to Fun'));
  it('knows a cancelled subscription', () =>
    expect(say('subscriptions', { name: 'Netflix', status: 'active' }, { name: 'Netflix', status: 'cancelled' })[1]).toBe('Cancelled'));
  it('knows a debt that was given up on', () =>
    expect(say('loans', { person: 'Rahul', direction: 'lent' }, { person: 'Rahul', direction: 'lent', closed_on: '2026-12-29' })).toEqual(['Lent to Rahul', 'Written off', true]));
  it('shows a balance but does not offer to put it back', () => {
    expect(say('payment_methods', { label: 'SBI', balance: null }, { label: 'SBI', balance: 5000 })).toEqual(['SBI', 'Set to ₹5000', false]);
    expect(say('payment_methods', { label: 'SBI', balance: 9 })[2]).toBe(true);
  });
  it('has words for a change it does not know', () => expect(say('expenses', lunch, { ...lunch, notes: 'x' })[1]).toBe('Details changed'));
});
