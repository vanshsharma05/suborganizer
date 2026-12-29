import { describe, expect, it } from 'vitest';
import { shares } from './split';

describe('shares', () => {
  it('splits evenly when it can', () => {
    expect(shares(900, 3)).toEqual([300, 300, 300]);
  });

  it('gives the odd paise to the first shares', () => {
    expect(shares(1000, 3)).toEqual([333.34, 333.33, 333.33]);
    expect(shares(0.02, 3)).toEqual([0.01, 0.01, 0]);
  });

  it('always adds up to the bill', () => {
    for (const [total, people] of [[1234.56, 7], [99.99, 4], [100000, 6], [10.1, 3], [1, 11]]) {
      const sum = shares(total, people).reduce((n, x) => n + Math.round(x * 100), 0);
      expect(sum).toBe(Math.round(total * 100));
    }
  });

  it('has nothing to split between nobody', () => {
    expect(shares(500, 0)).toEqual([]);
  });
});
