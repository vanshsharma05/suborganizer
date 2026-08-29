/**
 * Google Play Billing, behind the `Store` interface.
 *
 * Kept in its own file because it is the only part of the app that cannot be run
 * or tested from a desktop: it needs a real device, a real Play account, and a
 * subscription that exists in Play Console. Everything that can be reasoned
 * about without those — what access expires when, what a locked card says, what
 * the sheet shows — lives elsewhere and is tested.
 *
 * Four things here are not obvious and all four are expensive to get wrong.
 *
 *   Purchases arrive on an event, not on the promise. `requestPurchase` resolves
 *   when the sheet has been *dispatched*; the outcome shows up later on a
 *   listener, because the user may take a minute, background the app, or pay by
 *   a method that settles asynchronously. `buy()` bridges the two by parking a
 *   deferred and letting the listener resolve it.
 *
 *   An unacknowledged purchase is refunded. Play treats "acknowledged" as "the
 *   app gave the user their goods"; skip `finishTransaction` and Play claws the
 *   money back — three days for a one-time product, and for a subscription the
 *   whole thing is voided. So it is called before we resolve, not after.
 *
 *   `isConsumable: false` is what makes a subscription acknowledge rather than
 *   consume. Consuming a subscription is not a recoverable mistake.
 *
 *   The product ID no longer says what was bought. One subscription carries both
 *   base plans, so every purchase comes back as `suborganizer_pro` regardless of
 *   whether the user picked monthly or yearly. Which plan they took lives in the
 *   offer token, and nothing above this file needs it: both grant the same
 *   access, and the store — not us — decides what to charge next cycle.
 *
 * ---------------------------------------------------------- shape-defensive --
 *
 * `subscriptionOfferDetails` has been renamed across expo-iap versions (it has
 * appeared as `subscriptionOfferDetails` and as `subscriptionOfferDetailsAndroid`)
 * and none of it can be verified from this machine — there is no Android device
 * and no way to run the native module here. So the offer is read through
 * `offersOf`, which accepts either shape and returns nothing rather than throwing
 * when it recognises neither.
 *
 * That is not defensiveness for its own sake: getting it wrong yields a buy
 * button that is permanently disabled with no error, which is exactly the class
 * of bug that reaches production because it looks like "the products are not
 * live yet". `plans()` returning empty is handled — see `canSell` in
 * purchases.tsx — so the failure degrades to an unlocked app rather than a
 * locked one nobody can pay to open.
 */

import { Platform } from 'react-native';
import {
  ErrorCode,
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type ExpoPurchaseError,
  type Purchase as IapPurchase,
} from 'expo-iap';
import { isPlanId, SUBSCRIPTION_ID, type PlanId } from './entitlements';
import type { Plan, Purchase, PurchaseResult, Store } from './billing';

/** Resolved by whichever of the two listeners fires first. */
type Deferred = { settle: (r: PurchaseResult) => void };

let pending: Deferred | null = null;
let connecting: Promise<boolean> | null = null;
let listeners: { remove: () => void }[] = [];

/**
 * Offer tokens by base plan, filled by `plans()` and read by `buy()`.
 *
 * `requestPurchase` needs the token, the sheet is opened from a screen that only
 * knows "yearly", and the token is only obtainable from the products call. The
 * paywall always lists before it buys, so this is populated by the time it is
 * needed; `buy()` re-fetches if it is not, rather than assuming.
 */
const offerTokens = new Map<PlanId, string>();

function settle(result: PurchaseResult): void {
  const p = pending;
  pending = null;
  p?.settle(result);
}

/**
 * Connects once and keeps the connection.
 *
 * Memoised on the promise rather than on a boolean so that two screens mounting
 * at the same time — the scan gate and the savings paywall both ask on first
 * render — share one connection attempt instead of racing to open two.
 */
