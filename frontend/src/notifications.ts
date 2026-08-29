import * as Notifications from 'expo-notifications';
import { Subscription } from './api';
import { fmtMoney } from './currency';
import { currentRenewal } from './cycles';
import { parseISODate, todayISO } from './dates';
import { TRIAL_WARNING_DAYS, trialDaysLeft } from './trials';
import { subDays, isAfter } from 'date-fns';

// Set up a foreground handler once.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  } as any),
});

const LOCAL_ID_PREFIX = 'suborg-';

export type NotifPermissionState = 'granted' | 'denied' | 'blocked' | 'undetermined' | 'unsupported';

export async function getNotifPermission(): Promise<{ state: NotifPermissionState; canAskAgain: boolean }> {
  try {
    const s = await Notifications.getPermissionsAsync();
    const state: NotifPermissionState =
      s.status === 'granted' ? 'granted'
      : s.status === 'denied' ? (s.canAskAgain ? 'denied' : 'blocked')
      : 'undetermined';
    return { state, canAskAgain: s.canAskAgain };
  } catch {
    return { state: 'unsupported', canAskAgain: false };
  }
}

export async function requestNotifPermission(): Promise<NotifPermissionState> {
  try {
    const r = await Notifications.requestPermissionsAsync();
    if (r.status === 'granted') return 'granted';
    if (!r.canAskAgain) return 'blocked';
    return 'denied';
  } catch {
    return 'unsupported';
  }
}

/** 9 AM local — early enough to act on, late enough not to wake anyone. */
function at9am(d: Date): Date {
  const fire = new Date(d);
  fire.setHours(9, 0, 0, 0);
  return fire;
}

/**
 * Schedule (or re-schedule) local reminders for a user's active subs.
 *
 * Two kinds:
 *
 * *Renewal* — one notification, `reminder_days_before` days ahead of the charge.
 *
 * *Trial ending* — up to three, at 7 / 2 / 0 days before the trial converts,
 * because a single reminder is exactly what people miss and being charged for a
 * trial you meant to cancel is the most annoying way this app can fail you.
 *
 * Everything is cleared and rebuilt on each call, so identifiers must be unique
 * per notification, not per subscription — hence the day suffix on trial ones.
 *
 * Silently no-ops when permission is not granted.
 *
 * Expensive, and deliberately guarded. Each notification is a separate awaited
 * call across the native bridge, so a dozen subscriptions is upwards of twenty
 * round trips — enough to visibly stall the dashboard if it runs while the
 * screen is still painting. `signatureOf` below is what stops it running when
 * nothing that affects a reminder has actually changed, which is the common
 * case: every pull-to-refresh hands back a new array of identical rows.
 */
/**
 * Where each subscription's renewal has actually got to.
 *
 * `next_renewal` is where the renewal was last *written*, and it only moves when
 * somebody taps Keep or the scan reconciles it. For anyone who does not open the
 * app every cycle it drifts into the past — and a date in the past sits before
 * every reminder window, so the scheduling loop below skipped it and no
 * notification was ever created.
 *
 * That failure was invisible from inside the app. The dashboard rolls the date
 * forward for display, so the reminder list looked right; only the notification,
 * the part that actually reaches the user, was missing. And it failed hardest
 * for exactly the people the feature exists for: the ones not opening the app.
 *
 * The same rolled date has to feed the signature, or the cache defeats the fix.
 * Keying on the stored date means a subscription whose reminder has already
 * fired produces an unchanged signature forever, so the next cycle is never
 * scheduled — one reminder, ever, and then silence.
 */
function withCurrentRenewal(subs: Subscription[]): { sub: Subscription; renewal: string }[] {
  const today = todayISO();
  return subs
    .filter((s) => s.status === 'active')
    .map((s) => ({
      sub: s,
      renewal: currentRenewal(s.next_renewal, s.billing_cycle, today, s.anchor_day),
    }));
}

function signatureOf(rolled: { sub: Subscription; renewal: string }[]): string {
  return rolled
    .map(({ sub: s, renewal }) =>
      // Only the fields a scheduled reminder is built from. A change to notes or
      // brand colour must not cost twenty bridge calls.
      [s.id, renewal, s.reminder_days_before ?? 3, s.is_trial ? 1 : 0, s.trial_ends ?? '',
        s.amount, s.currency, s.name].join('~'),
    )
    .sort()
    .join('|');
}

