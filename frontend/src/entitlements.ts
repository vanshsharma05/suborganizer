/**
 * What Pro is, who has it, and what it unlocks.
 *
 * One subscription with two base plans, monthly and yearly, that unlock the
 * same things. Access is a date rather than a yes or no, because a subscription
 * ends. Prices never appear here: the store knows them and they change.
 */

import type { Saving, SavingKind } from './savings';

/** Months of history a report can go back. */
export const FREE_MONTHS = 6;
export const PRO_MONTHS = 12;

/**
 * The Play subscription product ID.
 *
 * Must match the subscription created in Play Console exactly, and Play does not
 * allow it to be changed once created.
 */
export const SUBSCRIPTION_ID = 'suborganizer_pro';

/**
 * Base plan IDs, as created under that subscription.
 *
 * Play models one subscription with several base plans rather than several
 * products, so both of these arrive back from a purchase carrying the *same*
 * productId — `SUBSCRIPTION_ID`. Which plan was bought is carried by the offer,
 * not the product, which is why nothing downstream tries to tell them apart:
 * they grant identical access and differ only in what the store charges.
 */
export const PLANS = ['monthly', 'yearly'] as const;

export type PlanId = (typeof PLANS)[number];

export function isPlanId(v: string): v is PlanId {
  return (PLANS as readonly string[]).includes(v);
}

/**
 * Tolerance on an expiry we are comparing against the *device's* clock.
 *
 * Play's own expiry already extends through the grace period it gives a failed
 * payment, so this is not about billing — it is about the phone being wrong. A
 * device an hour fast would otherwise lock a paying user out of what they just
 * bought, offline, with no way to prove otherwise until the network returns.
 *
 * Erring towards granting is the cheap direction: the cost of being wrong is a
 * couple of days of access somebody already paid for once, and the next
 * successful verification corrects it.
 */
export const GRACE_MS = 48 * 60 * 60 * 1000;

/**
 * What the app knows about the user's subscription.
 *
 * `expiresAt` of `null` means access that does not end — a comped account, or a
 * grant made by hand after a refund went wrong. Nothing in the purchase flow
 * produces one; only the server can.
 */
export type Entitlement = {
  expiresAt: number | null;
};

/** Whether an entitlement is still good, against the clock. */
export function isActive(e: Entitlement | null | undefined, now: number = Date.now()): boolean {
  if (!e) return false;
  if (e.expiresAt === null) return true;
  return e.expiresAt + GRACE_MS > now;
}

// ------------------------------------------------------------ audit reveal --

/**
 * A finding, plus whether this user may read it.
 *
 * Locked findings are still returned rather than filtered out: the whole
 * mechanism depends on the user seeing that specific, quantified money exists
 * and that they cannot currently reach it. A paywall that hides the fact there
 * is anything behind it is just a smaller app.
 */
export type Reveal = { saving: Saving; locked: boolean };

/**
 * Decides which findings a free user can read in full.
 *
 * Exactly one is given away, and it is the *cheapest* one. Both halves of that
 * matter. Giving one away is what proves the audit is real — anyone can print a
 * total, and a wall of blurred cards reads as a total with decoration on it.
 * Making it the cheapest means the free finding can never be the reason not to
 * pay: what remains locked is always worth more than what was shown.
 *
 * A `certain` finding is preferred as the freebie, because the proof only works
 * if the user checks it and finds it true. Handing over the shakiest inference
 * we have as the sample is how you teach someone the rest is guesswork.
 */
export function revealAudit(savings: readonly Saving[], pro: boolean): Reveal[] {
  if (pro) return savings.map((saving) => ({ saving, locked: false }));
  if (savings.length === 0) return [];

  const cheapestOf = (list: readonly Saving[]): Saving | undefined =>
    list.reduce<Saving | undefined>(
      (best, s) => (best === undefined || s.annual < best.annual ? s : best),
      undefined,
    );

  const certain = savings.filter((s) => s.certain);
  const free = cheapestOf(certain.length > 0 ? certain : savings);

  return savings.map((saving) => ({ saving, locked: saving.id !== free?.id }));
}

/** Money the user can see the shape of but not yet act on. */
export function lockedValue(reveals: readonly Reveal[]): number {
  return reveals.reduce((sum, r) => sum + (r.locked ? r.saving.annual : 0), 0);
}

/** What a locked finding says: enough to know what it is, not which one. */
export const LOCKED_LABEL: Record<SavingKind, string> = {
  trial: 'A free trial is about to cost you',
  unused: 'You pay for something you stopped using',
  'price-rise': 'Something raised its price',
  paused: 'Something paused may still be charging',
  overlap: 'You pay twice for a similar thing',
};
