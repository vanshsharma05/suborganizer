/** Days and months as people say them. */

import { format } from 'date-fns';
import { parseISODate, shiftISODate } from './dates';

function pretty(iso: string, pattern: string): string {
  const day = parseISODate(iso);
  return day ? format(day, pattern) : iso;
}

/** "Today", "Yesterday", "Mon 15 Dec", or "15 Dec 2025" when the year is in doubt. */
export function dayLabel(iso: string, today: string): string {
  if (iso === today) return 'Today';
  if (iso === shiftISODate(today, -1)) return 'Yesterday';
  if (iso === shiftISODate(today, 1)) return 'Tomorrow';
  const near = iso > shiftISODate(today, -180) && iso < shiftISODate(today, 180);
  return pretty(iso, near || iso.slice(0, 4) === today.slice(0, 4) ? 'EEE d MMM' : 'd MMM yyyy');
}

/** "Mon, 15 Dec 2026", for a date someone is choosing. */
export const fullDay = (iso: string): string => pretty(iso, 'EEE, d MMM yyyy');

/** "29 January", with the year when it is not this one. */
export const longDay = (iso: string, today: string): string =>
  pretty(iso, iso.slice(0, 4) === today.slice(0, 4) || iso < shiftISODate(today, 180) ? 'd MMMM' : 'd MMMM yyyy');

/** "15 Dec". */
export const shortDay = (iso: string): string => pretty(iso, 'd MMM');

/** "Dec 2026". */
export const shortMonthYear = (iso: string): string => pretty(iso, 'MMM yyyy');

/** "December", or "December 2025" for another year or when `today` is blank. */
export function monthName(month: string, today: string): string {
  return pretty(`${month}-01`, month.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM yyyy');
}

/** "Dec". */
export const shortMonth = (month: string): string => pretty(`${month}-01`, 'MMM');

/** "31st", for the day a date falls on. */
export const ordinal = (iso: string): string => pretty(iso, 'do');
