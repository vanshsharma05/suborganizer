import { describe, expect, it } from 'vitest';
import { budgetStatus, budgetHeadline, daysInMonth, OVERALL, type Budget } from './budgets';

const cap = (amount: number): Budget =>
  ({ category: OVERALL, amount, currency: 'INR', includes_subscriptions: false });

describe('budgetStatus', () => {
  it('reports what is left', () => {
    const s = budgetStatus(cap(20000), 8000, 15, 30);
    expect(s.remaining).toBe(12000);
    expect(s.ratio).toBeCloseTo(0.4);
    expect(s.state).toBe('under');
  });

  it('never reports a negative remaining', () => {
    const s = budgetStatus(cap(20000), 25000, 20, 30);
    expect(s.remaining).toBe(0);
    expect(s.state).toBe('over');
  });

  // The number the whole feature exists for: 60% spent is fine on the 25th and
  // a problem on the 10th, and only the projection tells them apart.
  it('warns while still under budget, if the pace does not hold', () => {
    const early = budgetStatus(cap(20000), 12000, 10, 30);
    expect(early.state).toBe('under');
    expect(early.projected).toBe(36000);
    expect(early.onTrackToOverspend).toBe(true);

    const late = budgetStatus(cap(20000), 12000, 25, 30);
    expect(late.projected).toBeCloseTo(14400);
    expect(late.onTrackToOverspend).toBe(false);
  });

  it('does not extrapolate a month out of day one', () => {
    const s = budgetStatus(cap(20000), 3000, 1, 31);
    expect(s.projected).toBe(3000);
    expect(s.onTrackToOverspend).toBe(false);
  });

  it('spreads what is left over the days that remain', () => {
    const s = budgetStatus(cap(20000), 10000, 20, 30);
    expect(s.dailyAllowance).toBe(1000);
  });

  it('does not divide by zero on the last day', () => {
    const s = budgetStatus(cap(20000), 15000, 30, 30);
    expect(Number.isFinite(s.dailyAllowance)).toBe(true);
    expect(s.dailyAllowance).toBe(5000);
  });

  it('survives a zero cap without producing Infinity', () => {
    const s = budgetStatus(cap(0), 500, 10, 30);
    expect(Number.isFinite(s.ratio)).toBe(true);
    expect(s.onTrackToOverspend).toBe(false);
  });
});

describe('budgetHeadline', () => {
  const fmt = (n: number): string => 'Rs' + Math.round(n);

  it('leads with the overspend when there is one', () => {
    expect(budgetHeadline(budgetStatus(cap(20000), 25000, 20, 30), fmt))
      .toBe('Rs5000 over budget');
  });

  it('warns about the pace before the line is crossed', () => {
    expect(budgetHeadline(budgetStatus(cap(20000), 12000, 10, 30), fmt))
      .toContain('Heading for');
  });

  it('is quiet when there is nothing to say', () => {
    expect(budgetHeadline(budgetStatus(cap(20000), 2000, 15, 30), fmt))
      .toBe('Rs18000 left');
  });
});

describe('daysInMonth', () => {
  it('knows February in a leap year', () => {
    expect(daysInMonth(new Date(2028, 1, 1))).toBe(29);
    expect(daysInMonth(new Date(2026, 1, 1))).toBe(28);
  });
});
