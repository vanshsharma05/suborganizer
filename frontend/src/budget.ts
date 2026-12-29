/**
 * Where a monthly budget stands today.
 *
 * What is left is the budget minus what has been spent *and* minus the
 * subscriptions still due this month. That second part is what surprises
 * people: the money is still in the account but it is already promised.
 */

import { lastDay, monthOf } from './month';

/** The stored category name for the whole-month budget. */
export const WHOLE_MONTH = '*';

export type BudgetPosition = {
  /** Spent as a share of the budget. Goes past 1 when over. */
  used: number;
  /** How much of the month has gone, 0 to 1. */
  elapsed: number;
  /** Free to spend after what is still due. Never negative. */
  left: number;
  /** `left` spread over the days remaining, today included. */
  perDay: number;
  /** How far over the budget, counting what is still due. Zero when within it. */
  over: number;
};

export function budgetPosition(input: {
  budget: number;
  spent: number;
  /** Subscriptions still to be charged before the month ends. */
  due: number;
  today: string;
}): BudgetPosition {
  const { budget, spent, due, today } = input;
  const day = Number(today.slice(8));
  const days = Number(lastDay(monthOf(today)).slice(8));
  const free = budget - spent - due;

  return {
    used: budget > 0 ? spent / budget : 0,
    elapsed: day / days,
    left: Math.max(0, free),
    perDay: Math.max(0, free) / (days - day + 1),
    over: Math.max(0, -free),
  };
}
