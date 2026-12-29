import { describe, expect, it } from 'vitest';
import { CATEGORIES, categoryOf, storedNamesFor } from './categories';
import { guessKind, methodLabel, NO_METHOD } from './payment-methods';
import { searchServices, serviceNamed, SERVICES } from './services';

describe('categories', () => {
  it('finds a home for every name older versions stored', () => {
    expect(categoryOf('Transport').id).toBe('Travel');
    expect(categoryOf('Utilities').id).toBe('Bills');
    expect(categoryOf('Fitness').id).toBe('Health');
  });
  it('falls back to Other', () => {
    expect(categoryOf('Nonsense').id).toBe('Other');
    expect(categoryOf(null).id).toBe('Other');
  });
  it('lists old names after the current one', () => {
    expect(storedNamesFor('Travel')).toEqual(['Travel', 'Transport', 'Fuel']);
  });
});

describe('services', () => {
  it('uses only categories that exist', () => {
    const ids = new Set<string>(CATEGORIES.map((c) => c.id));
    expect(SERVICES.filter((s) => !ids.has(s.category))).toEqual([]);
  });
  it('has no name twice', () => {
    expect(new Set(SERVICES.map((s) => s.name)).size).toBe(SERVICES.length);
  });
  it('matches however it is typed', () => {
    expect(serviceNamed('jio hotstar')?.name).toBe('JioHotstar');
    expect(searchServices('prime').map((s) => s.name)).toEqual(['Amazon Prime']);
    expect(serviceNamed('  ')).toBeUndefined();
  });
});

describe('payment methods', () => {
  it('reads what older versions packed together', () => {
    expect(methodLabel('upi|Google Pay||1')).toBe('Google Pay');
    expect(methodLabel('card|||')).toBe('Card');
    expect(methodLabel('HDFC card')).toBe('HDFC card');
    expect(methodLabel(null)).toBe(NO_METHOD);
  });
  it('guesses the kind from a name', () => {
    expect(guessKind('GPay')).toBe('upi');
    expect(guessKind('SBI RuPay')).toBe('card');
    expect(guessKind('Mum')).toBeNull();
  });
});
