import { describe, expect, it } from 'vitest';
import { findAnomalies, type Charge } from './anomalies';

const c = (merchant: string, amount: number, on: string, category = 'Food'): Charge =>
  ({ merchant, amount, on, category });

describe('findAnomalies — category spikes', () => {
  const history = [
    c('Swiggy', 2000, '2026-06-04'), c('Zomato', 1000, '2026-06-20'),
    c('Swiggy', 2200, '2026-07-06'), c('Zomato', 800, '2026-07-19'),
  ];

  it('reports a category several times its own normal', () => {
    const found = findAnomalies([c('Swiggy', 9000, '2026-08-08')], history);
    const spike = found.find((a) => a.kind === 'category-spike');
    expect(spike).toBeTruthy();
    expect(spike?.kind === 'category-spike' && spike.multiple).toBeGreaterThan(2);
  });

  it('stays quiet about a normal month', () => {
    const found = findAnomalies([c('Swiggy', 2100, '2026-08-08')], history);
    expect(found.filter((a) => a.kind === 'category-spike')).toHaveLength(0);
  });

  // 2x of a small number is noise, and noise is what makes people mute an app.
  it('ignores a big multiple of a trivial amount', () => {
    const small = [
      c('Kirana', 100, '2026-06-04', 'Groceries'),
      c('Kirana', 120, '2026-07-04', 'Groceries'),
    ];
    const found = findAnomalies([c('Kirana', 400, '2026-08-04', 'Groceries')], small);
    expect(found.filter((a) => a.kind === 'category-spike')).toHaveLength(0);
  });

  it('will not call anything unusual off one month of history', () => {
    const found = findAnomalies(
      [c('Swiggy', 9000, '2026-08-08')],
      [c('Swiggy', 500, '2026-07-08')],
    );
    expect(found.filter((a) => a.kind === 'category-spike')).toHaveLength(0);
  });
});

describe('findAnomalies — new merchants', () => {
  const history = [c('Swiggy', 2000, '2026-06-04'), c('Swiggy', 2200, '2026-07-06')];

  it('reports a name that has never charged before', () => {
    const found = findAnomalies([c('AcmeCorp', 4999, '2026-08-08')], history);
    expect(found.some((a) => a.kind === 'new-merchant' && a.merchant === 'AcmeCorp')).toBe(true);
  });

  it('does not report a small first charge', () => {
    const found = findAnomalies([c('Chaiwala', 60, '2026-08-08')], history);
    expect(found.filter((a) => a.kind === 'new-merchant')).toHaveLength(0);
  });

  it('reports each new merchant once, not once per charge', () => {
    const found = findAnomalies(
      [c('AcmeCorp', 4999, '2026-08-08'), c('AcmeCorp', 5200, '2026-08-19')],
      history,
    );
    expect(found.filter((a) => a.kind === 'new-merchant')).toHaveLength(1);
  });

  it('is not fooled by casing', () => {
    const found = findAnomalies([c('SWIGGY', 2100, '2026-08-08')], history);
    expect(found.filter((a) => a.kind === 'new-merchant')).toHaveLength(0);
  });
});

describe('findAnomalies — a charge unlike that merchant own normal', () => {
  const history = [
    c('Swiggy', 400, '2026-06-04'), c('Swiggy', 500, '2026-06-14'),
    c('Swiggy', 450, '2026-07-06'), c('Swiggy', 420, '2026-07-19'),
  ];

  it('reports a charge far above what that merchant usually costs', () => {
    const found = findAnomalies([c('Swiggy', 6000, '2026-08-08')], history);
    expect(found.some((a) => a.kind === 'unusual-charge')).toBe(true);
  });

  it('needs more than one prior charge before it has an opinion', () => {
    const found = findAnomalies(
      [c('Blinkit', 6000, '2026-08-08', 'Groceries')],
      [c('Blinkit', 300, '2026-07-08', 'Groceries')],
    );
    expect(found.filter((a) => a.kind === 'unusual-charge')).toHaveLength(0);
  });
});

describe('findAnomalies — ordering', () => {
  it('puts the biggest surprise in money first, not the biggest ratio', () => {
    const history = [
      c('Rent', 20000, '2026-06-01', 'Utilities'), c('Rent', 20000, '2026-07-01', 'Utilities'),
      c('Tea', 100, '2026-06-02', 'Food'), c('Tea', 100, '2026-07-02', 'Food'),
    ];
    const found = findAnomalies(
      [c('Rent', 50000, '2026-08-01', 'Utilities'), c('Tea', 1200, '2026-08-02', 'Food')],
      history,
    );
    expect(found.length).toBeGreaterThan(0);
    const first = found[0];
    const size = first.kind === 'category-spike' ? first.thisMonth : first.amount;
    expect(size).toBeGreaterThan(10000);
  });

  it('returns nothing when there is nothing to say', () => {
    expect(findAnomalies([], [])).toEqual([]);
  });
});
