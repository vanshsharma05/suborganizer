/** Days and months as people say them. */

import { format } from 'date-fns';
import { parseISODate, shiftISODate } from './dates';

function pretty(iso: string, pattern: string): string {
  const day = parseISODate(iso);
  return day ? format(day, pattern) : iso;
}

/** Whether a day can be named without its year. */
const isNear = (iso: string, today: string): boolean =>
  iso.slice(0, 4) === today.slice(0, 4) || (iso > shiftISODate(today, -180) && iso < shiftISODate(today, 180));

/** "Today", "Yesterday", "Mon 15 Dec", or "15 Dec 2025" when the year is in doubt. */
export function dayLabel(iso: string, today: string): string {
  if (iso === today) return 'Today';
  if (iso === shiftISODate(today, -1)) return 'Yesterday';
  if (iso === shiftISODate(today, 1)) return 'Tomorrow';
  return pretty(iso, isNear(iso, today) ? 'EEE d MMM' : 'd MMM yyyy');
}

/** The same inside a sentence: "today", "tomorrow" or "Mon 15 Dec". */
export const dayWords = (iso: string, today: string): string =>
  dayLabel(iso, today).replace(/^(?:Today|Yesterday|Tomorrow)$/, (word) => word.toLowerCase());

/** With its "on" where one belongs: "today", or "on Mon 15 Dec". */
export function onDay(iso: string, today: string): string {
  const words = dayWords(iso, today);
  return /^(?:today|yesterday|tomorrow)$/.test(words) ? words : `on ${words}`;
}

/** "Mon, 15 Dec 2026", for a date someone is choosing. */
export const fullDay = (iso: string): string => pretty(iso, 'EEE, d MMM yyyy');

/** "29 January", with the year when it is far enough off to need one. */
export const longDay = (iso: string, today: string): string =>
  pretty(iso, isNear(iso, today) ? 'd MMMM' : 'd MMMM yyyy');

/** "15 Dec". */
export const shortDay = (iso: string): string => pretty(iso, 'd MMM');

/** "15 Dec 2026". */
export const yearDay = (iso: string): string => pretty(iso, 'd MMM yyyy');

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
