import { describe, expect, it } from 'vitest';
import { fmtMoney } from './currency';

describe('fmtMoney', () => {
  it('puts commas where each country does', () => {
    expect(fmtMoney(1234567, 'INR')).toBe('₹12,34,567');
    expect(fmtMoney(1234567, 'USD')).toBe('$1,234,567.00');
  });
  it('shows paise only when there are some, and cents always', () => {
    expect(fmtMoney(99.5, 'INR')).toBe('₹99.50');
    expect(fmtMoney(100, 'INR')).toBe('₹100');
  });
  it('writes the minus before the sign of the currency', () => {
    expect(fmtMoney(-500, 'INR')).toBe('−₹500');
  });
});
