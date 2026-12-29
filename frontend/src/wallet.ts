/**
 * How much is in each place someone keeps money, and what they owe on cards.
 *
 * The app cannot see a bank account. Its owner says once what is in it, and
 * everything written down after that moment is added or taken away. Anything
 * dated before it is already inside the number they typed.
 */

import type { Expense, Income, Loan, PriceChange, Subscription, Transfer } from './api';
import { advanceRenewal, currentRenewal, retreatRenewal } from './cycles';
import { parseISODate, toISODate } from './dates';
import { arrivals } from './income';
import { chargesOf } from './month';
import { methodLabel, type PaymentMethod } from './payment-methods';

type Convert = (amount: number, currency: string | undefined) => number;

type Moved = { method: string; amount: number; on: string; at: string | null; transfer?: true };

/** Everything written down that moves money. */
type Written = {
  expenses: readonly Expense[];
  subs: readonly Subscription[];
  changes: readonly PriceChange[];
  loans: readonly Loan[];
  incomes: readonly Income[];
  transfers: readonly Transfer[];
  today: string;
  convert: Convert;
};

/** Every amount that has moved, signed, and how it was paid. */
function everyMove({ expenses, subs, changes, loans, incomes, transfers, today, convert }: Written): Moved[] {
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
    ...transfers.flatMap((t) => {
      const amount = convert(t.amount, t.currency);
      const move = { on: t.moved_on, at: t.created_at, transfer: true } as const;
      return [{ ...move, method: t.from_method, amount: -amount }, { ...move, method: t.to_method, amount }];
    }),
  ];
}

/** The local day a server time falls on. */
const dayOf = (at: string): string => toISODate(new Date(at));

/**
 * Whether something happened after a moment. On the same day the times decide.
 * Something worked out rather than written down has no time, and is taken to be
 * in the number already.
 */
function isAfter(move: Moved, since: string): boolean {
  const day = dayOf(since);
  if (move.on !== day) return move.on > day;
  return move.at !== null && Date.parse(move.at) > Date.parse(since);
}

export type Pocket = {
  method: PaymentMethod;
  /**
   * What should be in it now, or on a credit card, what is owed. Null when its
   * owner never said.
   */
  now: number | null;
  /** The bank a UPI app or debit card pays from. */
  bank: PaymentMethod | null;
  /** The day the next card bill is due, while something is owed. */
  due: string | null;
};

/** The places that hold money today. A UPI app or a card is a way to reach it. */
export const holdsMoney = (m: PaymentMethod): boolean =>
  m.kind === 'cash' || m.kind === 'bank' || m.kind === 'wallet';

/** A card paid later. One that pays from a bank is a debit card. */
export const isCredit = (m: PaymentMethod): boolean => m.kind === 'card' && m.bank_id === null;

/** The next time a day of the month comes round, today included. */
function nextDay(day: number, today: string): string {
  const [year, month] = today.split('-');
  // Counted from a month back, so a day later this month is not skipped.
  const before = retreatRenewal(`${year}-${month}-01`, 'monthly', 1).slice(0, 8);
  return currentRenewal(`${before}${String(day).padStart(2, '0')}`, 'monthly', today, day);
}

/**
 * When a card has to be paid.
 *
 * Once this month's bill is cleared, whatever was bought since belongs to the
 * next one. It is cleared when no more is owed than was spent after paying.
 */
function dueOn(card: PaymentMethod, owed: number, moves: readonly Moved[], today: string): string | null {
  if (card.due_day === null || owed <= 0) return null;
  const due = nextDay(card.due_day, today);
  const last = retreatRenewal(due, 'monthly', card.due_day);
  const paid = moves
    .filter((m) => m.transfer && m.amount > 0 && m.on > last && m.at !== null)
    .sort((a, b) => b.at!.localeCompare(a.at!))[0];
  if (!paid) return due;
  const since = moves.filter((m) => m.amount < 0 && isAfter(m, paid.at!)).reduce((n, m) => n - m.amount, 0);
  return owed <= since + 0.5 ? advanceRenewal(due, 'monthly', card.due_day) : due;
}

/**
 * What is in each place today, and what is owed on each card.
 *
 * UPI has no money of its own: a payment comes straight out of a bank account.
 * Until someone says which, it is taken from the first bank that has an amount.
 */
export function pockets(methods: readonly PaymentMethod[], written: Written): Pocket[] {
  const moves = everyMove(written);
  const first = methods.find((m) => m.kind === 'bank' && m.balance !== null) ?? null;
  const bankOf = (m: PaymentMethod): PaymentMethod | null =>
    m.bank_id !== null ? methods.find((b) => b.id === m.bank_id) ?? null
    : m.kind === 'upi' && m.balance === null ? first : null;

  // Where a payment made with each name really lands.
  const lands = new Map(methods.map((m) => [m.label, bankOf(m) ?? m]));

  return methods.map((method) => {
    const bank = bankOf(method);
    if (bank || method.balance === null || !method.balance_at) return { method, now: null, bank, due: null };
    const since = method.balance_at;
    const own = moves.filter((m) => lands.get(m.method)?.id === method.id);
    const moved = own.filter((m) => isAfter(m, since)).reduce((n, m) => n + m.amount, 0);
    // Spending empties a bank account but adds to a card bill.
    const now = Math.round((method.balance + (isCredit(method) ? -moved : moved)) * 100) / 100;
    return { method, now, bank, due: isCredit(method) ? dueOn(method, now, own, written.today) : null };
  });
}

/** What someone has in all, and what of it is already owed on cards. */
export function worth(all: readonly Pocket[]): { have: number; owe: number } {
  const add = (list: readonly Pocket[]): number => list.reduce((n, p) => n + (p.now ?? 0), 0);
  return {
    have: add(all.filter((p) => holdsMoney(p.method))),
    // Paying a card too much does not make the other bills smaller.
    owe: add(all.filter((p) => isCredit(p.method) && (p.now ?? 0) > 0)),
  };
}

/** The day its owner last said how much was in it. */
export const setOn = (m: PaymentMethod): string | null =>
  m.balance_at && parseISODate(dayOf(m.balance_at)) ? dayOf(m.balance_at) : null;
