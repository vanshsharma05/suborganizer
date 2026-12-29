import { describe, expect, it } from 'vitest';
import type { PriceChange, Subscription } from './api';
import { findPriceRises } from './price-watch';

function sub(over: Partial<Subscription> = {}): Subscription {
  return {
    id: over.id ?? 'sub-1',
    name: 'Netflix',
    amount: 799,
    currency: 'INR',
    billing_cycle: 'monthly',
    category: 'Entertainment',
    next_renewal: '2026-08-30',
    status: 'active',
    ...over,
  };
}

function change(over: Partial<PriceChange> = {}): PriceChange {
  return {
    id: over.id ?? 'chg-1',
    subscription_id: over.subscription_id ?? 'sub-1',
    old_amount: 649,
    new_amount: 799,
    currency: 'INR',
    changed_at: '2026-07-29T00:00:00Z',
    ...over,
  };
}

describe('findPriceRises', () => {
  /**
   * The one that used to produce a headline number out of nothing.
   *
   * A price typed in dollars, then corrected to rupees, moves amount and
   * currency in a single edit. Subtracting 9.99 from 799 and calling
   * the result a 7898% rise is not a rounding error — it is the app being
   * confidently wrong about money on the screen it sells.
   */
  it('ignores a row where the currency changed, rather than comparing across it', () => {
    const rises = findPriceRises(
      [change({ old_amount: 9.99, old_currency: 'USD', new_amount: 799, currency: 'INR' })],
      [sub()],
    );

    expect(rises).toEqual([]);
  });

  /** The other way round, where the number looks like an ordinary rise. */
  it('ignores a currency change that looks like a small rise', () => {
    const rises = findPriceRises(
      [change({ old_amount: 5, old_currency: 'INR', new_amount: 9.99, currency: 'USD' })],
      [sub({ amount: 9.99, currency: 'USD' })],
    );

    expect(rises).toEqual([]);
  });

  /**
   * Rows written before old_currency existed carry null, and they predate any
   * currency change being recorded at all — so unchanged is the correct reading,
   * and treating null as "unknown, skip" would silently drop real history.
   */
  it('treats a missing old_currency as unchanged', () => {
    const [rise] = findPriceRises([change({ old_currency: null })], [sub()]);

    expect(rise.delta).toBe(150);
  });

  it('reports an increase with percent and annual impact', () => {
    const [rise] = findPriceRises([change()], [sub()]);

    expect(rise.delta).toBe(150);
    expect(rise.percent).toBe(23);
    // Monthly, so twelve of them.
    expect(rise.annualDelta).toBe(1800);
  });

  it('ignores a price decrease — there is nothing to decide', () => {
    const cheaper = change({ old_amount: 799, new_amount: 649 });
    expect(findPriceRises([cheaper], [sub({ amount: 649 })])).toEqual([]);
  });

  it('ignores an unchanged amount', () => {
    expect(findPriceRises([change({ old_amount: 500, new_amount: 500 })], [sub()])).toEqual([]);
  });

  it('ignores sub-1% noise', () => {
    // 1000 -> 1005 is 0.5%, a corrected typo rather than a price rise.
    const noise = change({ old_amount: 1000, new_amount: 1005 });
    expect(findPriceRises([noise], [sub({ amount: 1005 })])).toEqual([]);
  });

  it('keeps a change at exactly the 1% threshold', () => {
    const edge = change({ old_amount: 1000, new_amount: 1010 });
    expect(findPriceRises([edge], [sub({ amount: 1010 })])).toHaveLength(1);
  });

  it('forgets a price that was typed wrong and put right', () => {
    const typo = change({ id: 'typo', old_amount: 149, new_amount: 1990 });
    const fixed = change({ id: 'fixed', old_amount: 1990, new_amount: 199 });
    expect(findPriceRises([fixed, typo], [sub({ amount: 199 })])).toEqual([]);
  });

  it('forgets a price put right on the day it was added', () => {
    expect(findPriceRises([change()], [sub({ created_at: '2026-07-29T06:00:00Z' })])).toEqual([]);
  });

  it('drops a change whose subscription is gone', () => {
    expect(findPriceRises([change({ subscription_id: 'missing' })], [sub()])).toEqual([]);
  });

  it('drops a change on a cancelled subscription', () => {
    expect(findPriceRises([change()], [sub({ status: 'cancelled' })])).toEqual([]);
  });

  it('does not divide by zero when the old amount was zero', () => {
    const fromFree = change({ old_amount: 0, new_amount: 299 });
    expect(findPriceRises([fromFree], [sub({ amount: 299 })])).toEqual([]);
  });

  it('annualises a yearly cycle without multiplying it', () => {
    const yearly = change({ old_amount: 1200, new_amount: 1500 });
    const [rise] = findPriceRises([yearly], [sub({ billing_cycle: 'yearly', amount: 1500 })]);
    expect(rise.annualDelta).toBe(300);
  });

  it('annualises a weekly cycle across 52 weeks', () => {
    const weekly = change({ old_amount: 100, new_amount: 110 });
    const [rise] = findPriceRises([weekly], [sub({ billing_cycle: 'weekly', amount: 110 })]);
    // 10 * 4.33 * 12 — the same maths the dashboard total uses.
    expect(rise.annualDelta).toBeCloseTo(519.6, 1);
  });

  it('sorts by annual impact, worst first', () => {
    const subs = [
      sub({ id: 'small', amount: 110 }),
      sub({ id: 'big', amount: 300 }),
    ];
    const changes = [
      change({ id: 'c-small', subscription_id: 'small', old_amount: 100, new_amount: 110 }),
      change({ id: 'c-big', subscription_id: 'big', old_amount: 100, new_amount: 300 }),
    ];

    expect(findPriceRises(changes, subs).map((r) => r.sub.id)).toEqual(['big', 'small']);
  });
});
