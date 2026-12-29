/** Which charges are coming, and which ones want an answer first. */

import type { Subscription } from './api';
import { advanceRenewal, currentRenewal } from './cycles';
import { daysUntilISO, parseISODate } from './dates';
import { isInTrial } from './trials';

export type Charge = {
  sub: Subscription;
  /** `YYYY-MM-DD`. */
  on: string;
  /** Whole days from today; 0 is today. */
  days: number;
};

/** A daily charge would hit this in a year; nothing real does. */
const MAX_STEPS = 400;

/**
 * Every charge from today to `until`, soonest first.
 *
 * The stored renewal date goes stale for anyone who skips a month, so it is
 * rolled forward first. A weekly payment appears once for each week.
 */
export function upcomingCharges(
  subs: readonly Subscription[],
  today: string,
  until: string,
): Charge[] {
  const now = parseISODate(today) ?? new Date();
  const out: Charge[] = [];

  for (const sub of subs) {
    if (sub.status !== 'active') continue;
    let on = currentRenewal(sub.next_renewal, sub.billing_cycle, today, sub.anchor_day);
    const end = sub.last_on && sub.last_on < until ? sub.last_on : until;
    for (let step = 0; step < MAX_STEPS && on <= end; step += 1) {
      const days = daysUntilISO(on, now);
      if (days === null) break;
      out.push({ sub, on, days });
      on = advanceRenewal(on, sub.billing_cycle, sub.anchor_day);
    }
  }

  return out.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}

/**
 * Charges inside the reminder window the person chose, not yet answered.
 *
 * Answering "Keep it" moves the stored date past this renewal, and "Later" sets
 * a snooze date, so either one takes the charge off this list. An instalment is
 * never asked about, because it cannot be cancelled.
 */
export function needsAnswer(subs: readonly Subscription[], today: string): Charge[] {
  const now = parseISODate(today) ?? new Date();
  return subs
    .filter((s) => s.status === 'active' && !s.last_on && (daysUntilISO(s.snoozed_until, now) ?? 0) <= 0)
    .flatMap((sub) => {
      const on = currentRenewal(sub.next_renewal, sub.billing_cycle, today, sub.anchor_day);
      const days = daysUntilISO(on, now);
      const notice = Math.max(sub.reminder_days_before ?? 3, isInTrial(sub, now) ? 7 : 0);
      return days !== null && days <= notice ? [{ sub, on, days }] : [];
    })
    .sort((a, b) => a.days - b.days);
}

/** "Today", "Tomorrow", "In 5 days" or "9 days late". */
export function whenLabel(days: number): string {
  if (days < 0) return days === -1 ? '1 day late' : `${-days} days late`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}
