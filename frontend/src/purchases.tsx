/**
 * Who is subscribed, for the rest of the app.
 *
 * Sits between billing.ts (the store) and the screens (which only ever ask
 * `pro` or `canScan`). Four things live here that do not belong in either:
 *
 *   Three sources that disagree. The store, the server and a local cache each
 *   have an opinion about whether this user is subscribed, and they are ranked
 *   rather than merged — see `pro` below. Ranking matters because they disagree
 *   in *predictable* ways: the store is right and offline, the cache is stale
 *   and always available, the server is authoritative and sometimes wrong about
 *   timing.
 *
 *   Revocation. This is the part the one-time model never had. Access used to be
 *   a union that only ever grew; a subscription has to be able to end, or one
 *   ₹59 month buys the audit forever. A *successful* store read that comes back
 *   empty is the signal, and it is the only thing in the app that takes access
 *   away.
 *
 *   The distinction between "not subscribed" and "could not ask". Collapsing
 *   those is how you cancel a paying customer's access during a Play outage, on
 *   a train. `readActive` throws for the second case and returns null for the
 *   first, and the difference is preserved all the way to `storeActive` below.
 *
 *   Failure that does nothing. Every path here swallows its errors and leaves
 *   entitlement unchanged. A billing outage should cost the user a buy button,
 *   not the app.
 */

import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { verifySubscription } from './api';
import { useAuth } from './auth-context';
import {
  readActive, readPlans, resetDevPurchases, store, type Plan, type PurchaseResult,
} from './billing';
import { isActive, type Entitlement, type PlanId } from './entitlements';

const CACHE_KEY = 'billing.sub.v1';

type PurchasesValue = {
  /** Store-priced base plans, by ID. Empty while loading or when unavailable. */
  plans: Partial<Record<PlanId, Plan>>;
  /** Genuinely subscribed. Use for badges and anything that states a fact. */
  pro: boolean;
  /** When access runs out. Null when it does not, or is not known. */
  expiresAt: number | null;
  canScan: boolean;
  /**
   * Whether paid content may be shown.
   *
   * True when the user is subscribed *or* when there is no way to subscribe —
   * see `canSell`. Gate locks on this, not on `pro`.
   */
  unlocked: boolean;
  /**
   * True when the store is live and has actually priced a plan.
   *
   * The distinction matters at launch and during any Play outage: until the
   * subscription and its base plans are active in Play Console, `fetchProducts`
   * returns nothing, every buy button is dead, and locking content behind them
   * would leave users staring at a wall with no door. Better to give it away for
   * the hours that lasts than to ship an app whose main feature cannot be
   * reached or bought.
   */
  canSell: boolean;
  /** False until the first store read finishes. Gate buy buttons on it. */
  ready: boolean;
  /** False when this build cannot take payments at all. */
  storeAvailable: boolean;
  buy: (id: PlanId) => Promise<PurchaseResult>;
  /**
   * Re-reads the store. Resolves to whether it could actually be asked.
   *
   * Returns a value rather than throwing because it is called on mount, where a
   * rejection would be unhandled, and rather than exposing the answer as state
   * because "Restore purchases" needs it in the same tick it awaited — React
   * would still be holding the previous render's value. False here is what the
   * account screen turns into "could not reach the store", which is the whole
   * point of that row: it exists for someone on a new phone who has paid and
   * cannot see it, and that person is the most likely to be on a bad connection.
   */
  refresh: () => Promise<boolean>;
  /**
   * Puts the account back to subscribing to nothing. Does nothing outside `__DEV__`.
   *
   * Still needed even though access can now expire: a dev subscription runs for
   * a simulated month, and waiting one out to see the paywall again is not
   * testing, it is waiting.
   */
  resetForDev: () => Promise<void>;
};

const Ctx = createContext<PurchasesValue | null>(null);

async function readCache(): Promise<Entitlement | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Entitlement>;
    if (parsed.expiresAt === null) return { expiresAt: null };
    return typeof parsed.expiresAt === 'number' ? { expiresAt: parsed.expiresAt } : null;
  } catch {
    return null;
  }
}

async function writeCache(e: Entitlement | null): Promise<void> {
  try {
    if (e === null) await AsyncStorage.removeItem(CACHE_KEY);
    else await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(e));
  } catch {
    // A cache that cannot be written costs one offline launch, nothing more.
  }
}

