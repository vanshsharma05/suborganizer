/**
 * The dates a subscription has already been charged, and what it cost then.
 *
 * Nothing records the payments themselves, so they are worked out from the
 * renewal date, the cycle and the billing day, stepping backwards.
 */

import { currentRenewal, retreatRenewal } from './cycles';
import { dayOf } from './dates';

/** One logged change, as `listPriceChanges` returns it. Older ones have no `old_status`, and only know the price. */
type Changed = {
  changed_at: string;
  old_amount: number;
  old_currency?: string | null;
  currency?: string;
  old_method?: string | null;
  old_status?: string | null;
  old_cycle?: string | null;
  old_renewal?: string | null;
};

/** What was true of a subscription on some day. */
export type Terms = {
  amount: number;
  currency?: string;
  method?: string | null;
  running: boolean;
  cycle: string;
  renewal: string;
};

/**
 * A safety rail, not a real limit. Weekly for twenty years is a thousand
 * charges; anything past this is a corrupt date, and the loop must end.
 */
const MAX_CHARGES = 2000;

/**
 * The charge dates that have already happened, newest first.
 *
 * A renewal falling exactly on `todayISO` counts as charged — the merchant
 * takes the money on the day, and treating today as still pending would make
 * the total flicker down for one day in every cycle.
 *
 * `fromISO` is exclusive: the day before the first one that counts.
 */
export function chargeDates(opts: {
  nextRenewalISO: string;
  cycle: string;
  anchorDay?: number | null;
  fromISO: string;
  todayISO: string;
}): string[] {
  const { nextRenewalISO, cycle, anchorDay, fromISO, todayISO } = opts;
  if (!nextRenewalISO || !fromISO || fromISO > todayISO) return [];

  // Start from the first renewal that has not happened yet. The stored date is
  // not reliably that: it goes stale for anyone who does not open the app, and
  // a stale date would hide every charge that has happened since.
  let at = currentRenewal(nextRenewalISO, cycle, todayISO, anchorDay);

  const out: string[] = [];
  for (let guard = 0; guard < MAX_CHARGES; guard += 1) {
    if (at <= todayISO) break;
    const back = retreatRenewal(at, cycle, anchorDay);
    // A date it cannot parse returns itself, which would spin forever.
    if (back >= at) return out;
    at = back;
  }

  for (let guard = 0; guard < MAX_CHARGES; guard += 1) {
    if (at <= fromISO) break;
    out.push(at);
    const back = retreatRenewal(at, cycle, anchorDay);
    if (back >= at) break;
    at = back;
  }

  return out;
}

/**
 * What was true on a day.
 *
 * Each change records what it replaced, so going back through the ones made
 * after that day, newest first, ends at how things stood on it. Using today's
 * price and card for last year's payments would rewrite everything that has
 * ever gone up or moved.
 */
export function termsOn(day: string, now: Terms, changes: readonly Changed[]): Terms {
  return changes
    .filter((c) => dayOf(c.changed_at) > day)
    .sort((a, b) => Date.parse(b.changed_at) - Date.parse(a.changed_at))
    .reduce((later, c) => ({
      amount: c.old_amount,
      currency: c.old_currency ?? c.currency,
      method: c.old_status ? c.old_method : later.method,
      running: c.old_status ? c.old_status === 'active' : later.running,
      cycle: c.old_cycle ?? later.cycle,
      renewal: c.old_renewal ?? later.renewal,
    }), now);
}
