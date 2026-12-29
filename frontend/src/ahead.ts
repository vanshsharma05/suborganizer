/**
 * The days ahead: what goes out and comes in on each one, what is left after
 * it, and so how much is free to spend today.
 *
 * Pure. Free money is the lowest point of the days ahead. Spending more than
 * that today would leave some later bill unpaid.
 */

import type { Budget } from './api';
import type { Move } from './cash-flow';
import { daysUntilISO, parseISODate, shiftISODate } from './dates';
import { lastDay, monthOf, sum, type Entry } from './month';

type Convert = (amount: number, currency: string | undefined) => number;

export type AheadDay = {
  /** `YYYY-MM-DD`. */
  on: string;
  moves: Move[];
  /** Left at the end of the day with food paid for, counting only money that is sure to come. */
  sure: number;
  /** The same, if everyone who owes money pays and every maybe comes true. */
  hoped: number;
};

export type Ahead = {
  /** Own money today. */
  start: number;
  /** Only days on which something moves, soonest first. */
  days: AheadDay[];
  /** What can be spent today without going short later. Negative when it is short already. */
  free: number;
  /** The day free money is decided by, and what is kept for food until then. */
  tightest: { on: string; food: number };
  /** The first day with less than nothing left, if there is one. */
  short: AheadDay | null;
  /** The next day sure money comes in. */
  payday: string | null;
  /** `free` spread over the days until then. */
  perDay: number;
  /** What is left at the end of every day, today first. */
  line: { on: string; sure: number; hoped: number }[];
};

/** Someone owing money is not the same as having it. */
export const isSure = (move: Move): boolean =>
  move.amount < 0 || (move.kind === 'income' && move.arrival.income.sure);

/** Enough by the end of the day, but only if what comes in that day comes first. */
export function isClose(day: AheadDay): boolean {
  const coming = sum(day.moves.filter((m) => m.amount > 0 && isSure(m)));
  return day.sure >= 0 && day.sure - coming < 0 && day.moves.some((m) => m.amount < 0);
}

/** A food budget as a plan for each day, and what today has used of it. */
export type FoodPlan = { perDay: number; today: number };

const isFood = (category: string): boolean => category === 'Food' || category === 'Groceries';

/**
 * Worked out again every day, so a day that has passed is never still being
 * saved for, and food bought today comes out of today's share.
 */
export function foodPlan(budgets: readonly Budget[], entries: readonly Entry[], today: string, convert: Convert): FoodPlan {
  const days = Number(lastDay(monthOf(today)).slice(8));
  const planned = budgets.filter((b) => isFood(b.category));
  return {
    perDay: planned.reduce((n, b) => n + convert(b.amount, b.currency), 0) / days,
    today: sum(entries.filter((e) => e.on === today && planned.some((b) => b.category === e.category))),
  };
}

export function lookAhead({ have, food, moves, today, until }: {
  /** Own money ready to use today. */
  have: number;
  food: FoodPlan;
  /** From today to `until`. See `nextMoves`. */
  moves: readonly Move[];
  today: string;
  until: string;
}): Ahead {
  const now = parseISODate(today) ?? new Date();
  const eaten = (on: string): number =>
    Math.max(0, food.perDay - food.today) + food.perDay * (daysUntilISO(on, now) ?? 0);

  // Something on a card is paid with its bill. A repeating payment or salary
  // dated today is in today's amount already, unless it was only a maybe.
  const real = moves
    .filter((m) => !(m.kind === 'charge' && m.card) && !((m.kind === 'charge' || m.kind === 'income') && isSure(m) && m.on <= today))
    .sort((a, b) => a.on.localeCompare(b.on) || b.amount - a.amount);

  const days: AheadDay[] = [];
  /** Money after each day's moves, before food. */
  const totals = new Map([[today, { sure: have, hoped: have }]]);
  let [sure, hoped] = [have, have];
  /** The most that can be spent today, and the day that decides it. */
  let low = { on: today, left: have - eaten(today) };
  const look = (on: string): void => {
    const left = sure - eaten(on);
    if (left < low.left) low = { on, left };
  };

  for (const move of real) {
    // The day before new money is when the last of the old runs out.
    if (move.amount > 0 && isSure(move) && move.on > today) look(shiftISODate(move.on, -1));
    if (isSure(move)) sure += move.amount;
    hoped += move.amount;
    if (move.amount < 0) look(move.on);
    totals.set(move.on, { sure, hoped });
    const last = days[days.length - 1];
    const after = { sure: sure - eaten(move.on), hoped: hoped - eaten(move.on) };
    if (last?.on === move.on) Object.assign(last, { moves: [...last.moves, move], ...after });
    else days.push({ on: move.on, moves: [move], ...after });
  }

  const payday = days.find((d) => d.moves.some((m) => m.amount > 0 && isSure(m)))?.on ?? null;
  // With no payday in sight the money has to last as far as can be seen.
  if (!payday) look(until);
  let total = { sure: have, hoped: have };
  const line = Array.from({ length: (daysUntilISO(until, now) ?? 0) + 1 }, (_, i) => {
    const on = shiftISODate(today, i);
    total = totals.get(on) ?? total;
    return { on, sure: total.sure - eaten(on), hoped: total.hoped - eaten(on) };
  });
  return {
    line, start: have, days, free: low.left, payday,
    tightest: { on: low.on, food: eaten(low.on) },
    short: days.find((d) => d.sure < 0) ?? null,
    perDay: Math.max(0, low.left) / Math.max(1, daysUntilISO(payday ?? until, now) ?? 1),
  };
}
