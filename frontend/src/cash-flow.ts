/**
 * What is left to spend this month, and what moves next.
 *
 * Pure: every screen that shows either number reads it from here.
 */

import type { Income, Loan, Subscription } from './api';
import { shiftISODate } from './dates';
import { arrivals, type Arrival } from './income';
import { openDebts, type Debt } from './loans';
import { firstDay, lastDay, monthOf, sum, type Entry } from './month';
import { upcomingCharges, type Charge } from './upcoming';
import type { Pocket } from './wallet';

type Convert = (amount: number, currency: string | undefined) => number;

export type MonthFlow = {
  /** Income dated this month, including any still on its way. */
  income: number;
  /** The part of `income` that has not arrived yet. */
  expected: number;
  /** Given back to the owner, or borrowed by them. */
  gotBack: number;
  borrowed: number;
  spent: number;
  /** Bills and subscriptions still to be charged before the month ends. */
  due: number;
  lent: number;
  paidBack: number;
  /** Everything in, minus everything out. Negative when more goes out. */
  left: number;
  /** `left` spread over the days that remain, today included. */
  perDay: number;
};

/**
 * This month's money, in and out.
 *
 * A salary counts for the whole of the month it is dated in, before and after
 * it lands. Otherwise someone paid on the 30th would look broke for 29 days.
 * Money a friend owes counts only once it is back.
 */
export function monthFlow({ entries, subs, incomes, loans, today, convert }: {
  entries: readonly Entry[];
  subs: readonly Subscription[];
  incomes: readonly Income[];
  loans: readonly Loan[];
  today: string;
  convert: Convert;
}): MonthFlow {
  const month = monthOf(today);
  const end = lastDay(month);
  const now = (iso: string): boolean => monthOf(iso) === month;
  const total = (rows: readonly { amount: number; currency: string }[]): number =>
    rows.reduce((n, r) => n + convert(r.amount, r.currency), 0);

  const coming = arrivals(incomes, firstDay(month), end, convert);
  const of = (direction: Loan['direction']): readonly Loan[] => loans.filter((l) => l.direction === direction);
  const given = (direction: Loan['direction']): number => total(of(direction).filter((l) => now(l.given_on)));
  const back = (direction: Loan['direction']): number =>
    total(of(direction).flatMap((l) =>
      l.repayments.filter((r) => now(r.paid_on)).map((r) => ({ amount: r.amount, currency: l.currency }))));

  const flow = {
    income: sum(coming),
    expected: sum(coming.filter((a) => a.on > today)),
    gotBack: back('lent'),
    borrowed: given('borrowed'),
    spent: sum(entries.filter((e) => now(e.on))),
    due: upcomingCharges(subs, shiftISODate(today, 1), end)
      .reduce((n, c) => n + convert(c.sub.amount, c.sub.currency), 0),
    lent: given('lent'),
    paidBack: back('borrowed'),
  };
  const left = flow.income + flow.gotBack + flow.borrowed - flow.spent - flow.due - flow.lent - flow.paidBack;
  const days = Number(end.slice(8)) - Number(today.slice(8)) + 1;
  return { ...flow, left, perDay: Math.max(0, left) / days };
}

/** One thing about to happen to someone's money. */
export type Move =
  | { kind: 'charge'; id: string; on: string; amount: number; charge: Charge }
  | { kind: 'income'; id: string; on: string; amount: number; arrival: Arrival }
  | { kind: 'debt'; id: string; on: string; amount: number; debt: Debt }
  | { kind: 'bill'; id: string; on: string; amount: number; card: string };

/**
 * Everything going out and coming in between two days, soonest first. A debt
 * that is already late sits on today, because that is when to act on it.
 */
export function nextMoves({ subs, incomes, loans, pockets, today, until, convert }: {
  subs: readonly Subscription[];
  incomes: readonly Income[];
  loans: readonly Loan[];
  pockets: readonly Pocket[];
  today: string;
  until: string;
  convert: Convert;
}): Move[] {
  const debts = [...openDebts(loans, 'lent', today, convert), ...openDebts(loans, 'borrowed', today, convert)];
  const moves: Move[] = [
    ...upcomingCharges(subs, today, until).map((charge): Move => ({
      kind: 'charge', id: `c:${charge.sub.id}:${charge.on}`, on: charge.on, charge,
      amount: -convert(charge.sub.amount, charge.sub.currency),
    })),
    ...arrivals(incomes, today, until, convert).map((arrival): Move => ({
      kind: 'income', id: `i:${arrival.id}`, on: arrival.on, amount: arrival.amount, arrival,
    })),
    ...debts.filter((d) => d.due !== null && d.due <= until).map((debt): Move => ({
      kind: 'debt', id: `d:${debt.direction}:${debt.key}`, on: debt.due! < today ? today : debt.due!, debt,
      amount: debt.direction === 'lent' ? debt.amount : -debt.amount,
    })),
    ...pockets.flatMap(({ method, now, due }): Move[] => (due && now && due <= until
      ? [{ kind: 'bill', id: `b:${method.id}`, on: due, amount: -now, card: method.label }]
      : [])),
  ];
  return moves.sort((a, b) => a.on.localeCompare(b.on));
}
