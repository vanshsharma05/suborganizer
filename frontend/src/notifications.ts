/**
 * Reminders, all scheduled on the phone itself, so they arrive with no signal
 * and nobody else needs to know what someone pays for.
 */

import { isAfter, subDays } from 'date-fns';
import * as Notifications from 'expo-notifications';
import type { Loan, Subscription } from './api';
import { fmtMoney } from './currency';
import { advanceRenewal, currentRenewal } from './cycles';
import { parseISODate, todayISO } from './dates';
import { isRunning, paymentsLeft } from './instalments';
import { openDebts, personKey } from './loans';
import { TRIAL_WARNING_DAYS, trialDaysLeft } from './trials';
import type { Pocket } from './wallet';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const PREFIX = 'suborg-';

/** An iPhone keeps 64 and silently drops the rest. */
const MOST = 60;

/** How long before money is due back to say so, and again on the day. */
const LOAN_NOTICE_DAYS = [2, 0];

/** A late card bill costs a fee, so there is time to find the money. */
const CARD_NOTICE_DAYS = [3, 0];

const DAILY_NOTE_ID = 'daily-note';

/** 9 in the evening, when the day's spending is done but not forgotten. */
const DAILY_NOTE_HOUR = 21;

export type NotifPermission = 'granted' | 'askable' | 'blocked';

export async function getNotifPermission(): Promise<NotifPermission> {
  try {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    return status === 'granted' ? 'granted' : canAskAgain ? 'askable' : 'blocked';
  } catch {
    return 'blocked';
  }
}

export async function requestNotifPermission(): Promise<NotifPermission> {
  try {
    const { status, canAskAgain } = await Notifications.requestPermissionsAsync();
    return status === 'granted' ? 'granted' : canAskAgain ? 'askable' : 'blocked';
  } catch {
    return 'blocked';
  }
}

// -------------------------------------------------------------- daily note --

export async function hasDailyNote(): Promise<boolean> {
  const all = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  return all.some((n) => n.identifier === DAILY_NOTE_ID);
}

export async function setDailyNote(on: boolean): Promise<void> {
  if (!on) return Notifications.cancelScheduledNotificationAsync(DAILY_NOTE_ID);
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_NOTE_ID,
    content: {
      title: 'Spent anything today?',
      body: 'Add it now while you remember. It takes a few seconds.',
      data: { url: '/add' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: DAILY_NOTE_HOUR, minute: 0 },
  });
}

// ---------------------------------------------------- charges and lending --

type Reminder = { id: string; title: string; body: string; at: Date; url: string };

/** 9 in the morning: early enough to act on, late enough not to wake anyone. */
function at9am(day: Date): Date {
  const at = new Date(day);
  at.setHours(9, 0, 0, 0);
  return at;
}

const inDays = (n: number): string => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

/**
 * One for each payment about to go out.
 *
 * A trial gets several warnings, because one is easy to miss and being charged
 * for something you meant to cancel is the worst way this app can fail. Dates
 * are rolled forward first: a stored date from a month ago would otherwise
 * schedule nothing, for exactly the people who do not open the app.
 */
function chargeReminders(subs: readonly Subscription[], today: string, now: Date): Reminder[] {
  const out: Reminder[] = [];
  const url = '/home';

  for (const s of subs) {
    if (!isRunning(s, today)) continue;
    const cost = fmtMoney(s.amount, s.currency);

    const left = trialDaysLeft(s, now);
    const ends = parseISODate(s.trial_ends);
    if (left !== null && left >= 0 && ends) {
      for (const days of TRIAL_WARNING_DAYS) {
        out.push({
          id: `${PREFIX}trial-${s.id}-${days}`,
          url,
          title: `${s.name} trial ends ${inDays(days)}`,
          body: `You start paying ${cost} unless you cancel.`,
          at: at9am(subDays(ends, days)),
        });
      }
      continue;
    }

    const days = s.reminder_days_before ?? 3;
    const morning = (on: string): Date | null => {
      const day = parseISODate(on);
      return day && at9am(subDays(day, days));
    };
    let on = currentRenewal(s.next_renewal, s.billing_cycle, today, s.anchor_day);
    if (!morning(on)) continue;
    // Already kept, or its reminder has gone: a later one is next to hear about.
    while ((s.snoozed_until ?? '') > on || morning(on)! <= now) on = advanceRenewal(on, s.billing_cycle, s.anchor_day);
    const remaining = paymentsLeft(s, on);
    if (remaining === 0) continue;
    out.push({
      id: `${PREFIX}${s.id}`,
      url,
      title: `${s.name} takes ${cost} ${inDays(days)}`,
      body: remaining === null ? 'Keep it, or cancel before it goes out?'
        : remaining === 1 ? 'This is the last one.' : `${remaining - 1} more after this one.`,
      at: morning(on)!,
    });
  }

  return out;
}

