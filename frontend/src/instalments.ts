/** Repeating payments with an end: a phone on EMI, a loan, a course fee. */

import type { Subscription } from './api';
import { advanceRenewal, currentRenewal } from './cycles';

/** The longest anyone counts by hand: a 30 year home loan. */
export const MOST_LEFT = 360;

/** The day of the last payment, when `left` remain and the next is on `next`. */
export function lastPayment(next: string, cycle: Subscription['billing_cycle'], anchor: number | null, left: number): string {
  let on = next;
  for (let i = 1; i < Math.min(left, MOST_LEFT); i += 1) on = advanceRenewal(on, cycle, anchor);
  return on;
}

/** How many payments remain, today's included. Null when it has no end. */
export function paymentsLeft(sub: Subscription, today: string): number | null {
  if (!sub.last_on) return null;
  let left = 0;
  let on = currentRenewal(sub.next_renewal, sub.billing_cycle, today, sub.anchor_day);
  while (on <= sub.last_on && left < MOST_LEFT) {
    left += 1;
    on = advanceRenewal(on, sub.billing_cycle, sub.anchor_day);
  }
  return left;
}

/** Every payment has been made. */
export const isPaidOff = (sub: Subscription, today: string): boolean => paymentsLeft(sub, today) === 0;

/** Still taking money. */
export const isRunning = (sub: Subscription, today: string): boolean =>
  sub.status === 'active' && !isPaidOff(sub, today);
