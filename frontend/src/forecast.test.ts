import { describe, expect, it } from 'vitest';
import { committedThisMonth, forecastMonth } from './forecast';

const same = (amount: number): number => amount;
const AUG_10 = new Date(2026, 7, 10);

const sub = (name: string, next_renewal: string, amount: number, status = 'active') =>
  ({ name, next_renewal, amount, status, currency: 'INR' });

describe('committedThisMonth', () => {
  it('takes only what renews between today and month end', () => {
    const found = committedThisMonth(
      [
        sub('Netflix', '2026-08-15', 649),
        sub('Spotify', '2026-08-05', 119),
        sub('iCloud', '2026-09-02', 75),
        sub('Prime', '2026-08-31', 299),
      ],
      AUG_10,
      same,
    );
    expect(found.map((c) => c.name)).toEqual(['Netflix', 'Prime']);
  });

  it('counts a charge falling today', () => {
    const found = committedThisMonth([sub('Netflix', '2026-08-10', 649)], AUG_10, same);
    expect(found).toHaveLength(1);
  });

  it('ignores paused and cancelled subscriptions', () => {
    const found = committedThisMonth(
      [
        sub('Netflix', '2026-08-15', 649, 'paused'),
        sub('Hotstar', '2026-08-20', 299, 'cancelled'),
      ],
      AUG_10,
      same,
    );
    expect(found).toHaveLength(0);
  });
});

describe('forecastMonth', () => {
  const committed = [{ name: 'Netflix', amount: 649, on: '2026-08-15' }];

  // The point of the whole module: Netflix will charge whether or not anyone
  // thinks about it, so it is not headroom.
  it('subtracts what is already committed from what is safe to spend', () => {
    const f = forecastMonth({ spent: 8000, committed, today: AUG_10, cap: 20000 });
    expect(f.safeToSpend).toBe(20000 - 8000 - 649);
  });

  it('projects the month from the run rate, plus commitments', () => {
    const f = forecastMonth({ spent: 8000, committed, today: AUG_10, cap: null });
    expect(f.projectedVariable).toBe(24800);
    expect(f.projectedTotal).toBe(24800 + 649);
  });

  it('says nothing rather than inventing a limit', () => {
    const f = forecastMonth({ spent: 8000, committed, today: AUG_10, cap: null });
    expect(f.safeToSpend).toBeNull();
    expect(f.safePerDay).toBeNull();
  });

  it('does not go negative when the budget is already gone', () => {
    const f = forecastMonth({ spent: 30000, committed, today: AUG_10, cap: 20000 });
    expect(f.safeToSpend).toBe(0);
  });

  it('includes today in the days left to spend', () => {
    const f = forecastMonth({ spent: 0, committed: [], today: new Date(2026, 7, 31), cap: 3100 });
    expect(f.daysLeft).toBe(0);
    expect(f.safePerDay).toBe(3100);
  });
});
