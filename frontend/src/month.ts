/**
 * Everything spent, month by month.
 *
 * Expenses are written down one at a time. Subscription charges are not: they
 * are worked out from the billing date and cycle. This file turns both into one
 * list of dated payments, which every total, chart and report reads from, so no
 * two screens can disagree about a month.
 *
 * Pure: dates come in as `YYYY-MM-DD` strings and money arrives converted.
 */

import type { Expense, PriceChange, Subscription } from './api';
import { categoryOf, type CategoryId } from './categories';
import { shiftISODate } from './dates';
import { methodLabel } from './payment-methods';
import { plainName } from './services';
import { amountOn, chargeDates } from './spend-history';

export type Entry = {
  /** Unique across both kinds, for list keys. */
  id: string;
  kind: 'expense' | 'subscription';
  /** The expense or subscription this came from. */
  sourceId: string;
  name: string;
  /** In the person's own currency. */
  amount: number;
  category: CategoryId;
  /** As shown to people; see payment-methods.ts. */
  method: string;
  forWork: boolean;
  /** `YYYY-MM-DD`. */
  on: string;
  domain?: string | null;
  brandColor?: string | null;
};

type Convert = (amount: number, currency: string | undefined) => number;

// ------------------------------------------------------------------- months --

/** `YYYY-MM` for a `YYYY-MM-DD` day. */
export const monthOf = (iso: string): string => iso.slice(0, 7);

/** The month `n` after this one; negative goes back. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export const firstDay = (month: string): string => `${month}-01`;

export function lastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The `count` months ending with `month`, oldest first. */
export function monthsEnding(month: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(month, i - count + 1));
}

// ----------------------------------------------------------------- payments --

/**
 * The charges a subscription has already made, newest first.
 *
 * Counted from the start of the month it was added, so adding Netflix on the
 * 20th includes this month's payment on the 5th. Nothing earlier is claimed,
 * because the app has no way of knowing. A free trial counts from the day it
 * ends, and a stopped subscription up to the day it stopped; one stopped before
 * that day was recorded returns nothing rather than a guess.
 */
export function chargesOf(
  sub: Subscription,
  changes: readonly PriceChange[],
  today: string,
): { on: string; amount: number }[] {
  const added = sub.created_at?.slice(0, 10);
  if (!added) return [];
  if (sub.status !== 'active' && !sub.ended_on) return [];

  const freeUntil = sub.is_trial && sub.trial_ends ? sub.trial_ends : null;
  if (freeUntil && freeUntil >= today) return [];

  const own = changes.filter((c) => c.subscription_id === sub.id);

  return chargeDates({
    nextRenewalISO: sub.next_renewal,
    cycle: sub.billing_cycle,
    anchorDay: sub.anchor_day,
    fromISO: shiftISODate(firstDay(monthOf(added)), -1),
    todayISO: today,
  })
    .filter((on) => (!freeUntil || on >= freeUntil) && (!sub.ended_on || on < sub.ended_on))
    .map((on) => ({ on, amount: amountOn(on, sub.amount, own) }));
}

/**
 * What cancelling has kept in someone's pocket so far: the payments that would
 * have gone out between the day each one stopped and today. Pausing does not
 * count, because pausing here does not stop a merchant charging.
 */
export function savedByCancelling(
  subs: readonly Subscription[],
  today: string,
  convert: Convert,
): { amount: number; count: number } {
  let amount = 0;
  let count = 0;
  for (const sub of subs) {
    if (sub.status !== 'cancelled' || !sub.ended_on) continue;
    count += 1;
    const missed = chargeDates({
      nextRenewalISO: sub.next_renewal,
      cycle: sub.billing_cycle,
      anchorDay: sub.anchor_day,
      fromISO: shiftISODate(sub.ended_on, -1),
      todayISO: today,
    });
    amount += convert(sub.amount, sub.currency) * missed.length;
  }
  return { amount, count };
}

/** How far apart a written-down payment and a worked-out charge may be. */
const SAME_PAYMENT_DAYS = 4;

function isSamePayment(e: Entry, charge: Entry): boolean {
  if (Math.abs(e.amount - charge.amount) > charge.amount * 0.02) return false;
  if (e.on < shiftISODate(charge.on, -SAME_PAYMENT_DAYS)) return false;
  if (e.on > shiftISODate(charge.on, SAME_PAYMENT_DAYS)) return false;
  const a = plainName(e.name);
  const b = plainName(charge.name);
  return a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a));
}

/**
 * Every payment up to today, newest first.
 *
 * Someone who tracks Netflix as a subscription and also writes down this
 * month's Netflix payment has paid once. The written one wins, because it
 * carries the date and method they chose.
 */
