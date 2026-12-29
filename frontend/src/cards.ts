/**
 * A credit card's bills: the last one, the one still filling up, and the ones
 * after it that instalments have already promised.
 *
 * Pure. Its owner says once what they owe and how much of it is on the last
 * bill. What is bought after that joins the bill of its own dates, and what is
 * paid comes off the oldest bill first, as banks do it.
 */

import { advanceRenewal, currentRenewal, retreatRenewal } from './cycles';
import { shiftISODate } from './dates';
import type { PaymentMethod } from './payment-methods';

export type BillStatus = 'later' | 'unbilled' | 'billed' | 'part' | 'paid' | 'overdue';

export type Bill = {
  /** The day it is, or was, made. The key of a bill. */
  closes: string | null;
  due: string | null;
  total: number;
  paid: number;
  left: number;
  /** The least the bank still accepts. Null when it was never said. */
  min: number | null;
  /** Known payments that will join it before it closes. */
  coming: number;
  status: BillStatus;
};

/** Something that raised (`+`) or lowered (`-`) what is owed. */
export type CardMove = { on: string; amount: number };

const round = (n: number): number => Math.round(n * 100) / 100;

/** The first time a day of the month comes round, on or after a date. */
export function nextOn(day: number, from: string): string {
  // Counted from a month back, so a day later this month is not skipped.
  const before = retreatRenewal(`${from.slice(0, 7)}-01`, 'monthly', 1).slice(0, 8);
  return currentRenewal(`${before}${String(day).padStart(2, '0')}`, 'monthly', from, day);
}

/** The last time it came round, that date included. */
const lastOn = (day: number, until: string): string =>
  retreatRenewal(nextOn(day, shiftISODate(until, 1)), 'monthly', day);

/**
 * The day bills are made. Banks leave 18 days or so to pay, which stands in
 * until its owner says. Null when neither day is known.
 */
export const billDay = ({ statement_day: made, due_day: due }: PaymentMethod): number | null =>
  made ?? (due === null ? null : ((due + 11) % 30) + 1);

export function cardBills({ card, since, owed, moves, later, today }: {
  card: PaymentMethod;
  /** The day its owner said what they owed. */
  since: string;
  /** What they said. */
  owed: number;
  /** Everything after that, up to today. */
  moves: readonly CardMove[];
  /** Repeating payments still to be charged to it. */
  later: readonly CardMove[];
  today: string;
}): Bill[] {
  const spent = moves.filter((m) => m.amount > 0);
  // Paying too much counts towards the next bill.
  let credit = moves.reduce((n, m) => n + Math.max(0, -m.amount), Math.max(0, -owed));
  const open = Math.max(0, owed);
  const day = billDay(card);

  if (day === null) {
    const total = round(open + spent.reduce((n, m) => n + m.amount, 0));
    const paid = round(Math.min(credit, total));
    const left = round(total - paid);
    return total === 0 ? [] : [{
      closes: null, due: null, total, paid, left, min: null, coming: 0, status: left === 0 ? 'paid' : 'billed',
    }];
  }

  const dueAfter = (closes: string): string | null =>
    card.due_day === null ? null : nextOn(card.due_day, shiftISODate(closes, 1));
  const totals = new Map<string, number>();
  const add = (closes: string, amount: number): void => {
    totals.set(closes, (totals.get(closes) ?? 0) + amount);
  };

  const first = lastOn(day, since);
  const firstDue = dueAfter(first);
  // With no word on how much was billed, a bill not yet due is taken to be all of it.
  const billed = Math.min(open, card.billed ?? (firstDue === null || firstDue >= since ? open : 0));
  const current = nextOn(day, shiftISODate(today, 1));
  add(first, billed);
  for (let closes = advanceRenewal(first, 'monthly', day); closes <= current; closes = advanceRenewal(closes, 'monthly', day)) {
    add(closes, 0);
  }
  add(advanceRenewal(first, 'monthly', day), open - billed);
  for (const m of spent) {
    // Anything that late to be written down still belongs after the first bill.
    const closes = nextOn(day, m.on);
    add(closes > first ? closes : advanceRenewal(first, 'monthly', day), m.amount);
  }

  const bills = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([closes, sum]): Bill => {
    const total = round(sum);
    const paid = round(Math.min(credit, total));
    credit -= paid;
    const left = round(total - paid);
    const due = dueAfter(closes);
    const min = closes === first && card.min_due !== null ? round(Math.min(left, Math.max(0, card.min_due - paid))) : null;
    const status: BillStatus =
      closes > today ? 'unbilled'
      : left === 0 ? 'paid'
      : due !== null && due < today ? 'overdue'
      : paid > 0 ? 'part'
      : 'billed';
    return { closes, due, total, paid, left, min, coming: 0, status };
  });

  for (const m of later) {
    const closes = nextOn(day, m.on);
    const bill = bills.find((b) => b.closes === closes);
    if (bill?.status === 'unbilled') bill.coming = round(bill.coming + m.amount);
    else if (bill) bill.total = bill.left = round(bill.total + m.amount);
    else bills.push({ closes, due: dueAfter(closes), total: m.amount, paid: 0, left: m.amount, min: null, coming: 0, status: 'later' });
  }

  // Bills settled long ago are history. The last one made stays, to show it is paid.
  const made = lastMade(bills, today);
  return bills.filter((b) => b.left > 0 || b.status === 'unbilled' || (b === made && b.total > 0));
}

/** The one the bank made most recently. */
export const lastMade = (bills: readonly Bill[], today: string): Bill | null =>
  [...bills].reverse().find((b) => b.closes !== null && b.closes <= today) ?? null;

/** What has to be paid next, or null when nothing is owed. */
export const nextBill = (bills: readonly Bill[]): Bill | null =>
  bills.find((b) => b.status !== 'later' && b.left > 0) ?? null;