/** Money due back, one for each person, in the currency it was given in. What is late already had its reminder. */
function loanReminders(loans: readonly Loan[], today: string): Reminder[] {
  return (['lent', 'borrowed'] as const).flatMap((direction) =>
    [...new Set(loans.map((l) => l.currency))].flatMap((unit) =>
      openDebts(loans.filter((l) => l.currency === unit && (l.due_on ?? today) >= today), direction, today, (n) => n).flatMap((debt) => {
        const due = parseISODate(debt.due);
        if (!due) return [];
        return LOAN_NOTICE_DAYS.map((days) => ({
          id: `${PREFIX}loan-${direction}-${unit}-${debt.key}-${days}`,
          title: direction === 'lent'
            ? `${debt.name} gives back ${fmtMoney(debt.amount, unit)} ${inDays(days)}`
            : `Give ${debt.name} ${fmtMoney(debt.amount, unit)} back ${inDays(days)}`,
          body: direction === 'lent' ? 'Tap to send a reminder, or mark it as paid.' : 'Tap to mark it as paid.',
          at: at9am(subDays(due, days)),
          url: `/person/${encodeURIComponent(personKey(debt.name))}`,
        }));
      })));
}

/** The next bill of each card with something to pay on it. */
function cardReminders(pockets: readonly Pocket[], currency: string, today: string): Reminder[] {
  return pockets.flatMap(({ method, bills }) => {
    const bill = bills.find((b) => b.left > 0 && (b.due ?? '') >= today);
    const day = parseISODate(bill?.due);
    if (!bill || !day) return [];
    const least = bill.min ? `, at least ${fmtMoney(bill.min, currency)}` : '';
    return CARD_NOTICE_DAYS.map((days) => ({
      id: `${PREFIX}card-${method.id}-${days}`,
      title: `${method.label} bill is due ${inDays(days)}`,
      body: `Pay ${fmtMoney(bill.left, currency)}${least}. Tap to mark it as paid.`,
      at: at9am(subDays(day, days)),
      url: `/card/${method.id}`,
    }));
  });
}

/** The soonest ones the phone has room for. */
function remindersFor({ subs, loans, pockets, currency }: Reminded, now: Date): Reminder[] {
  const today = todayISO();
  return [...chargeReminders(subs, today, now), ...loanReminders(loans, today), ...cardReminders(pockets, currency, today)]
    .filter((r) => isAfter(r.at, now))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MOST);
}

/** What there is to be reminded about. */
type Reminded = {
  subs: readonly Subscription[];
  loans: readonly Loan[];
  pockets: readonly Pocket[];
  /** What the pockets are counted in. */
  currency: string;
};

/** What was scheduled last, so an unchanged list costs nothing. */
let scheduled: string | null = null;
let running: Promise<void> = Promise.resolve();

/**
 * Replaces the reminders with ones that match these lists.
 *
 * Runs one at a time. Each run clears before it adds, so two at once could
 * leave the older list's reminders in place.
 */
export function rescheduleReminders(about: Reminded): Promise<void> {
  running = running.then(() => replaceAll(about)).catch(() => {
    scheduled = null;
  });
  return running;
}

async function replaceAll(about: Reminded): Promise<void> {
  if ((await getNotifPermission()) !== 'granted') return;

  const wanted = remindersFor(about, new Date());
  const signature = JSON.stringify(wanted);
  if (signature === scheduled) return;

  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter((n) => n.identifier.startsWith(PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  for (const { id, title, body, at, url } of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: { title, body, data: { url } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
    });
  }
  // Last, so a run that failed halfway is tried again.
  scheduled = signature;
}

/** On sign-out: the next person must not hear about someone else's payments. */
export async function clearReminders(): Promise<void> {
  await running;
  scheduled = null;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}
