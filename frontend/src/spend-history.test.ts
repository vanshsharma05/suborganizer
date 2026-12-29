import { describe, expect, it } from 'vitest';
import { chargeDates, termsOn, type Terms } from './spend-history';

const TODAY = '2026-08-04';

describe('chargeDates', () => {
  it('lists the monthly charges since tracking began, newest first', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-09-15',
      cycle: 'monthly',
      fromISO: '2026-05-01',
      todayISO: TODAY,
    })).toEqual(['2026-07-15', '2026-06-15', '2026-05-15']);
  });

  it('counts a renewal falling exactly today', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-08-04',
      cycle: 'monthly',
      fromISO: '2026-07-01',
      todayISO: TODAY,
    })).toEqual(['2026-08-04', '2026-07-04']);
  });

  it('leaves out the day it counts from', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-09-01',
      cycle: 'monthly',
      fromISO: '2026-07-01',
      todayISO: TODAY,
    })).toEqual(['2026-08-01']);
  });

  it('is empty when nothing has renewed yet', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-12-01',
      cycle: 'yearly',
      fromISO: '2026-07-20',
      todayISO: TODAY,
    })).toEqual([]);
  });

  /**
   * A stored date goes stale for anyone who does not open the app. Walking back
   * from it rather than from the real position would hide every charge since.
   */
  it('finds charges hidden behind a stale renewal date', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-03-10',
      cycle: 'monthly',
      fromISO: '2026-01-01',
      todayISO: TODAY,
    })).toEqual([
      // Not 10 August: that one has not happened yet on the 4th.
      '2026-07-10', '2026-06-10', '2026-05-10',
      '2026-04-10', '2026-03-10', '2026-02-10',
      '2026-01-10',
    ]);
  });

  it('holds the anchor day walking backwards through February', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-04-30',
      cycle: 'monthly',
      anchorDay: 31,
      fromISO: '2025-12-15',
      todayISO: '2026-04-01',
    })).toEqual(['2026-03-31', '2026-02-28', '2026-01-31', '2025-12-31']);
  });

  it('keeps the weekday on a weekly cycle', () => {
    const dates = chargeDates({
      nextRenewalISO: '2026-08-11',
      cycle: 'weekly',
      fromISO: '2026-07-10',
      todayISO: TODAY,
    });
    expect(dates).toEqual(['2026-08-04', '2026-07-28', '2026-07-21', '2026-07-14']);
    for (const d of dates) {
      expect(new Date(`${d}T00:00:00Z`).getUTCDay()).toBe(2); // Tuesday
    }
  });

  it('handles yearly cycles', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-11-20',
      cycle: 'yearly',
      fromISO: '2023-01-05',
      todayISO: TODAY,
    })).toEqual(['2025-11-20', '2024-11-20', '2023-11-20']);
  });

  it('gives up on dates it cannot read rather than spinning', () => {
    expect(chargeDates({
      nextRenewalISO: 'not-a-date',
      cycle: 'monthly',
      fromISO: '2026-01-01',
      todayISO: TODAY,
    })).toEqual([]);
    expect(chargeDates({
      nextRenewalISO: '2026-09-15',
      cycle: 'monthly',
      fromISO: '',
      todayISO: TODAY,
    })).toEqual([]);
  });

  it('is empty when tracking started in the future', () => {
    expect(chargeDates({
      nextRenewalISO: '2026-09-15',
      cycle: 'monthly',
      fromISO: '2026-12-01',
      todayISO: TODAY,
    })).toEqual([]);
  });
});

describe('termsOn', () => {
  const now: Terms = { amount: 799, currency: 'INR', method: 'HDFC card', running: true, cycle: 'monthly', renewal: '2026-08-10' };
  const changes = [
    { changed_at: '2026-03-01T10:00:00Z', old_amount: 499, currency: 'INR' },
    { changed_at: '2026-06-15T10:00:00Z', old_amount: 649, currency: 'INR' },
  ];
  const on = (day: string, list: Parameters<typeof termsOn>[2] = changes) => termsOn(day, now, list).amount;

  it('uses the price of today when nothing ever changed', () => expect(on('2026-01-01', [])).toBe(799));

  /** Today's price for last year's payments would overstate everything that has gone up. */
  it('uses the old price before the first change', () => {
    expect([on('2026-01-15'), on('2026-02-28')]).toEqual([499, 499]);
  });
  it('uses the new price from the day of the change', () => {
    expect([on('2026-03-01'), on('2026-04-10')]).toEqual([649, 649]);
  });
  it('uses the latest price after the last change', () => {
    expect([on('2026-06-15'), on('2026-08-01')]).toEqual([799, 799]);
  });
  it('does not care what order the changes arrive in', () => {
    expect(on('2026-04-10', [...changes].reverse())).toBe(649);
  });
  it('is not fooled by a price typed wrong and put right on the same day', () => {
    const typo = { changed_at: '2026-06-15T10:00:00Z', old_amount: 149, currency: 'INR' };
    const fixed = { changed_at: '2026-06-15T10:01:00Z', old_amount: 1990, currency: 'INR' };
    expect(on('2026-05-01', [fixed, typo])).toBe(149);
  });
  it('keeps the currency it was paid in', () => {
    const moved = { changed_at: '2026-06-15T10:00:00Z', old_amount: 800, old_currency: 'INR', currency: 'USD' };
    expect(termsOn('2026-05-01', { ...now, amount: 10, currency: 'USD' }, [moved])).toEqual({ ...now, amount: 800, currency: 'INR' });
  });
  it('goes back through what it was paid with, how often, and when it was stopped', () => {
    const at = { currency: 'INR', old_amount: 799 };
    const list = [
      { ...at, changed_at: '2026-02-20T10:00:00Z', old_method: null, old_status: 'active' },
      { ...at, changed_at: '2026-03-01T10:00:00Z', old_method: 'Cash', old_status: 'active' },
      { ...at, changed_at: '2026-04-01T10:00:00Z', old_method: 'HDFC card', old_status: 'active' },
      { ...at, changed_at: '2026-05-01T10:00:00Z', old_method: 'HDFC card', old_status: 'paused' },
      { ...at, changed_at: '2026-06-01T10:00:00Z', old_amount: 9000, old_method: 'HDFC card', old_status: 'active', old_cycle: 'yearly', old_renewal: '2027-01-01' },
    ];
    expect(termsOn('2026-02-01', now, list).method).toBeNull();
    expect(termsOn('2026-02-25', now, list)).toMatchObject({ method: 'Cash', running: true, cycle: 'yearly', amount: 799 });
    expect(termsOn('2026-04-10', now, list)).toMatchObject({ method: 'HDFC card', running: false });
    expect(termsOn('2026-05-10', now, list)).toMatchObject({ running: true, cycle: 'yearly', renewal: '2027-01-01', amount: 9000 });
    expect(termsOn('2026-06-01', now, list)).toEqual(now);
  });
});
