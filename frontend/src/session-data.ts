/**
 * What this phone remembers, and what it forgets when someone signs out.
 *
 * Every stored key is in one of the two lists. A key in neither was added
 * without deciding, and the test beside this file fails until someone does.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

/** Belongs to the person who signed in. */
export const PURGED_ON_SIGN_OUT = [
  /** Everything they have written down. */
  'ledger.snapshot.v2',
  /** Which subscriptions they said they no longer use. */
  'usage.answers.v1',
  /** Savings tips they hid. */
  'savings.dismissed.v1',
  /** They asked for a fingerprint to open the app. */
  'app.lock.v1',
  /** They answered the questions at the start. */
  'welcome.done.v1',
  /** Their Pro access. The store still knows; this copy must not outlive them. */
  'billing.sub.v1',
  'billing.devSub.v1',
] as const;

/** Belongs to the phone, and says nothing about anyone. */
export const KEPT_ON_SIGN_OUT = [
  /** A public exchange rate. */
  'fx.usdinr.v1',
  /** Light or dark. */
  'theme.choice.v1',
  /** The free PDF has been used. Signing out must not hand out another. */
  'pdf.free.v1',
] as const;

/** Never throws: someone who signs out is signed out whatever storage does. */
export async function purgeSessionData(): Promise<void> {
  await AsyncStorage.multiRemove([...PURGED_ON_SIGN_OUT]).catch(() => {});
}

const OLD_GMAIL_KEYS = ['gmail.mailboxes.v1', 'gmail.connection.v1'];

/**
 * Gives back the Gmail access that versions before 2.0 asked for.
 *
 * The app no longer reads mail, so a permission to do so must not be left
 * behind on the phone or in anyone's Google account. With no signal it is kept
 * and tried again next time, because forgetting it first would leave it live.
 */
export async function returnGmailAccess(): Promise<void> {
  try {
    for (const [key, raw] of await AsyncStorage.multiGet(OLD_GMAIL_KEYS)) {
      if (!raw) continue;
      const grants = [JSON.parse(raw)].flat() as { refreshToken?: string; accessToken?: string }[];
      for (const { refreshToken, accessToken } of grants) {
        const token = refreshToken ?? accessToken;
        if (!token) continue;
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `token=${encodeURIComponent(token)}`,
        });
      }
      await AsyncStorage.removeItem(key);
    }
  } catch {
    // No signal. The next launch tries again.
  }
}
