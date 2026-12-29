import { useMemo } from 'react';
import { foodPlan, lookAhead, type Ahead } from './ahead';
import { nextMoves, type Move } from './cash-flow';
import { shiftISODate } from './dates';
import { useLedger } from './ledger';
import { holdsMoney, worth } from './wallet';

/** How far ahead the app looks. A month always includes the next salary. */
export const DAYS_AHEAD = 31;

/** The days ahead for whoever is signed in. */
export function useAhead(): { moves: Move[]; ahead: Ahead; /** False until they say what they have. */ known: boolean } {
  const { subs, incomes, loans, pockets, budgets, entries, today, convert } = useLedger();
  return useMemo(() => {
    const until = shiftISODate(today, DAYS_AHEAD);
    const notMine = new Set(pockets.filter((p) => p.method.kind === 'held').map((p) => p.method.label));
    // What comes in for someone else, or goes out of their money, is not the owner's.
    const own = <T extends { payment_method?: string | null }>(list: readonly T[]): T[] =>
      list.filter((x) => !notMine.has(x.payment_method ?? ''));
    const moves = nextMoves({ subs: own(subs), incomes: own(incomes), loans, pockets, today, until, convert });
    return {
      moves,
      known: pockets.some((p) => holdsMoney(p.method) && p.now !== null),
      ahead: lookAhead({ have: worth(pockets).have, food: foodPlan(budgets, entries, today, convert), moves, today, until }),
    };
  }, [subs, incomes, loans, pockets, budgets, entries, today, convert]);
}
