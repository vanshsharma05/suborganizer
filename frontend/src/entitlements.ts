/**
 * What a user has paid for, and what that unlocks.
 *
 * One subscription, two base plans:
 *
 *   monthly — the audit, month to month
 *   yearly  — the same thing, cheaper per month
 *
 * Both grant exactly the same access: every finding in the savings audit, in
 * full. Nothing else is paid. Connecting Gmail, scanning it and importing what
 * it finds are all free — charging for the step that fills the app with data is
 * charging someone to set the app up, and the scan is also the half that has to
 * work before anyone would believe the other.
 *
 * So the audit is the only thing sold, and it is sold against a number the user
 * can already see: revealAudit gives one finding away and states the total value
 * of the rest. There is no cheaper tier and no separate scan unlock.
 *
 * This file used to argue the opposite — that charging a monthly fee for an app
 * about monthly fees is a joke reviewers make first. That objection is real and
 * the copy in paywall.tsx answers it head on rather than hoping nobody notices:
 * the pitch is that the subscription pays for itself out of the ones it cancels,
 * and the audit total on the sheet is the evidence. If that stops being true for
 * a given user, they should cancel, and the app should not make that hard.
 *
 * ------------------------------------------------------------------- expiry --
 *
 * The one structural difference from the one-time model this replaces: access
 * now ends. Every other part of the old billing path was union-only — the cache
 * merged, the server granted, and nothing anywhere could take access away. That
 * was correct for a lifetime unlock and is a bug for a subscription: one ₹59
 * month, cancelled, would have granted the audit forever.
 *
 * So an entitlement is a deadline, not a boolean, and every read of it is a
 * comparison against the clock. See `isActive`.
 *
 * Prices appear nowhere in this file, deliberately. The store is the authority
 * on what something costs — it knows the user's country, their currency, and
 * whatever offer is running. Hardcoding "₹59" here means shipping a lie the
 * first time any of those change. See billing.ts.
 *
 * Pure module: no React, no storage, no network, so the rules that decide what
 * a user can see are testable on their own.
 */

import type { Saving, SavingKind } from './savings';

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
      (best, s) => (best === undefined || s.annualSaving < best.annualSaving ? s : best),
      undefined,
    );

  const certain = savings.filter((s) => s.confidence === 'certain');
  const free = cheapestOf(certain.length > 0 ? certain : savings);

  return savings.map((saving) => ({ saving, locked: saving.id !== free?.id }));
}

/** Money the user can see the shape of but not yet act on. */
export function lockedValue(reveals: readonly Reveal[]): number {
  return reveals.reduce((sum, r) => sum + (r.locked ? r.saving.annualSaving : 0), 0);
}

export function lockedCount(reveals: readonly Reveal[]): number {
  return reveals.filter((r) => r.locked).length;
}

/**
 * What a locked card says instead of the real headline.
 *
 * The amount stays visible and the identity does not. Knowing "₹1,389 a year is
 * sitting in a subscription your phone plan already pays for" and not knowing
 * which one is a specific, checkable itch. "Unlock 4 more insights" is not — it
 * could mean anything, including nothing, and users have learned it usually
 * means nothing.
 */
export const LOCKED_LABEL: Record<SavingKind, string> = {
  'annual-switch': 'One of these has a cheaper annual plan',
  bundled: 'Something you already pay for twice',
  overlap: 'Two services doing the same job',
  'trial-converting': 'A free trial about to start charging',
  'price-rise': 'One of these quietly put its price up',
  dormant: 'You have stopped using one of these',
  unused: 'One you told us you no longer use',
};
