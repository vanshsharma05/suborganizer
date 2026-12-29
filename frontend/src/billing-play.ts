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
 *   app gave the user their goods"; without `finishTransaction` it gives the
 *   money back after three days and ends the subscription. So it is called
 *   before we resolve, and again on every launch for one that was missed.
 *
 *   `isConsumable: false` is what makes a subscription acknowledge rather than
 *   consume. Consuming a subscription is not a recoverable mistake.
 *
 *   The product ID no longer says what was bought. One subscription carries both
 *   base plans, so every purchase comes back as `suborganizer_pro` regardless of
 *   whether the user picked monthly or yearly. Which plan they took lives in the
 *   offer token, and nothing above this file needs it: both grant the same
 *   access, and the store — not us — decides what to charge next cycle.
 */

import { Platform } from 'react-native';
import {
  ErrorCode,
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
import { bestOffers } from './offers';
import type { Plan, Purchase, PurchaseResult, Store } from './billing';

/** Resolved by whichever of the two listeners fires first. */
type Deferred = { settle: (r: PurchaseResult) => void };

let pending: Deferred | null = null;
let connecting: Promise<boolean> | null = null;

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
 * at the same time share one connection attempt instead of racing to open two.
 */
function connect(): Promise<boolean> {
  if (connecting) return connecting;

  connecting = (async () => {
    await initConnection();

    // Kept for as long as the app runs, so neither is ever removed.
    purchaseUpdatedListener((purchase: IapPurchase) => {
      void handlePurchase(purchase);
    });
    purchaseErrorListener((error: ExpoPurchaseError) => {
      if (error.code === ErrorCode.UserCancelled) return settle({ status: 'cancelled' });
      settle({
        status: 'failed',
        // Usually a reinstall: they are paying, and this phone does not know yet.
        reason: error.code === ErrorCode.AlreadyOwned
          ? 'You already have Pro. Open your profile and tap Restore purchase.'
          : friendly(error),
      });
    });

    return true;
  })().catch(() => {
    // Forgotten, so the next thing that needs Play tries again.
    connecting = null;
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

/**
 * Tells Play the subscription was delivered. `isConsumable: false` acknowledges;
 * true would consume it, which cannot be undone. A failure is left for the next
 * launch, when `active` finds it still waiting.
 */
const acknowledge = (purchase: IapPurchase): Promise<void> =>
  finishTransaction({ purchase, isConsumable: false }).catch(() => {});

async function handlePurchase(purchase: IapPurchase): Promise<void> {
  // A UPI payment or a slow bank. Nothing has been paid yet.
  if (purchase.purchaseState === 'pending') {
    return settle({ status: 'failed', reason: 'Your payment is still being confirmed. Pro opens by itself once it goes through.' });
  }
  await acknowledge(purchase);
  const token = tokenOf(purchase);

  settle(
    token
      ? { status: 'purchased', purchase: { planId: planOf(purchase), token } }
      : {
          status: 'failed',
          reason:
            'Google Play did not return a receipt. If you were charged, open your profile and tap Restore purchase.',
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
  const products = (await fetchProducts({ skus: [SUBSCRIPTION_ID], type: 'subs' })) ?? [];
  const offers = products.flatMap(bestOffers);
  for (const offer of offers) offerTokens.set(offer.id, offer.offerToken);
  return offers;
}

export const playStore: Store = {
  // Play Billing is Android-only. Nothing is sold on iPhone: that would go
  // through StoreKit, which expo-iap also covers but nobody has tried here yet.
  available: Platform.OS === 'android',

  plans: async (): Promise<Plan[]> => {
    if (!(await connect())) return [];
    return loadPlans();
  },

  active: async (): Promise<Purchase | null> => {
    // Throws rather than returning null when the connection is down. Null takes
    // access away and an error must not: see purchases.tsx.
    if (!(await connect())) throw new Error('Google Play is not available.');

    const purchases = await getAvailablePurchases();
    const list = Array.isArray(purchases) ? purchases : [];

    // Play returns only live subscriptions, so the first one carrying our
    // product ID is the answer. There is never more than one: Play replaces a
    // base plan in place rather than stacking a second subscription alongside.
    const mine = list.find((p) => p.productId === SUBSCRIPTION_ID && p.purchaseState !== 'pending');
    if (!mine) return null;

    // Paid while the app was closed, or never confirmed. Play would refund it.
    if ('isAcknowledgedAndroid' in mine && mine.isAcknowledgedAndroid === false) await acknowledge(mine);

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
            'Google Play did not respond. If you were charged, open your profile and tap Restore purchase.',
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
