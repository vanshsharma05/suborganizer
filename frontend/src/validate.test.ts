import { describe, expect, it } from 'vitest';
import { looksLikeEmail, parseAmount} from './validate';

describe('looksLikeEmail', () => {
  it('accepts an ordinary address', () => {
    expect(looksLikeEmail('someone@example.com')).toBe(true);
  });

  /**
   * The failures that matter. Every address below belongs to somebody, and
   * rejecting one means that person cannot create an account at all — with an
   * error blaming them for typing their own email wrongly.
   */
  it.each([
    ['plus tag', 'taskteamprosupport+store@gmail.com'],
    ['dots in the local part', 'first.last@example.com'],
    ['subdomain', 'someone@mail.example.co.in'],
    ['long TLD', 'someone@example.technology'],
    ['apostrophe', "o'brien@example.ie"],
    ['digits', 'user123@example.com'],
    ['hyphenated domain', 'someone@my-company.com'],
    ['single-letter local part', 'a@example.com'],
    ['uppercase', 'Someone@Example.COM'],
  ])('accepts %s', (_label, address) => {
    expect(looksLikeEmail(address)).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['no at sign', 'someone.example.com'],
    ['no domain', 'someone@'],
    ['no local part', '@example.com'],
    ['no dot in domain', 'someone@example'],
    ['a space inside', 'some one@example.com'],
    ['two at signs', 'some@one@example.com'],
  ])('rejects %s', (_label, address) => {
    expect(looksLikeEmail(address)).toBe(false);
  });

  it('ignores surrounding whitespace, which phone keyboards add', () => {
    expect(looksLikeEmail('  someone@example.com  ')).toBe(true);
  });

  it('does not accept an address that is only whitespace-padded rubbish', () => {
    expect(looksLikeEmail('   @   ')).toBe(false);
  });
});

describe('parseAmount', () => {
  /**
   * The two that were silently wrong. parseFloat stops at the first character
   * it does not understand: '12,50' became 12 and '1,299' became 1, both of
   * which pass Number.isFinite and saved without complaint.
   */
  it('reads a comma decimal separator', () => {
    expect(parseAmount('12,50')).toBe(12.5);
    expect(parseAmount('0,99')).toBe(0.99);
  });

  it('reads grouping commas as grouping, not as a decimal point', () => {
    expect(parseAmount('1,299')).toBe(1299);
    expect(parseAmount('1,00,000')).toBe(100000);
    expect(parseAmount('1,000,000')).toBe(1000000);
  });

  it('handles both separators together, either way round', () => {
    expect(parseAmount('1,299.50')).toBe(1299.5);
    expect(parseAmount('1.299,50')).toBe(1299.5);
  });

  it('reads a plain number', () => {
    expect(parseAmount('649')).toBe(649);
    expect(parseAmount('12.5')).toBe(12.5);
  });

  it('strips currency symbols and stray spacing', () => {
    expect(parseAmount('₹ 1,299')).toBe(1299);
    expect(parseAmount('$12.99')).toBe(12.99);
  });

  /** Empty and junk must not read as zero — zero is a valid price. */
  it('returns NaN for nothing usable', () => {
    expect(Number.isNaN(parseAmount(''))).toBe(true);
    expect(Number.isNaN(parseAmount('abc'))).toBe(true);
  });
});
