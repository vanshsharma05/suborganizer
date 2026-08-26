/**
 * The seam between the app and Google Play Billing.
 *
 * Everything above this file asks three questions — "what can they buy?", "are
 * they subscribed?" and "buy this for me" — and never learns where the answers
 * come from. That matters more than it looks: Play Billing needs a native
 * module, which needs a new binary, which is a twenty-minute build and a Play
 * Console round trip. Keeping the store behind an interface means the paywall,
 * the gating and the screens are all finished and testable before any of that
 * exists, and switching it on later changes exactly one function.
 *
 * Prices are never written down here. `Plan.price` is whatever string the store
 * handed us — already in the user's currency, already formatted for their
 * locale, already reflecting any offer. Play's own policy expects the displayed
 * price to be the store's; more practically, a hardcoded "₹59" becomes a lie the
 * moment you edit the base plan, and you will not remember this file when you do.
 *
 * ---------------------------------------------- what the store is authority on
 *
 * For a subscription the split is sharper than it was for one-time unlocks, and
 * getting it backwards is how people end up with free Pro:
 *
 *   The store says whether a subscription is *currently live*. Play only hands
 *   back purchases that are active right now — a lapsed subscription simply
 *   stops appearing. So `active()` returning null is a real signal, not an
 *   absence of one, and it is the only client-side signal we trust.
 *
 *   The store does not say when it *ends*. Play's client library has no reliable
 *   expiry field, and asking the phone to compute one is asking the phone to
 *   decide what it owns. The deadline comes from verify-purchase, server side,
 *   and is cached only so the app survives a tunnel. See purchases.tsx.
 *
 * ------------------------------------------------------------------ wiring up
 *
 * The Play implementation is written and lives in billing-play.ts. What remains
 * is entirely outside this repo:
 *
 *   1. Play Console → Monetise with Play → Products → Subscriptions. Create one
 *      subscription with ID `suborganizer_pro` (SUBSCRIPTION_ID in
 *      entitlements.ts), then two base plans under it, `monthly` and `yearly`,
 *      both auto-renewing. The IDs must match PLANS exactly and Play will not
 *      let you rename them afterwards.
 *   2. Activate both base plans. A base plan that exists but is not active is
 *      invisible to `fetchProducts`, which looks identical to a wrong ID.
 *   3. Rebuild the dev client. expo-iap is a native module, so Metro alone will
 *      not pick it up and the store will report itself unavailable until then.
 *   4. Add testers under Play Console → Setup → Licence testing, so the full
 *      flow runs without charging a real card. Licence testers also get
 *      compressed renewal periods, which is the only practical way to watch a
 *      renewal and an expiry actually happen.
 *
 * Release builds with no Play module fall back to `nullStore`, which reports the
 * store as unavailable and grants nothing. That is the only safe default: a stub
 * that quietly hands out Pro ships the day someone forgets a step.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPlanId, PLANS, type PlanId } from './entitlements';

export type Plan = {
  id: PlanId;
  /** The store's own formatted price, e.g. "₹59.00". Never assembled here. */
  price: string;
  /**
   * Play's opaque handle for this base plan's offer.
   *
   * Required by `requestPurchase`: with one subscription and two base plans the
   * product ID no longer identifies what the user is buying, and this is the
   * only thing that does. Empty on any store that does not use offers.
   */
  offerToken: string;
};

/**
 * A live subscription purchase, as the store reports it.
 *
 * No expiry here on purpose — see the note above. `token` is what
 * verify-purchase needs, and is the only part of this the server believes.
 */
export type Purchase = {
  /** Which base plan, when the store says. Null when it does not — access is identical either way. */
  planId: PlanId | null;
  token: string;
};

export type PurchaseResult =
  | { status: 'purchased'; purchase: Purchase }
  /** The user backed out. Not an error, and must not be shown as one. */
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string }
  | { status: 'failed'; reason: string };

export interface Store {
  /** False when billing cannot run at all — no module, no Play Services. */
  readonly available: boolean;
  /** Purchasable base plans, priced by the store. Empty when unavailable. */
  plans(): Promise<Plan[]>;
  /**
   * The account's currently live subscription, or null.
   *
   * Null genuinely means "not subscribed right now": Play drops lapsed
   * subscriptions from this list rather than returning them marked expired.
   */
  active(): Promise<Purchase | null>;
  buy(id: PlanId): Promise<PurchaseResult>;
}

// ------------------------------------------------------------- release stub --

const UNAVAILABLE =
  'Subscriptions are not available on this build yet. Nothing has been charged.';

const nullStore: Store = {
  available: false,
  plans: async () => [],
  active: async () => null,
  buy: async () => ({ status: 'unavailable', reason: UNAVAILABLE }),
};