export function buildEntries(input: {
  expenses: readonly Expense[];
  subs: readonly Subscription[];
  changes: readonly PriceChange[];
  today: string;
  convert: Convert;
}): Entry[] {
  const { expenses, subs, changes, today, convert } = input;

  const written: Entry[] = expenses.map((e) => ({
    id: `e:${e.id}`,
    kind: 'expense',
    sourceId: e.id,
    name: e.merchant,
    amount: convert(e.amount, e.currency),
    category: categoryOf(e.category).id,
    method: methodLabel(e.payment_method),
    forWork: e.for_work,
    on: e.spent_on,
  }));

  const spare = new Set(written);
  const charges: Entry[] = [];

  for (const sub of subs) {
    for (const { on, amount } of chargesOf(sub, changes, today)) {
      const charge: Entry = {
        id: `s:${sub.id}:${on}`,
        kind: 'subscription',
        sourceId: sub.id,
        name: sub.name,
        amount: convert(amount, sub.currency),
        category: categoryOf(sub.category).id,
        method: methodLabel(sub.payment_method),
        forWork: sub.for_work === true,
        on,
        domain: sub.domain,
        brandColor: sub.brand_color,
      };
      const twin = [...spare].find((e) => isSamePayment(e, charge));
      // Each written payment can stand in for one charge only.
      if (twin) spare.delete(twin);
      else charges.push(charge);
    }
  }

  return [...written, ...charges].sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0));
}

// ------------------------------------------------------------------- totals --

export const sum = (entries: readonly { amount: number }[]): number =>
  entries.reduce((total, e) => total + e.amount, 0);

export type Slice<K extends string = string> = { key: K; amount: number; entries: Entry[] };

/** Groups payments by a key, biggest total first. */
export function groupBy<K extends string>(
  entries: readonly Entry[],
  keyOf: (e: Entry) => K,
): Slice<K>[] {
  const groups = new Map<K, Slice<K>>();
  for (const e of entries) {
    const key = keyOf(e);
    const group = groups.get(key) ?? { key, amount: 0, entries: [] };
    group.amount += e.amount;
    group.entries.push(e);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount);
}

/** Totals for each month, with zero for a month that had nothing. */
export function monthTotals(
  entries: readonly { on: string; amount: number }[],
  months: readonly string[],
): { month: string; amount: number }[] {
  const totals = new Map<string, number>(months.map((m) => [m, 0]));
  for (const e of entries) {
    const m = monthOf(e.on);
    const so = totals.get(m);
    if (so !== undefined) totals.set(m, so + e.amount);
  }
  return months.map((month) => ({ month, amount: totals.get(month) ?? 0 }));
}

export type Comparison = {
  /** This month minus last month. Negative means less was spent. */
  difference: number;
  previousMonth: string;
  /** True while the month is still going, when only matching days are compared. */
  soFar: boolean;
};

/**
 * This month against the one before, over the same number of days.
 *
 * Ten days of December against all of November always looks like good news.
 * Null when last month has nothing in it to compare with.
 */
export function compareMonth(
  entries: readonly Entry[],
  month: string,
  today: string,
): Comparison | null {
  const previousMonth = shiftMonth(month, -1);
  const soFar = month === monthOf(today) && today < lastDay(month);
  const upTo = soFar ? Number(today.slice(8)) : 31;

  const within = (m: string): Entry[] =>
    entries.filter((e) => monthOf(e.on) === m && Number(e.on.slice(8)) <= upTo);

  if (!entries.some((e) => monthOf(e.on) === previousMonth)) return null;
  return { difference: sum(within(month)) - sum(within(previousMonth)), previousMonth, soFar };
}

/** The category that moved most between the two months, if the move is real. */
export function biggestMove(
  entries: readonly Entry[],
  month: string,
  today: string,
): { category: CategoryId; difference: number } | null {
  const whole = compareMonth(entries, month, today);
  if (!whole) return null;

  let best: { category: CategoryId; difference: number } | null = null;
  for (const id of new Set(entries.map((e) => e.category))) {
    const own = entries.filter((e) => e.category === id);
    const difference =
      compareMonth(own, month, today)?.difference ??
      sum(own.filter((e) => monthOf(e.on) === month));
    if (!best || Math.abs(difference) > Math.abs(best.difference)) best = { category: id, difference };
  }
  return best && Math.abs(best.difference) >= 1 ? best : null;
}

/**
 * Things bought often enough to offer again with one tap, most frequent first.
 * The amount, category and method come from the latest time.
 */
export function frequentSpends(entries: readonly Entry[], limit: number): Entry[] {
  return groupBy(
    entries.filter((e) => e.kind === 'expense'),
    (e) => plainName(e.name),
  )
    .filter((g) => g.key !== '' && g.entries.length > 1)
    .sort((a, b) => b.entries.length - a.entries.length)
    .slice(0, limit)
    .map((g) => g.entries[0]);
}
