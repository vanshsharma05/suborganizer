/**
 * Whether this person has Pro.
 *
 * Three places have an opinion, and they are ranked rather than merged. An
 * account given Pro by hand wins. Otherwise the store decides whenever it can
 * be asked. Only when it cannot does the date saved on the phone get a say,
 * which is what keeps a paying person's access alive with no signal.
 *
 * "Not subscribed" and "could not ask" are kept apart all the way through. The
 * first takes access away and the second never does.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { AppState } from 'react-native';
import { verifySubscription } from './api';
import { useAuth } from './auth-context';
import { readPlans, store, type Plan, type PurchaseResult } from './billing';
import { isActive, type Entitlement, type PlanId } from './entitlements';

const CACHE_KEY = 'billing.sub.v1';

type PurchasesValue = {
  /** Plans with the store's own prices. Empty while loading or unavailable. */
  plans: Partial<Record<PlanId, Plan>>;
  /** Has Pro. For anything that states a fact. */
  pro: boolean;
  /**
   * Whether Pro features open.
   *
   * Also true when there is nothing for sale, as on iPhone today or while the
   * store is down. A lock with no way to open it helps nobody.
   */
  unlocked: boolean;
  /** The store is up and has priced at least one plan. */
  canSell: boolean;
  buy: (id: PlanId) => Promise<PurchaseResult>;
  /** Asks the store again. `asked` is false when it could not be reached. */
  refresh: () => Promise<{ asked: boolean; active: boolean }>;
};

const Ctx = createContext<PurchasesValue | null>(null);

async function readCache(): Promise<Entitlement | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? 'null') as Entitlement | null;
    const at = saved?.expiresAt;
    return at === null || typeof at === 'number' ? { expiresAt: at } : null;
  } catch {
    return null;
  }
}

async function writeCache(e: Entitlement | null): Promise<void> {
  const write = e ? AsyncStorage.setItem(CACHE_KEY, JSON.stringify(e)) : AsyncStorage.removeItem(CACHE_KEY);
  await write.catch(() => {});
}

export function PurchaseProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  /** The store's last answer. Null when it could not be asked. */
  const [storeActive, setStoreActive] = useState<boolean | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [plans, setPlans] = useState<Partial<Record<PlanId, Plan>>>({});

  /** Who is signed in. A slow answer about someone else is thrown away. */
  const owner = useRef(userId);
  owner.current = userId;

  /** The purchase already confirmed with the server, so it is asked once per launch. */
  const verified = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const who = owner.current;
    const gone = (): boolean => owner.current !== who;
    const nothing = { asked: false, active: false };
    const [cached, list] = await Promise.all([readCache(), readPlans()]);
    if (gone()) return nothing;
    setEntitlement((had) => had ?? cached);
    if (list.length > 0) setPlans(Object.fromEntries(list.map((p) => [p.id, p])));

    let purchase;
    try {
      purchase = await store().active();
    } catch {
      if (!gone()) setStoreActive(null);
      return nothing;
    }
    if (gone()) return nothing;
    setStoreActive(purchase !== null);

    if (!purchase) {
      verified.current = null;
      setEntitlement(null);
      await writeCache(null);
      return { asked: true, active: false };
    }

    if (verified.current !== purchase.token) {
      try {
        const { expiresAt } = await verifySubscription(purchase.token, purchase.planId);
        if (gone()) return nothing;
        verified.current = purchase.token;
        setEntitlement({ expiresAt });
        await writeCache({ expiresAt });
      } catch {
        // The store still says yes, which is enough. This only leaves the end
        // date unknown until the next launch.
      }
    }
    return { asked: true, active: true };
  }, []);

  // Asked once there is somebody signed in, again for the next person, and on
  // every return: a slow payment goes through, or Pro is cancelled, elsewhere.
  useEffect(() => {
    verified.current = null;
    setEntitlement(null);
    if (!userId) return;
    void refresh();
    const listener = AppState.addEventListener('change', (state) => void (state === 'active' && refresh()));
    return () => listener.remove();
  }, [userId, refresh]);

  const buy = useCallback(async (id: PlanId): Promise<PurchaseResult> => {
    const result = await store().buy(id).catch((e: unknown): PurchaseResult => ({
      status: 'failed',
      reason: e instanceof Error ? e.message : 'The purchase could not be completed.',
    }));
    if (result.status === 'purchased') {
      // Opens at once on the store's word; the end date follows.
      setStoreActive(true);
      void refresh();
    }
    return result;
  }, [refresh]);

  const pro = user?.is_pro === true || (storeActive ?? isActive(entitlement));
  const canSell = store().available && Object.keys(plans).length > 0;

  const value = useMemo(
    () => ({ plans, pro, unlocked: pro || !canSell, canSell, buy, refresh }),
    [plans, pro, canSell, buy, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePurchases(): PurchasesValue {
  const value = useContext(Ctx);
  if (!value) throw new Error('usePurchases must be used inside PurchaseProvider');
  return value;
}
