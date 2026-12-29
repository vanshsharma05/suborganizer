/**
 * Reads what Google Play sells into something a person can be shown.
 *
 * Each plan arrives as several offers: the plain price, and one more for every
 * trial or discount this account may still use. The longest free trial wins,
 * because it is what a person would pick for themselves.
 */

import { isPlanId, type PlanId } from './entitlements';

export type Offer = {
  id: PlanId;
  /** What it costs once any trial is over, as the store writes it, less any empty decimals. */
  price: string;
  /** Days before the first charge. Zero when there is no free trial. */
  trialDays: number;
  /** The store's handle for this offer, needed to buy it. */
  offerToken: string;
};

type Phase = { formattedPrice?: unknown; priceAmountMicros?: unknown; billingPeriod?: unknown };

const DAYS = { D: 1, W: 7, M: 30, Y: 365 } as const;

/** Days in an ISO 8601 length such as `P7D` or `P1M`. */
function daysIn(period: unknown): number {
  if (typeof period !== 'string') return 0;
  return [...period.matchAll(/(\d+)([DWMY])/g)]
    .reduce((n, [, count, unit]) => n + Number(count) * DAYS[unit as keyof typeof DAYS], 0);
}

/** One offer for each plan this product has, in no particular order. */
export function bestOffers(product: unknown): Offer[] {
  const raw = (product as { subscriptionOfferDetailsAndroid?: unknown } | null)?.subscriptionOfferDetailsAndroid;
  if (!Array.isArray(raw)) return [];

  const best = new Map<PlanId, Offer>();
  for (const details of raw as Record<string, unknown>[]) {
    const { basePlanId, offerToken } = details;
    if (typeof basePlanId !== 'string' || !isPlanId(basePlanId) || typeof offerToken !== 'string') continue;

    const phases = (details.pricingPhases as { pricingPhaseList?: Phase[] } | undefined)?.pricingPhaseList ?? [];
    // The last phase is the lasting price. Quoting an earlier one would
    // advertise a trial's zero as what the plan costs.
    const price = phases[phases.length - 1]?.formattedPrice;
    if (typeof price !== 'string') continue;

    const trialDays = phases
      .slice(0, -1)
      .filter((p) => String(p.priceAmountMicros) === '0')
      .reduce((n, p) => n + daysIn(p.billingPeriod), 0);

    const had = best.get(basePlanId);
    if (!had || trialDays > had.trialDays) {
      best.set(basePlanId, { id: basePlanId, price: price.replace(/[.,]00(?!\d)/, ''), trialDays, offerToken });
    }
  }
  return [...best.values()];
}
