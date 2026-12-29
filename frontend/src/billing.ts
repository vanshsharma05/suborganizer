/**
 * The seam between the app and the store that takes the money.
 *
 * Everything above this asks what can be bought, whether this account is
 * subscribed, and to buy something, without knowing which store answers. Prices
 * are always the store's own text, already in the right currency.
 *
 * The store is trusted on whether a subscription is live now, because it only
 * returns live ones. When it ends is the server's answer: see purchases.tsx.
 *
 * A build with no store falls back to one that sells and grants nothing. A stub
 * that quietly hands out Pro would ship the day someone forgets a step.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPlanId, type PlanId } from './entitlements';
import type { Offer } from './offers';

export type Plan = Offer;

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
    { id: 'monthly', price: '₹59.00', trialDays: 0, offerToken: 'dev-offer-monthly' },
    { id: 'yearly', price: '₹199.00', trialDays: 7, offerToken: 'dev-offer-yearly' },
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

/** What can be bought. Empty when the store fails, which only hides the plans. */
export const readPlans = (): Promise<Plan[]> => store().plans().catch(() => []);
