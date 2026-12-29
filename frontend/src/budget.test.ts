import { expect, it } from 'vitest';
import { budgetPosition } from './budget';

const at = (spent: number, due = 0, today = '2026-12-20') =>
  budgetPosition({ budget: 20000, spent, due, today });

it('takes what is still due off what is left', () => {
  expect(at(10000, 4000).left).toBe(6000);
});
it('spreads what is left over the remaining days, today included', () => {
  expect(at(8000).perDay).toBe(1000);
  expect(at(8000, 0, '2026-12-31').perDay).toBe(12000);
});
it('says how far over it is and never shows a negative amount left', () => {
  expect(at(19000, 3000)).toMatchObject({ left: 0, perDay: 0, over: 2000 });
});
it('knows how much of the month has gone', () => {
  expect(at(0, 0, '2026-12-31').elapsed).toBe(1);
});
it('copes with a budget of nothing', () => {
  expect(budgetPosition({ budget: 0, spent: 10, due: 0, today: '2026-12-01' }).used).toBe(0);
});