function connect(): Promise<boolean> {
  if (connecting) return connecting;

  connecting = (async () => {
    await initConnection();

    listeners = [
      purchaseUpdatedListener((purchase: IapPurchase) => {
        void handlePurchase(purchase);
      }),
      purchaseErrorListener((error: ExpoPurchaseError) => {
        settle(
          error.code === ErrorCode.UserCancelled
            ? { status: 'cancelled' }
            : error.code === ErrorCode.AlreadyOwned
              // Subscribed but not delivered — the usual cause is a reinstall
              // where the acknowledgement never landed. Treating it as success
              // is correct: they are paying, and the next `active()` read
              // confirms it and hands back the real token.
              ? {
                  status: 'failed',
                  reason:
                    'You are already subscribed. Open Account and tap Restore purchases.',
                }
              : { status: 'failed', reason: friendly(error) },
        );
      }),
    ];

    return true;
  })().catch(() => {
    // Leave `connecting` resolved-false rather than null: retrying a broken
    // connection on every render would spin, and the buy button is already
    // disabled by `available` being false.
    return false;
  });

  return connecting;
}

/** The purchase token, under either of the names expo-iap has used for it. */
function tokenOf(p: IapPurchase): string {
  const any = p as unknown as Record<string, unknown>;
  const candidates = [any.purchaseTokenAndroid, any.purchaseToken, any.transactionId];
  const found = candidates.find((v) => typeof v === 'string' && v.length > 0);
  return typeof found === 'string' ? found : '';
}

async function handlePurchase(purchase: IapPurchase): Promise<void> {
  try {
    // Before resolving, always. An unacknowledged subscription is voided by Play
    // and the user is left having paid for nothing — the one failure here that
    // costs real money. `isConsumable: false` acknowledges; true would consume,
    // which for a subscription is unrecoverable.
    await finishTransaction({ purchase, isConsumable: false });
  } catch {
    // The subscription is still real and Play will replay the transaction on the
    // next launch, where this runs again. Blocking the user on it would be worse.
  }

  const token = tokenOf(purchase);

  settle(
    token
      ? { status: 'purchased', purchase: { planId: planOf(purchase), token } }
      : {
          status: 'failed',
          reason:
            'Google Play did not return a receipt. If you were charged, open Account and tap Restore purchases.',
        },
  );
}

/**
 * Which base plan a purchase was for, when Play says.
 *
 * Best effort by design: Play does not reliably echo the base plan back on the
 * purchase, and nothing depends on the answer — it is carried so the server can
 * record which plan was sold, not so the client can decide what to unlock.
 */
function planOf(purchase: IapPurchase): PlanId | null {
  const any = purchase as unknown as Record<string, unknown>;
  const raw = any.basePlanIdAndroid ?? any.basePlanId;
  return typeof raw === 'string' && isPlanId(raw) ? raw : null;
}

/** Subscription offers, under either of the names expo-iap has used for them. */
function offersOf(product: unknown): { basePlanId: string; offerToken: string; price: string }[] {
  const any = product as Record<string, unknown> | null;
  if (!any) return [];

  const raw = any.subscriptionOfferDetailsAndroid ?? any.subscriptionOfferDetails;
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((entry): { basePlanId: string; offerToken: string; price: string }[] => {
    const o = entry as Record<string, unknown>;
    const basePlanId = o.basePlanId;
    const offerToken = o.offerToken ?? o.offerIdToken;
    if (typeof basePlanId !== 'string' || typeof offerToken !== 'string') return [];

    // The price lives at the end of a three-deep optional chain, and the phase
    // that matters is the last one: an offer with a free trial or an introductory
    // rate lists those first, and quoting the introductory price as the price is
    // how a ₹59 subscription advertises itself as ₹0.
    const phases = (o.pricingPhases as Record<string, unknown> | undefined)?.pricingPhaseList;
    const list = Array.isArray(phases) ? phases : [];
    const last = list[list.length - 1] as Record<string, unknown> | undefined;
    const price = last?.formattedPrice;

    return typeof price === 'string' ? [{ basePlanId, offerToken, price }] : [];
  });
}

function friendly(error: ExpoPurchaseError): string {
  switch (error.code) {
    case ErrorCode.NetworkError:
      return 'Could not reach Google Play. Check your connection and try again.';
    case ErrorCode.ItemUnavailable:
      return 'This plan is not available on your account yet. It can take a few hours after release.';
    case ErrorCode.ServiceError:
    case ErrorCode.ServiceDisconnected:
      return 'Google Play is not responding. Try again in a moment.';
    case ErrorCode.DeveloperError:
      return 'Subscriptions are misconfigured for this build. Please contact support.';
    default:
      return error.message || 'The subscription could not be started.';
  }
}