let lastSignature: string | null = null;

/** Forces the next call to run even if nothing changed. */
export function invalidateReminderCache(): void {
  lastSignature = null;
}

/**
 * Serialises reschedules, because this function is destructive before it is
 * constructive.
 *
 * It cancels every reminder it owns and then rebuilds them, so two runs
 * overlapping is not two harmless duplicates — the second cancels what the
 * first has just scheduled, and whichever finishes last wins. If that is the
 * older one, the user's reminders are built from a subscription list that has
 * already been replaced.
 *
 * `lastSignature` does not prevent it: it is deliberately set only after a
 * clean pass, so a run that is still in flight has not recorded anything for
 * the next one to match against.
 *
 * The dashboard makes this reachable. Its effect defers the work through
 * InteractionManager and re-runs whenever `subs` changes, so a pull-to-refresh
 * landing during that window starts a second run over the first.
 *
 * Chained rather than dropped, so the newest list is always the one that ends
 * up scheduled.
 */
let inFlight: Promise<unknown> = Promise.resolve();

export async function rescheduleReminders(subs: Subscription[]): Promise<number> {
  const run = inFlight.then(
    () => scheduleNow(subs),
    () => scheduleNow(subs),
  );
  // Swallowed on this handle only: the caller still receives the real promise,
  // but a rejection here must not poison every later reschedule in the chain.
  inFlight = run.catch(() => 0);
  return run;
}

async function scheduleNow(subs: Subscription[]): Promise<number> {
  const { state } = await getNotifPermission();
  if (state !== 'granted') return 0;

  const rolled = withCurrentRenewal(subs);
  const signature = signatureOf(rolled);
  if (signature === lastSignature) return 0;

  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      existing
        .filter((n) => (n.identifier || '').startsWith(LOCAL_ID_PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );

    const now = new Date();
    let scheduled = 0;

    for (const { sub: s, renewal } of rolled) {
      const money = fmtMoney(s.amount, s.currency);

      // --- trial conversion ------------------------------------------------
      const left = trialDaysLeft(s, now);
      const ends = parseISODate(s.trial_ends);
      if (left !== null && left >= 0 && ends) {
        for (const daysAhead of TRIAL_WARNING_DAYS) {
          const fireDate = at9am(subDays(ends, daysAhead));
          if (!isAfter(fireDate, now)) continue;

          await Notifications.scheduleNotificationAsync({
            identifier: `${LOCAL_ID_PREFIX}trial-${s.id}-${daysAhead}`,
            content: {
              title:
                daysAhead === 0
                  ? `${s.name} trial ends today`
                  : `${s.name} trial ends in ${daysAhead} day${daysAhead === 1 ? '' : 's'}`,
              body: `You'll start paying ${money} unless you cancel.`,
              data: { subId: s.id, kind: 'trial-ending' },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: fireDate,
            } as any,
          });
          scheduled += 1;
        }

        // No renewal reminder on top — the trial warnings cover this period,
        // and two notifications about the same money is nagging.
        continue;
      }

      // --- ordinary renewal ------------------------------------------------
      // The rolled date, not the stored one. See withCurrentRenewal.
      const renew = parseISODate(renewal);
      if (!renew) continue;
      const daysBefore = s.reminder_days_before ?? 3;
      const fireDate = at9am(subDays(renew, daysBefore));
      if (!isAfter(fireDate, now)) continue;

      await Notifications.scheduleNotificationAsync({
        identifier: `${LOCAL_ID_PREFIX}${s.id}`,
        content: {
          title: `${s.name} charges in ${daysBefore} day${daysBefore === 1 ? '' : 's'}`,
          body: `You're about to be charged ${money}. Keep or cancel?`,
          data: { subId: s.id, kind: 'renewal-reminder' },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireDate } as any,
      });
      scheduled += 1;
    }

    // Only after a clean pass. Recording it earlier would mean a failure
    // half-way through is never retried, leaving reminders silently missing.
    lastSignature = signature;
    return scheduled;
  } catch {
    lastSignature = null;
    return 0;
  }
}
