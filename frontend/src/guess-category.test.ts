import { describe, expect, it } from 'vitest';
import { guessCategory } from './guess-category';

describe('guessCategory', () => {
  it.each([
    ['Swiggy', 'Food'], ['Swiggy Instamart', 'Groceries'], ['Evening chai', 'Food'],
    ['Uber to office', 'Travel'], ['Petrol', 'Travel'], ['Netflix', 'Entertainment'],
    ['Rent', 'Bills'], ['Jio recharge', 'Bills'], ['Apollo pharmacy', 'Health'], ['Myntra', 'Shopping'],
    ['BookMyShow', 'Entertainment'], ['Training shoes', 'Shopping'],
  ])('%s is %s', (name, category) => {
    expect(guessCategory(name)).toBe(category);
  });

  it('says nothing rather than guess at a stranger', () => {
    for (const name of ['', 'Ravi', 'Steam cleaning', 'Water heater', 'Cable', 'Chair', 'Small fries']) expect(guessCategory(name)).toBeNull();
  });
});