async function loadPlans(): Promise<Plan[]> {
  const fetched = await fetchProducts({ skus: [SUBSCRIPTION_ID], type: 'subs' });
  const list = Array.isArray(fetched) ? fetched : [];

  const out: Plan[] = [];
  for (const product of list) {
    for (const offer of offersOf(product)) {
      if (!isPlanId(offer.basePlanId)) continue;
      offerTokens.set(offer.basePlanId, offer.offerToken);
      out.push({ id: offer.basePlanId, price: offer.price, offerToken: offer.offerToken });
    }
  }
  return out;
}

export const playStore: Store = {
  // Play Billing is Android-only. iOS would go through StoreKit, which expo-iap
  // also covers, but there is no iOS build to test it against — claiming support
  // we have never run is how you ship a broken buy button.
  available: Platform.OS === 'android',

  plans: async (): Promise<Plan[]> => {
    if (!(await connect())) return [];
    return loadPlans();
  },

  active: async (): Promise<Purchase | null> => {
    // Deliberately throws rather than returning null when the connection is
    // down. See readActive in billing.ts: null revokes access and an error must
    // not, so the two cases cannot be collapsed here.
    if (!(await connect())) throw new Error('Google Play is not available.');

    const purchases = await getAvailablePurchases();
    const list = Array.isArray(purchases) ? purchases : [];

    // Play returns only live subscriptions, so the first one carrying our
    // product ID is the answer. There is never more than one: Play replaces a
    // base plan in place rather than stacking a second subscription alongside.
    const mine = list.find((p) => p.productId === SUBSCRIPTION_ID);
    if (!mine) return null;

    const token = tokenOf(mine);
    return token ? { planId: planOf(mine), token } : null;
  },

  buy: async (id: PlanId): Promise<PurchaseResult> => {
    if (!(await connect())) {
      return { status: 'unavailable', reason: 'Google Play is not available on this device.' };
    }

    // One at a time. Two sheets cannot be open at once anyway, and a second
    // deferred would orphan the first — its caller would hang forever.
    if (pending) return { status: 'failed', reason: 'Another purchase is already in progress.' };

    // The offer token is mandatory for a subscription purchase. Normally the
    // paywall has already listed the plans and filled the map; this covers the
    // case where it has not, rather than dispatching a request Play will reject
    // with a DeveloperError the user cannot act on.
    let offerToken = offerTokens.get(id);
    if (!offerToken) {
      await loadPlans().catch(() => []);
      offerToken = offerTokens.get(id);
    }
    if (!offerToken) {
      return { status: 'unavailable', reason: 'That plan is not available from Google Play right now.' };
    }

    return new Promise<PurchaseResult>((resolve) => {
      let done = false;
      const once = (r: PurchaseResult) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };

      // Backstop for the case Play never answers at all — a sheet dismissed by
      // the system, say. Without it the sheet closes and the button spins for
      // good. Generous, because a slow bank confirmation is not a failure.
      const timer = setTimeout(() => {
        pending = null;
        once({
          status: 'failed',
          reason:
            'Google Play did not respond. If you were charged, open Account and tap Restore purchases.',
        });
      }, 180_000);

      pending = { settle: once };

      requestPurchase({
        request: {
          google: {
            skus: [SUBSCRIPTION_ID],
            subscriptionOffers: [{ sku: SUBSCRIPTION_ID, offerToken }],
          },
          apple: { sku: SUBSCRIPTION_ID },
        },
        type: 'subs',
      }).catch((e: unknown) => {
        pending = null;
        once({ status: 'failed', reason: e instanceof Error ? e.message : 'Could not open Google Play.' });
      });
    });
  },
};

/**
 * Releases the native connection and the two purchase listeners.
 *
 * Nothing calls this: the app holds the connection for its whole lifetime and
 * the OS reclaims everything on exit. It stays because `listeners` is captured
 * for exactly one purpose — being removable — and dropping this would leave
 * handles nothing in the process could ever release.
 */
export async function disconnectPlay(): Promise<void> {
  listeners.forEach((l) => l.remove());
  listeners = [];
  connecting = null;
  pending = null;
  offerTokens.clear();
  await endConnection().catch(() => {});
}
