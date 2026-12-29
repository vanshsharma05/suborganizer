import { describe, expect, it } from 'vitest';
import type { Subscription } from './api';
import { needsAnswer, upcomingCharges, whenLabel } from './upcoming';

const TODAY = '2026-12-20';
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'a', name: 'Spotify', amount: 139, billing_cycle: 'monthly', category: 'Entertainment',
  next_renewal: '2026-12-22', anchor_day: 22, status: 'active', reminder_days_before: 3, ...over,
});

describe('upcomingCharges', () => {
  it('includes today and the last day asked for', () => {
    const list = [sub({ next_renewal: TODAY, anchor_day: 20 }), sub({ id: 'b', next_renewal: '2026-12-31', anchor_day: 31 })];
    expect(upcomingCharges(list, TODAY, '2026-12-31').map((c) => c.days)).toEqual([0, 11]);
  });
  it('shows a weekly payment once a week', () => {
    const weekly = sub({ billing_cycle: 'weekly', next_renewal: '2026-12-21' });
    expect(upcomingCharges([weekly], TODAY, '2027-01-05').map((c) => c.on)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
  });
  it('rolls a stale date forward', () => {
    expect(upcomingCharges([sub({ next_renewal: '2026-08-22' })], TODAY, '2026-12-31')[0].on).toBe('2026-12-22');
  });
  it('keeps the 31st through a short month', () => {
    const last = sub({ next_renewal: '2027-01-31', anchor_day: 31 });
    expect(upcomingCharges([last], '2027-01-15', '2027-03-31').map((c) => c.on)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('leaves out what is paused or cancelled', () => {
    expect(upcomingCharges([sub({ status: 'paused' }), sub({ status: 'cancelled' })], TODAY, '2027-12-31')).toEqual([]);
  });
});

describe('needsAnswer', () => {
  it('asks inside the notice someone chose', () => {
    expect(needsAnswer([sub()], TODAY)).toHaveLength(1);
    expect(needsAnswer([sub({ reminder_days_before: 1 })], TODAY)).toHaveLength(0);
  });
  it('asks again about the renewal after one that was kept', () => {
    // Kept on the 20th, so quiet until the 23rd.
    const kept = sub({ snoozed_until: '2026-12-23' });
    expect(needsAnswer([kept], '2026-12-22')).toHaveLength(0);
    expect(needsAnswer([kept], '2027-01-18')).toHaveLength(0);
    expect(needsAnswer([kept], '2027-01-19')).toHaveLength(1);
  });
  it('stays quiet while snoozed', () => {
    expect(needsAnswer([sub({ snoozed_until: '2026-12-21' })], TODAY)).toHaveLength(0);
    expect(needsAnswer([sub({ snoozed_until: TODAY })], TODAY)).toHaveLength(1);
  });
  it('gives a week of notice on a free trial', () => {
    const trial = sub({ is_trial: true, trial_ends: '2026-12-26', next_renewal: '2026-12-26', anchor_day: 26 });
    expect(needsAnswer([trial], TODAY)).toHaveLength(1);
  });
});

it('says when in plain words', () => {
  expect([0, 1, 5].map(whenLabel)).toEqual(['Today', 'Tomorrow', 'In 5 days']);
});
