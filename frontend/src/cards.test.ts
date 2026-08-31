import { describe, expect, it } from 'vitest';
import { spendByCard, UNKNOWN_CARD } from './cards';

describe('spendByCard', () => {
  const charges = [
    { label: 'HDFC Visa 4417', merchant: 'Swiggy', amount: 1200, kind: 'expense' as const },
    { label: 'HDFC Visa 4417', merchant: 'Netflix', amount: 649, kind: 'subscription' as const },
    { label: 'HDFC Visa 4417', merchant: 'Swiggy', amount: 800, kind: 'expense' as const },
    { label: 'Google Pay', merchant: 'Zepto', amount: 450, kind: 'expense' as const },
    { label: null, merchant: 'Unknown', amount: 5000, kind: 'expense' as const },
  ];

  it('totals each card and counts its charges', () => {
    const [first] = spendByCard(charges);
    expect(first.label).toBe('HDFC Visa 4417');
    expect(first.total).toBe(2649);
    expect(first.count).toBe(3);
  });

  it('splits subscriptions from one-off spending', () => {
    const [first] = spendByCard(charges);
    expect(first.fromSubscriptions).toBe(649);
    expect(first.fromExpenses).toBe(2000);
  });

  it('names the biggest merchant on the card, summed across charges', () => {
    const [first] = spendByCard(charges);
    expect(first.topMerchant).toEqual({ name: 'Swiggy', amount: 2000 });
  });

  // A bucket is not a card. Ranking it first would be a lie about a card.
  it('sinks unlabelled spending to the bottom however large it is', () => {
    const rows = spendByCard(charges);
    expect(rows[rows.length - 1].label).toBe(UNKNOWN_CARD);
    expect(rows[rows.length - 1].total).toBe(5000);
  });

  it('treats blank and missing labels as the same bucket', () => {
    const rows = spendByCard([
      { label: null, merchant: 'A', amount: 100, kind: 'expense' as const },
      { label: '   ', merchant: 'B', amount: 200, kind: 'expense' as const },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(300);
  });

  it('returns nothing for nothing', () => {
    expect(spendByCard([])).toEqual([]);
  });
});
