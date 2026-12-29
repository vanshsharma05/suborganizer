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
import { dayOf, shiftISODate } from './dates';
import { methodLabel } from './payment-methods';
import { plainName } from './services';
import { chargeDates, termsOn, type Terms } from './spend-history';
import { upcomingCharges, type Charge } from './upcoming';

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
  /** False when its owner left it out, or it was paid with someone else's money. */
  counted: boolean;
  /** `YYYY-MM-DD`. */
  on: string;
  /** The repeating payment a written one stands in for. See `chargeId`. */
  pays?: string;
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
 *
 * Each is what it was on its own day. A change made on the day it was added put
 * a typing mistake right, so that one counts for the past as well.
 */
export function chargesOf(
  sub: Subscription,
  changes: readonly PriceChange[],
  today: string,
): ({ on: string } & Pick<Terms, 'amount' | 'currency' | 'method'>)[] {
  if (!sub.created_at) return [];
  if (sub.status !== 'active' && !sub.ended_on) return [];

  const freeUntil = sub.is_trial && sub.trial_ends ? sub.trial_ends : null;
  if (freeUntil && freeUntil > today) return [];

  const added = dayOf(sub.created_at);
  const own = changes.filter((c) => c.subscription_id === sub.id && dayOf(c.changed_at) > added);
  const now: Terms = {
    amount: sub.amount, currency: sub.currency, method: sub.payment_method, running: true,
    cycle: sub.billing_cycle, renewal: sub.next_renewal,
  };
  const plan = (t: Terms): string => `${t.cycle} ${t.renewal}`;
  /** Every way it has been paid: how often, and counted from which day. */
  const plans = new Map([now, ...own.flatMap((c) => (c.old_cycle && c.old_renewal ? { ...now, cycle: c.old_cycle, renewal: c.old_renewal } : []))]
    .reverse().map((t) => [plan(t), t]));

  return [...plans].flatMap(([key, { cycle, renewal }]) => chargeDates({
    nextRenewalISO: renewal,
    cycle,
    anchorDay: key === plan(now) ? sub.anchor_day : null,
    fromISO: shiftISODate(firstDay(monthOf(added)), -1),
    todayISO: today,
  })
    .filter((on) => (!freeUntil || on >= freeUntil) && (!sub.ended_on || on < sub.ended_on) && (!sub.last_on || on <= sub.last_on))
    .flatMap((on) => {
      const then = termsOn(on, now, own);
      return then.running && plan(then) === key ? { on, amount: then.amount, currency: then.currency, method: then.method } : [];
    }))
    .sort((a, b) => b.on.localeCompare(a.on));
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
    if (sub.status !== 'cancelled' || !sub.ended_on || sub.last_on) continue;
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

/** Names one payment of a repeating thing. */
const chargeId = (sub: Subscription, on: string): string => `s:${sub.id}:${on}`;

/** Leaves out what was already paid by hand, a few days early. */
export function stillToPay(charges: readonly Charge[], entries: readonly Entry[]): Charge[] {
  const paid = new Set(entries.map((e) => e.pays));
  return charges.filter((c) => !paid.has(chargeId(c.sub, c.on)));
}

/** How far apart a written-down payment and a worked-out charge may be. */
const SAME_PAYMENT_DAYS = 4;

/** How unlike two payments are, in days and in money. The same one is 0. */
const apart = (e: Entry, charge: Entry): number =>
  Math.abs(Date.parse(e.on) - Date.parse(charge.on)) / 86_400_000 + Math.abs(e.amount - charge.amount);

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
 * carries the date and method they chose. One paid a few days early stands in
 * for the payment that is about to come.
 */
export function buildEntries(input: {
  expenses: readonly Expense[];
  subs: readonly Subscription[];
  changes: readonly PriceChange[];
  /** Names of the places that hold other people's money. */
  notMine?: ReadonlySet<string>;
  today: string;
  convert: Convert;
}): Entry[] {
  const { expenses, subs, changes, notMine, today, convert } = input;
  const own = (method: string): boolean => !notMine?.has(method);

  const written: Entry[] = expenses.map((e) => ({
    id: `e:${e.id}`,
    kind: 'expense',
    sourceId: e.id,
    name: e.merchant,
    amount: convert(e.amount, e.currency),
    category: categoryOf(e.category).id,
    method: methodLabel(e.payment_method),
    forWork: e.for_work,
    counted: !e.excluded && own(methodLabel(e.payment_method)),
    on: e.spent_on,
  }));

  const spare = new Set(written);
  const charges: Entry[] = [];

  /** Finds the written payment that is the same one. Each can stand in for one charge only. */
  const isWritten = (charge: Entry): boolean => {
    const [twin] = [...spare].filter((e) => isSamePayment(e, charge)).sort((a, b) => apart(a, charge) - apart(b, charge));
    if (!twin) return false;
    twin.pays = charge.id;
    return spare.delete(twin);
  };
  const entryOf = (sub: Subscription, { on, amount, currency, method }: ReturnType<typeof chargesOf>[number]): Entry => ({
    id: chargeId(sub, on),
    kind: 'subscription',
    sourceId: sub.id,
    name: sub.name,
    amount: convert(amount, currency),
    category: categoryOf(sub.category).id,
    method: methodLabel(method),
    forWork: sub.for_work === true,
    counted: own(methodLabel(method)),
    on,
    domain: sub.domain,
    brandColor: sub.brand_color,
  });

  for (const sub of subs) {
    for (const made of chargesOf(sub, changes, today)) {
      const charge = entryOf(sub, made);
      if (!isWritten(charge)) charges.push(charge);
    }
  }
  for (const { sub, on } of upcomingCharges(subs, shiftISODate(today, 1), shiftISODate(today, SAME_PAYMENT_DAYS))) {
    isWritten(entryOf(sub, { on, amount: sub.amount, currency: sub.currency, method: sub.payment_method }));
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

type Comparison = {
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
