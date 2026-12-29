/** The days money comes in. Pure, and in calendar days throughout. */

import type { Income } from './api';
import { advanceRenewal, anchorDayOf, currentRenewal } from './cycles';

type Convert = (amount: number, currency: string | undefined) => number;

export type Arrival = {
  /** Unique for each arrival of a repeating income. */
  id: string;
  income: Income;
  /** `YYYY-MM-DD`. */
  on: string;
  /** In the person's own currency. */
  amount: number;
};

/** The days one income comes between two days, both included. */
export function incomeDates(income: Income, from: string, until: string): string[] {
  const { starts_on: start, repeats, ended_on: end } = income;
  const open = (on: string): boolean => on <= until && (!end || on < end);
  if (repeats === 'once') return start >= from && open(start) ? [start] : [];

  // Every step is anchored to its own day, so a salary on the 31st comes back
  // to the 31st after February.
  const anchor = income.anchor_day ?? anchorDayOf(start);
  const out: string[] = [];
  for (let on = currentRenewal(start, repeats, from, anchor); open(on); on = advanceRenewal(on, repeats, anchor)) {
    out.push(on);
  }
  return out;
}

/** Everything that comes in between two days, soonest first. */
export function arrivals(
  incomes: readonly Income[],
  from: string,
  until: string,
  convert: Convert,
): Arrival[] {
  return incomes
    .flatMap((income) => incomeDates(income, from, until).map((on) => ({
      id: `${income.id}:${on}`, income, on, amount: convert(income.amount, income.currency),
    })))
    .sort((a, b) => a.on.localeCompare(b.on));
}
