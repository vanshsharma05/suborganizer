/**
 * How much is in each place someone keeps money.
 *
 * The app cannot see a bank account. Its owner says once what is in it, and
 * everything written down after that moment is added or taken away. Anything
 * dated before it is already inside the number they typed.
 */

import type { Expense, Income, Loan, PriceChange, Subscription } from './api';
import { parseISODate, toISODate } from './dates';
import { arrivals } from './income';
import { chargesOf } from './month';
import { methodLabel, type PaymentMethod } from './payment-methods';

type Convert = (amount: number, currency: string | undefined) => number;

type Moved = { method: string; amount: number; on: string; at: string | null };

/** Every amount that has moved, signed, and how it was paid. */
function everyMove({ expenses, subs, changes, loans, incomes, today, convert }: {
  expenses: readonly Expense[];
  subs: readonly Subscription[];
  changes: readonly PriceChange[];
  loans: readonly Loan[];
  incomes: readonly Income[];
  today: string;
  convert: Convert;
}): Moved[] {
  const sign = { lent: -1, borrowed: 1 } as const;
  return [
    ...expenses.map((e) => ({
      method: methodLabel(e.payment_method), amount: -convert(e.amount, e.currency), on: e.spent_on, at: e.created_at,
    })),
    ...subs.flatMap((s) => chargesOf(s, changes, today).map((c) => ({
      method: methodLabel(s.payment_method), amount: -convert(c.amount, s.currency), on: c.on, at: null,
    }))),
    ...loans.flatMap((l) => [
      { method: methodLabel(l.payment_method), amount: sign[l.direction] * convert(l.amount, l.currency), on: l.given_on, at: l.created_at },
      ...l.repayments.map((r) => ({
        method: methodLabel(r.payment_method), amount: -sign[l.direction] * convert(r.amount, l.currency), on: r.paid_on, at: r.created_at,
      })),
    ]),
    ...arrivals(incomes, '2000-01-01', today, convert).map((a) => ({
      method: methodLabel(a.income.payment_method), amount: a.amount, on: a.on,
      at: a.income.repeats === 'once' ? a.income.created_at : null,
    })),
  ];
}

/** The local day a server time falls on. */
const dayOf = (at: string): string => toISODate(new Date(at));

/**
 * Whether something happened after the balance was typed. On the same day the
 * times decide. Something worked out rather than written down has no time, and
 * is taken to be in the number already.
 */
function isAfter(move: Moved, since: string): boolean {
  const day = dayOf(since);
  if (move.on !== day) return move.on > day;
  return move.at !== null && Date.parse(move.at) > Date.parse(since);
}

export type Pocket = {
  method: PaymentMethod;
  /** What should be in it now. Null when its owner never said. */
  now: number | null;
};

/**
 * What is in each place today.
 *
 * UPI has no money of its own: a payment comes straight out of a bank account.
 * With no amount set for the UPI app, it is taken from the first bank that has
 * one. Card payments are left alone, because most cards are paid later.
 */
export function pockets(
  methods: readonly PaymentMethod[],
  written: Parameters<typeof everyMove>[0],
): Pocket[] {
  const moves = everyMove(written);
  const bank = methods.find((m) => m.kind === 'bank' && m.balance !== null);
  const feeds = new Map<string, PaymentMethod>();
  for (const m of methods) {
    const from = m.balance !== null ? m : m.kind === 'upi' ? bank : undefined;
    if (from) feeds.set(m.label, from);
  }

  return methods.map((method) => {
    if (method.balance === null || !method.balance_at) return { method, now: null };
    const since = method.balance_at;
    const moved = moves
      .filter((m) => feeds.get(m.method)?.id === method.id && isAfter(m, since))
      .reduce((n, m) => n + m.amount, 0);
    return { method, now: Math.round((method.balance + moved) * 100) / 100 };
  });
}

/** The two that are money today. A UPI app or a card is a way to reach it. */
export const holdsMoney = (m: PaymentMethod): boolean =>
  m.kind === 'cash' || m.kind === 'bank' || m.kind === 'wallet';

/** "since Monday" needs a day, not a time. */
export const setOn = (m: PaymentMethod): string | null =>
  m.balance_at && parseISODate(dayOf(m.balance_at)) ? dayOf(m.balance_at) : null;