export function PurchaseProvider({ children }: { children: React.ReactNode }) {
  const { user, setPro } = useAuth();

  /**
   * The store's last answer, three-valued on purpose.
   *
   * true  — Play says there is a live subscription right now.
   * false — Play was asked and says there is not. This revokes.
   * null  — Play could not be asked. Nothing is concluded from it.
   */
  const [storeActive, setStoreActive] = useState<boolean | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [plans, setPlans] = useState<Partial<Record<PlanId, Plan>>>({});
  const [ready, setReady] = useState(false);

  // Verification is a network round trip per launch at most, not per render.
  // Keyed by purchase token so a renewal — which issues a new one — re-verifies.
  const verified = useRef<string | null>(null);

  const refresh = useCallback(async (): Promise<boolean> => {
    const [cached, list] = await Promise.all([readCache(), readPlans()]);

    // The cache is provisional: it fills the gap until the store answers, and is
    // overwritten by whatever the store says next.
    setEntitlement((prev) => prev ?? cached);

    if (list.length > 0) {
      setPlans(Object.fromEntries(list.map((p) => [p.id, p])) as Partial<Record<PlanId, Plan>>);
    }

    let purchase: Awaited<ReturnType<typeof readActive>> = null;
    try {
      purchase = await readActive();
      setStoreActive(purchase !== null);
    } catch {
      // Could not ask. Explicitly *not* a revocation — hold the last answer.
      setStoreActive(null);
      return false;
    }

    if (purchase === null) {
      // Asked, and told no. The one place access is taken away.
      setEntitlement(null);
      verified.current = null;
      await writeCache(null);
      return true;
    }

    // Subscribed. Tell the server, which is the only thing that can turn a
    // purchase token into a deadline we did not get from the phone.
    if (verified.current === purchase.token) return true;

    try {
      const result = await verifySubscription(purchase.token, purchase.planId);
      verified.current = purchase.token;
      const next: Entitlement = { expiresAt: result.expiresAt };
      setEntitlement(next);
      await writeCache(next);
    } catch {
      // The server could not be reached or refused. Play still says they are
      // subscribed, and `storeActive` alone is enough to unlock the app — this
      // only costs us the exact expiry date until the next launch.
    }

    return true;
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await refresh();
      if (alive) setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [refresh]);

  /**
   * Ranked, not merged.
   *
   *   A comped account wins outright. `profiles.is_pro` is server-only now — the
   *   client's grant to write it was revoked in schema.sql — so it can only mean
   *   a human decided this account gets in: a refund handled by hand, a reviewer,
   *   a support case. It must survive the store saying no.
   *
   *   Otherwise the store decides while it can be reached, in both directions.
   *
   *   Only when it cannot does the cached deadline get a say, and `isActive`
   *   still holds it to the clock. That is what keeps someone who paid on the
   *   train from losing it in a tunnel, without turning the cache into a way to
   *   keep access forever by staying offline.
   */
  const comped = Boolean(user?.is_pro);
  const pro = comped || (storeActive === null ? isActive(entitlement) : storeActive);

  const expiresAt = comped ? null : (entitlement?.expiresAt ?? null);

  // A comped account has no store purchase to verify, so nothing above ever
  // gives it a deadline. Reflect that locally so the account screen does not
  // offer to sell a subscription to someone who already has access.
  useEffect(() => {
    if (comped) setPro(true);
  }, [comped, setPro]);

  const buy = useCallback(
    async (id: PlanId): Promise<PurchaseResult> => {
      const result = await store()
        .buy(id)
        .catch((e: unknown) => ({
          status: 'failed' as const,
          reason: e instanceof Error ? e.message : 'Purchase could not be completed',
        }));

      if (result.status === 'purchased') {
        // Unlock immediately on the store's word, then let refresh() get the
        // real deadline from the server. Making the user wait on a round trip
        // for something they just paid for is how a working purchase reads as
        // a broken one.
        setStoreActive(true);
        void refresh();
      }

      return result;
    },
    [refresh],
  );

  const resetForDev = useCallback(async () => {
    if (!__DEV__) return;
    await resetDevPurchases();
    await writeCache(null);
    verified.current = null;
    setStoreActive(false);
    setEntitlement(null);
    // Only the local copy. `profiles.is_pro` is not writable by the client any
    // more, so a comped account stays comped and has to be cleared server side.
    setPro(false);
  }, [setPro]);

  const value = useMemo<PurchasesValue>(() => {
    const storeAvailable = store().available;
    // Only once the first read has finished — before that we do not yet know
    // whether there is anything for sale, and guessing "no" would flash the
    // whole paid audit at every user for a frame.
    const canSell = ready && storeAvailable && Object.keys(plans).length > 0;

    return {
      plans,
      pro,
      expiresAt,
      // The scan is part of the subscription now; there is no separate unlock to
      // own. Kept as its own field because the scan screen asks a different
      // question from the audit screens and should keep reading that way.
      canScan: pro || !canSell,
      unlocked: pro || !canSell,
      canSell,
      ready,
      storeAvailable,
      buy,
      refresh,
      resetForDev,
    };
  }, [plans, pro, expiresAt, ready, buy, refresh, resetForDev]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePurchases(): PurchasesValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePurchases must be used inside PurchaseProvider');
  return ctx;
}
