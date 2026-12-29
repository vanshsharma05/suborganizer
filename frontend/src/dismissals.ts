/**
 * Findings the user has looked at and rejected.
 *
 * Some tips depend on things only the user knows, such as whether two music
 * services are deliberate. A list that keeps raising what was already answered
 * is one people stop reading.
 *
 * Dismissals expire. Prices rise and plans change, so "not for me" is kept as
 * "not for me *now*" and quietly lapses.
 *
 * The pure half is here and tested; the storage half is a thin wrapper that
 * never throws. Losing a dismissal costs the user one tap, so nothing in this
 * file is worth failing an app launch over.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { daysUntilISO, toISODate } from './dates';

const KEY = 'savings.dismissed.v1';

/** How long a "not applicable" stands before the finding is raised again. */
export const DISMISSAL_TTL_DAYS = 180;

/** Finding id → the day it was dismissed, as `YYYY-MM-DD`. */
export type Dismissals = Record<string, string>;

/**
 * Drops entries that have lapsed.
 *
 * An unparseable date counts as expired rather than as fresh. The alternative —
 * treating a corrupt entry as a live dismissal — hides a finding forever with no
 * way for the user to discover it is being hidden.
 */
export function prune(map: Dismissals, today: Date = new Date()): Dismissals {
  const out: Dismissals = {};

  for (const [id, on] of Object.entries(map)) {
    const age = daysUntilISO(on, today);
    if (age === null) continue;
    // daysUntilISO counts forwards, so a past date is negative.
    if (-age <= DISMISSAL_TTL_DAYS) out[id] = on;
  }

  return out;
}

export function dismiss(map: Dismissals, id: string, today: Date = new Date()): Dismissals {
  return { ...map, [id]: toISODate(today) };
}

/** The ids currently suppressed, ready for the savings page. */
export function activeIds(map: Dismissals, today: Date = new Date()): Set<string> {
  return new Set(Object.keys(prune(map, today)));
}

// ----------------------------------------------------------------- storage --

export async function readDismissals(): Promise<Dismissals> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};

    const out: Dismissals = {};
    for (const [id, on] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof on === 'string') out[id] = on;
    }
    return prune(out);
  } catch {
    return {};
  }
}

export async function writeDismissals(map: Dismissals): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(prune(map))).catch(() => {
    // Storage full or unavailable. The dismissal still holds for this session.
  });
}
