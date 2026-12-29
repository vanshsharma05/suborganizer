/** Ways to save, what has been saved, and the answers both are built on. */

import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { activeIds, dismiss, readDismissals, writeDismissals, type Dismissals } from './dismissals';
import { lockedValue, revealAudit } from './entitlements';
import { useLedger } from './ledger';
import { savedByCancelling } from './month';
import { usePurchases } from './purchases';
import { runAudit } from './savings';
import { dueForReview, prune, readUsage, record, writeUsage, type UsageLog } from './usage';

export function useSavings() {
  const { subs, changes, convert, about, today } = useLedger();
  const { unlocked } = usePurchases();
  /** Null until the phone's saved answers have been read. */
  const [saved, setSaved] = useState<{ usage: UsageLog; hidden: Dismissals } | null>(null);

  // On focus, because more than one screen shows and changes these.
  useFocusEffect(
    useCallback(() => {
      let here = true;
      void Promise.all([readUsage(), readDismissals()]).then(([usage, hidden]) => {
        if (here) setSaved({ usage, hidden });
      });
      return () => {
        here = false;
      };
    }, []),
  );

  const found = useMemo(() => {
    const audit = runAudit({
      subs, changes, convert, money: about,
      usage: saved?.usage ?? {},
      hidden: activeIds(saved?.hidden ?? {}),
    });
    const tips = revealAudit(audit.savings, unlocked);
    const active = subs.filter((s) => s.status === 'active');
    const toAsk = saved ? dueForReview(active.map((s) => s.id), saved.usage) : [];
    return {
      total: audit.total,
      tips,
      /** Yearly amount in the tips this person cannot open yet. */
      locked: lockedValue(tips),
      kept: savedByCancelling(subs, today, convert),
      /** Subscriptions to ask about, the least recently asked first. */
      ask: toAsk.flatMap((id) => active.find((s) => s.id === id) ?? []),
    };
  }, [subs, changes, convert, about, today, saved, unlocked]);

  const answer = (id: string, used: boolean): void => {
    if (!saved) return;
    const usage = prune(record(saved.usage, id, used), subs.map((s) => s.id));
    setSaved({ ...saved, usage });
    void writeUsage(usage);
  };

  const hide = (id: string): void => {
    if (!saved) return;
    const hidden = dismiss(saved.hidden, id);
    setSaved({ ...saved, hidden });
    void writeDismissals(hidden);
  };

  return { ...found, answer, hide };
}
