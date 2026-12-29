/**
 * How much is in each place someone keeps money, and what they owe on cards.
 *
 * The app cannot see a bank account. Its owner says once what is in it, and
 * everything written down after that moment is added or taken away. Anything
 * dated before it is already inside the number they typed.
 */

import type { Expense, Income, Loan, PriceChange, Subscription, Transfer } from './api';
import { cardBills, nextBill, type Bill } from './cards';
import { dayOf, shiftISODate } from './dates';
import { arrivals } from './income';
import { buildEntries, stillToPay, type Entry } from './month';
import { methodLabel, type PaymentMethod } from './payment-methods';
import { upcomingCharges } from './upcoming';

type Convert = (amount: number, currency: string | undefined) => number;

type Moved = {
  method: string;
  amount: number;
  on: string;
  at: string | null;
  transfer?: true;
  /** The day a bank counted it on a card. */
  posted?: string | null;
};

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
  /** Every payment, when it is already worked out. See `buildEntries`. */
  entries?: readonly Entry[];
};

/** Every amount that has moved, signed, and how it was paid. */
function everyMove({ expenses, loans, incomes, transfers, today, convert }: Written, entries: readonly Entry[]): Moved[] {
  const sign = { lent: -1, borrowed: 1 } as const;
  return [
    ...expenses.map((e) => ({
      method: methodLabel(e.payment_method), amount: -convert(e.amount, e.currency), on: e.spent_on, at: e.created_at,
      posted: e.posted_on,
    })),
    // One that is written down as a payment too is left out of these.
    ...entries.filter((e) => e.kind === 'subscription').map((e) => ({
      method: e.method, amount: -e.amount, on: e.on, at: null,
    })),
    ...loans.flatMap((l) => [
      { method: methodLabel(l.payment_method), amount: sign[l.direction] * convert(l.amount, l.currency), on: l.given_on, at: l.created_at },
      ...l.repayments.map((r) => ({
        method: methodLabel(r.payment_method), amount: -sign[l.direction] * convert(r.amount, l.currency), on: r.paid_on, at: r.created_at,
      })),
    ]),
    // What may not come has not come until its owner says so.
    ...arrivals(incomes.filter((i) => i.sure), '2000-01-01', today, convert).map((a) => ({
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

const round = (n: number): number => Math.round(n * 100) / 100;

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
  /** The bank a UPI app or debit card pays from, or where held money sits. */
  bank: PaymentMethod | null;
  /** A credit card's bills, oldest first. Empty for everything else. */
  bills: Bill[];
  /** The day the next card bill is due, while something is owed. */
  due: string | null;
  /** What was put into an investment, for its gain. */
  put: number | null;
};

/** The places that hold everyday money. A UPI app or a card is a way to reach it. */
export const holdsMoney = (m: PaymentMethod): boolean =>
  m.kind === 'cash' || m.kind === 'bank' || m.kind === 'wallet';

/** Set apart: saved, invested, or not the owner's at all. */
export const keptApart = (m: PaymentMethod): boolean =>
  m.kind === 'savings' || m.kind === 'invested' || m.kind === 'held';

/** Leaves out what comes into, or goes out of, money kept for someone else. */
export function ownOnly<T extends { payment_method?: string | null }>(list: readonly T[], methods: readonly PaymentMethod[]): T[] {
  const notMine = new Set(methods.filter((m) => m.kind === 'held').map((m) => m.label));
  return list.filter((x) => !notMine.has(methodLabel(x.payment_method)));
}

/** A card paid later. One that pays from a bank is a debit card. */
export const isCredit = (m: PaymentMethod): boolean => m.kind === 'card' && m.bank_id === null;

/** How far ahead later card bills are worked out: the next three. */
const LATER_DAYS = 95;

/**
 * What is in each place today, and what is owed on each card.
 *
 * UPI has no money of its own: a payment comes straight out of a bank account.
 * Until someone says which, it is taken from the first bank that has an amount.
 * Held money sits inside a bank account, so using it changes both.
 */
export function pockets(methods: readonly PaymentMethod[], written: Written): Pocket[] {
  const { subs, today, convert } = written;
  const entries = written.entries ?? buildEntries(written);
  const moves = everyMove(written, entries);
  const first = methods.find((m) => m.kind === 'bank' && m.balance !== null) ?? null;
  const bankOf = (m: PaymentMethod): PaymentMethod | null =>
    m.bank_id !== null ? methods.find((b) => b.id === m.bank_id) ?? null
    : m.kind === 'upi' && m.balance === null ? first : null;

  // Where a payment made with each name really lands.
  const lands = new Map(methods.map((m) => {
    const bank = bankOf(m);
    const ids = m.kind === 'held' ? [m.id, bank?.id] : [bank?.id ?? m.id];
    return [m.label, ids] as const;
  }));
  const later = methods.some(isCredit)
    ? stillToPay(upcomingCharges(subs, shiftISODate(today, 1), shiftISODate(today, LATER_DAYS)), entries) : [];

  return methods.map((method) => {
    const bank = bankOf(method);
    const pocket: Pocket = { method, now: null, bank, bills: [], due: null, put: null };
    if ((bank && method.kind !== 'held') || method.balance === null || !method.balance_at) return pocket;

    const since = method.balance_at;
    const own = moves.filter((m) => lands.get(m.method)?.includes(method.id) && isAfter(m, since));
    const moved = own.reduce((n, m) => n + m.amount, 0);
    if (!isCredit(method)) {
      const shifted = own.reduce((n, m) => n + (m.transfer ? m.amount : 0), 0);
      return {
        ...pocket,
        now: round(method.balance + moved),
        // Adding to an investment is not a gain.
        put: method.kind === 'invested' && method.cost !== null ? round(Math.max(0, method.cost + shifted)) : null,
      };
    }

    const bills = cardBills({
      card: method, since: dayOf(since), owed: method.balance, today,
      // Spending empties a bank account but adds to a card bill.
      moves: own.map((m) => ({ on: m.posted ?? m.on, amount: -m.amount })),
      later: later
        .filter((c) => methodLabel(c.sub.payment_method) === method.label)
        .map((c) => ({ on: c.on, amount: convert(c.sub.amount, c.sub.currency) })),
    });
    return { ...pocket, now: round(method.balance - moved), bills, due: nextBill(bills)?.due ?? null };
  });
}

type Worth = {
  /** The owner's own money, ready to use. */
  have: number;
  /** Owed on cards. */
  owe: number;
  saved: number;
  invested: number;
  /** Other people's, all of it, and the part counted among the owner's own. */
  held: number;
  mixedIn: number;
};

/** What someone has in all, and what of it is already spoken for. */
export function worth(all: readonly Pocket[]): Worth {
  const add = (wanted: (p: Pocket) => boolean): number =>
    round(all.filter(wanted).reduce((n, p) => n + (p.now ?? 0), 0));
  const mixedIn = add((p) => p.method.kind === 'held' && p.bank !== null && p.bank.balance !== null);
  return {
    have: round(add((p) => holdsMoney(p.method)) - mixedIn),
    // Paying a card too much does not make the other bills smaller.
    owe: add((p) => isCredit(p.method) && (p.now ?? 0) > 0),
    saved: add((p) => p.method.kind === 'savings'),
    invested: add((p) => p.method.kind === 'invested'),
    held: add((p) => p.method.kind === 'held'),
    mixedIn,
  };
}

/** The day its owner last said how much was in it. */
export const setOn = (m: PaymentMethod): string | null => m.balance_at && dayOf(m.balance_at);