// ----------------------------------------------------------------- dev stub --

const DEV_KEY = 'billing.devSub.v1';
const DEV_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

type DevSub = { planId: PlanId; token: string; expiresAt: number };

async function readDevSub(): Promise<DevSub | null> {
  try {
    const raw = await AsyncStorage.getItem(DEV_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DevSub>;
    if (typeof parsed.token !== 'string' || typeof parsed.expiresAt !== 'number') return null;
    if (typeof parsed.planId !== 'string' || !isPlanId(parsed.planId)) return null;
    return { planId: parsed.planId, token: parsed.token, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

/**
 * Stands in for Play while developing, and only while developing.
 *
 * Guarded by `__DEV__` at the single call site below, so a release build can
 * never reach it — the failure mode there, every purchase succeeding for free,
 * is silent, permanent and expensive. Set EXPO_PUBLIC_REAL_BILLING=1 to test
 * against real Play products from a dev build instead.
 *
 * Prices here are placeholders for layout only, matching what the base plans are
 * configured at. Nothing above this file formats its own prices, which is why
 * changing them is a one-line edit here rather than a search across screens.
 *
 * The simulated subscription expires, because a dev stub that grants forever
 * cannot exercise the one code path this whole change exists to add.
 */
const devStore: Store = {
  available: true,

  plans: async () => [
    { id: 'monthly', price: '₹59.00', offerToken: 'dev-offer-monthly' },
    { id: 'yearly', price: '₹199.00', offerToken: 'dev-offer-yearly' },
  ],

  active: async () => {
    const sub = await readDevSub();
    // Same contract as Play: an expired subscription is simply not returned.
    if (!sub || sub.expiresAt <= Date.now()) return null;
    return { planId: sub.planId, token: sub.token };
  },

  buy: async (id) => {
    try {
      const sub: DevSub = {
        planId: id,
        token: `dev-token-${id}-${Date.now()}`,
        expiresAt: Date.now() + (id === 'yearly' ? 12 : 1) * DEV_MONTH_MS,
      };
      await AsyncStorage.setItem(DEV_KEY, JSON.stringify(sub));
      return { status: 'purchased', purchase: { planId: id, token: sub.token } };
    } catch (e) {
      return { status: 'failed', reason: e instanceof Error ? e.message : 'Could not record purchase' };
    }
  },
};

/** Clears the simulated subscription so the paywall can be seen again. Dev only. */
export async function resetDevPurchases(): Promise<void> {
  if (!__DEV__) return;
  await AsyncStorage.removeItem(DEV_KEY).catch(() => {});
}

// ------------------------------------------------------------------ resolve --

let cached: Store | null = null;

/**
 * The store this build talks to.
 *
 * Play is loaded lazily and in a try/catch, because it is a native module: in
 * Expo Go, in a stale dev client built before expo-iap was added, or on a
 * platform without it, the import itself throws. Falling back rather than
 * crashing means an out-of-date dev client shows "purchases not available"
 * instead of a red screen on launch.
 *
 * Dev keeps its simulator regardless, so the paywall stays explorable without a
 * Play account attached.
 */
export function store(): Store {
  if (cached) return cached;

  if (__DEV__ && process.env.EXPO_PUBLIC_REAL_BILLING !== '1') {
    cached = devStore;
    return cached;
  }

  try {
    // Required inline, not imported: a top-level import is evaluated when this
    // module loads, which is on every platform including the ones where the
    // native module is absent. This is the one place the lazy form is correct.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { playStore } = require('./billing-play') as typeof import('./billing-play');
    cached = playStore;
  } catch {
    cached = nullStore;
  }

  return cached;
}

/**
 * Reads the store's view of the subscription.
 *
 * Deliberately *not* wrapped in a try/catch, unlike `readPlans` and unlike the
 * one-time code this replaces. A throw and a null mean opposite things now: null
 * is "Play says they are not subscribed", which revokes access, and a thrown
 * error is "Play could not be asked", which must not. Swallowing the difference
 * here would cancel a paying user's subscription during a Play outage.
 *
 * purchases.tsx catches it and holds the last known answer instead.
 */
export async function readActive(): Promise<Purchase | null> {
  return store().active();
}

/**
 * Reads the purchasable plans, tolerating every way the store can fail.
 *
 * Safe to swallow here, because an empty list only ever costs a buy button: see
 * `canSell` in purchases.tsx, which deliberately unlocks the app rather than
 * showing a paywall with nothing behind it.
 */
export async function readPlans(): Promise<Plan[]> {
  try {
    const list = await store().plans();
    return list.filter((p) => (PLANS as readonly string[]).includes(p.id));
  } catch {
    return [];
  }
}
