import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as AuthSession from 'expo-auth-session';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { describeAppleError, greetingName, nameToStore, wasCancelled } from './apple';
import { purgeSessionData } from './session-data';
import { describeError, supabase } from './supabase';
import { disconnectGmail } from './gmail/auth';
import { invalidateReminderCache } from './notifications';
import {
  deriveReminders,
  fetchProfile,
  listPriceChanges,
  listSubscriptions,
  PriceChange,
  ReminderItem,
  setDisplayName,
  Subscription,
  User,
} from './api';

/**
 * The URL scheme this build actually owns.
 *
 * Read from the config rather than hardcoded: the development variant uses
 * `suborganizer-dev` so it can sit on the phone alongside the Play install, and
 * a hardcoded `suborganizer` would send the OAuth redirect to an app this build
 * cannot open.
 */
function appScheme(): string {
  const scheme = Constants.expoConfig?.scheme;
  if (Array.isArray(scheme)) return scheme[0];
  return scheme ?? 'suborganizer';
}

/**
 * Longest the app may sit on its loading spinner before showing the app anyway.
 *
 * A last resort, not the normal path: `loading` is cleared from the auth event
 * itself, which needs no network. This only covers supabase-js stalling inside
 * its own session recovery, where no callback ever arrives and there is nothing
 * to catch. Treating that as "not signed in" at least lands the user on a screen
 * they can act on instead of an indefinite spinner.
 */
const BOOT_TIMEOUT_MS = 12_000;

type AuthCtx = {
  user: User | null;
  loading: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  /**
   * Native Sign in with Apple. Resolves without a session if the user dismissed
   * Apple's sheet, which is not a failure and must not be reported as one.
   */
  signInWithApple: () => Promise<void>;
  /** Emails a recovery link. Resolves whether or not the address has an account. */
  resetPassword: (email: string) => Promise<void>;
  /** Sets a new password for the session a recovery link opened. */
  updatePassword: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  subs: Subscription[];
  refreshSubs: () => Promise<void>;
  /** Why the subscription list could not be loaded, or null. */
  subsError: string | null;
  /** True until the first fetch settles. Distinct from an empty list. */
  subsLoading: boolean;
  reminders: ReminderItem[];
  refreshReminders: () => Promise<void>;
  priceChanges: PriceChange[];
  refreshPriceChanges: () => Promise<void>;
  setPro: (v: boolean) => void;
};

const Ctx = createContext<AuthCtx | null>(null);

/**
 * A usable `User` built from the session alone — no request required.
 *
 * The access token already carries the id, the email and the name we set at
 * signup, which is everything the dashboard needs to render its greeting and
 * everything the router needs to decide where to send someone. Deriving it here
 * is what lets first paint happen without waiting on the network; `fetchProfile`
 * then fills in the stored preferences when it comes back.
 */
function userFromSession(u: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown> | null;
}): User {
  const meta = u.user_metadata ?? {};
  const named = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim().length > 0);

  return {
    id: u.id,
    email: u.email ?? '',
    // greetingName rather than a plain fallback to the local part: an Apple user
    // who chose "Hide My Email" has ten characters of hex there. See apple.ts.
    name: greetingName({ storedName: named, email: u.email }),
    // Deliberately conservative defaults. Both are overwritten by fetchProfile;
    // guessing "pro" from a stale token would unlock paid UI on a cold start.
    is_pro: false,
    primary_currency: 'INR',
  };
}

/**
 * An ID token from the OS account picker, or null to fall back to the browser.
 *
 * Returns the string 'cancelled' when the user dismissed the picker, which is a
 * decision rather than a failure and must not open a browser behind them.
 *
 * Every failure path returns null on purpose. The reasons this can fail —
 * Play Services missing or out of date, an unregistered signing fingerprint, a
 * device with no Google account — are all conditions where the browser flow
 * still works, so none of them is worth showing anybody.
 */
async function nativeGoogleIdToken(): Promise<string | null | 'cancelled'> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!webClientId) return null;

  try {
    GoogleSignin.configure({
      // Android mints its token against the *web* client, not the Android one.
      // The Android client still matters -- it is what the signing fingerprint
      // is registered on -- but it never appears here, which is the single most
      // confusing thing about this API.
      webClientId,
      iosClientId,
    });

    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false });
    const result = await GoogleSignin.signIn();

    if (result.type === 'cancelled') return 'cancelled';
    return result.data?.idToken ?? null;
  } catch (e) {
    // Includes DEVELOPER_ERROR, which is what an unregistered SHA-1 looks like.
    if (__DEV__) console.warn('[auth] native Google unavailable:', e);
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [subsError, setSubsError] = useState<string | null>(null);
  /**
   * True until the first list has come back, however it came back.
   *
   * Three states look identical without this — still loading, loaded and empty,
   * and failed — and only one of them should show "you have no subscriptions".
   * `subsError` already separated the third; this separates the first.
   */
  const [subsLoading, setSubsLoading] = useState(true);
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);

  /** Id whose data is already being pulled, so repeat auth events don't refetch. */
  const hydratedFor = useRef<string | null>(null);

  // Reminders are a pure function of the subscription list, so deriving them
  // keeps the two from ever drifting out of sync.
  const reminders = useMemo(() => deriveReminders(subs), [subs]);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await fetchProfile();
      // Null means Supabase says there is no user. A thrown error means the
      // request failed, which is not the same thing and must not sign anyone
      // out — that is how a patchy connection used to look like a logout.
      if (profile) setUser(profile);
    } catch {
      // Keep whatever the session already told us about this user.
    }
  }, []);

  const refreshSubs = useCallback(async () => {
    try {
      setSubs(await listSubscriptions());
      setSubsError(null);
    } catch (e) {
      // Keep whatever is already on screen, but record why it is stale. An
      // empty list and a failed load look identical otherwise, and for this app
      // "you have no subscriptions" is the more alarming of the two to show
      // someone when it is not true.
      setSubsError(describeError(e, 'Could not load your subscriptions.'));
    } finally {
      // In `finally`, so a failed first load stops claiming to be loading. The
      // error banner takes over from there.
      setSubsLoading(false);
    }
  }, []);

  // Kept for API compatibility with the screens; reminders recompute themselves
  // whenever subs change, so this just re-pulls the source data.
  const refreshReminders = useCallback(async () => {
    await refreshSubs();
  }, [refreshSubs]);

  const refreshPriceChanges = useCallback(async () => {
    try {
      setPriceChanges(await listPriceChanges());
    } catch {
      // Same as subs: a failed pull should not blank what is on screen.
    }
  }, []);

  useEffect(() => {
    let active = true;
    let settled = false;

    /**
     * Clear the loading gate. Both app/index.tsx and app/(tabs)/_layout.tsx
     * render a spinner until this happens, so it must not depend on any request
     * completing — see BOOT_TIMEOUT_MS.
     */
    const settle = (): void => {
      if (!active || settled) return;
      settled = true;
      setLoading(false);
    };

    const watchdog = setTimeout(settle, BOOT_TIMEOUT_MS);

    // Not an async callback, on purpose. supabase-js awaits each subscriber in
    // turn, so anything slow in here delays every later auth event — and it
    // used to hold up first paint for two round trips.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      const sessionUser = session?.user;

      if (!sessionUser) {
        hydratedFor.current = null;
        setUser(null);
        setSubs([]);
        setSubsLoading(true);
        setSubsError(null);
        setPriceChanges([]);
        settle();
        return;
      }

      // Route on the session, which is already in hand. Keep an existing
      // hydrated profile rather than overwriting it with token defaults.
      setUser((prev) => (prev?.id === sessionUser.id ? prev : userFromSession(sessionUser)));
      settle();

      // A refresh every hour delivers TOKEN_REFRESHED with the same user;
      // re-pulling the whole list each time would be pointless traffic.
      if (event === 'TOKEN_REFRESHED' && hydratedFor.current === sessionUser.id) return;
      hydratedFor.current = sessionUser.id;

      // Unawaited: the app is already usable, and these only fill it in.
      void refreshUser();
      void refreshSubs();
      void refreshPriceChanges();
    });

    return () => {
      active = false;
      clearTimeout(watchdog);
      sub.subscription.unsubscribe();
    };
  }, [refreshUser, refreshSubs, refreshPriceChanges]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    // supabase-js returns transport failures in `error` rather than throwing, so
    // a timeout arrives here as the string "Aborted". Translate it, or the login
    // screen tells the user something meaningless about their password.
    if (error) throw new Error(describeError(error, 'Could not sign in.'));
  }, []);

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      // Read by the handle_new_user() trigger to seed profiles.name, and by
      // userFromSession() so the greeting is right before any request lands.
      options: { data: { full_name: name.trim() } },
    });
    if (error) throw new Error(describeError(error, 'Could not create that account.'));

    // With "Confirm email" enabled (the Supabase default) no session comes back
    // until the user clicks the link, so the caller must say so rather than
    // silently appearing to do nothing.
    return { needsConfirmation: !data.session };
  }, []);

  /**
   * Google, natively where possible and through the browser where not.
   *
   * The browser flow below works, and is what shipped, but everything users
   * complain about lives inside it. Google's consent screen names the OAuth
   * redirect host, which is Supabase's — so people are asked to "continue to
   * enygjgbohhpmgwrxclhl.supabase.co", a domain they have never heard of, and
   * then shown an unverified-app warning on top. It is three screens and a
   * scare to sign in.
   *
   * Apple has never had any of this, and the reason is structural rather than
   * anything to do with Apple: `signInWithIdToken` takes a token the OS already
   * holds, so there is no browser, no consent screen and no third party to
   * name. Google supports exactly the same thing.
   *
   * So: ask the OS first, fall back to the browser if it will not answer.
   *
   * The fallback is not defensive padding. Native sign-in on Android checks the
   * app's signing fingerprint against an Android OAuth client, and this app is
   * signed by Play with a key whose SHA-1 may not be registered — the runbook
   * flags it as unverified. If it is missing, the native call fails with
   * DEVELOPER_ERROR and this quietly does what it has always done. Register the
   * fingerprint and native starts working on its own, with no new build.
   */
  const signInWithGoogle = useCallback(async () => {
    const nativeToken = await nativeGoogleIdToken();
    if (nativeToken === 'cancelled') return;

    if (nativeToken) {
      const { error: idError } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: nativeToken,
      });
      if (!idError) return;

      /*
       * Supabase rejected a token Google was happy to mint.
       *
       * That means the token's audience is not in the project's accepted list —
       * a client id added on one side and not the other. Falling through to the
       * browser keeps the user signed in while that is sorted out, rather than
       * turning a configuration mismatch into a locked door.
       */
      if (__DEV__) console.warn('[auth] native Google token refused:', idError.message);
    }

    const redirectTo = AuthSession.makeRedirectUri({
      scheme: appScheme(),
      path: 'auth-callback',
    });

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        // We drive the browser ourselves so the redirect can be captured.
        skipBrowserRedirect: true,
      },
    });
    if (error) throw new Error(describeError(error, 'Google sign-in failed.'));
    if (!data?.url) throw new Error('Google sign-in did not return a URL');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return; // user dismissed the sheet

    // PKCE: the redirect carries a one-time code, which we trade for a session.
    const params = new URL(result.url).searchParams;

    /*
     * Google says why it refused; we used to throw that away.
     *
     * A denied consent, a blocked app or a misconfigured client all come back as
     * `?error=...&error_description=...` with no code, and the old line reported
     * every one of them as "No auth code returned from Google" — which reads
     * like our bug and tells the user nothing they can act on.
     */
    const oauthError = params.get('error_description') ?? params.get('error');
    if (oauthError) throw new Error(oauthError);

    const code = params.get('code');
    if (!code) throw new Error('No auth code returned from Google');

    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw new Error(describeError(exchangeError, 'Google sign-in failed.'));
  }, []);

  /**
   * Sign in with Apple.
   *
   * Native rather than a web redirect, which is what Apple requires on iOS and
   * also what makes it one tap and a Face ID glance. There is no browser here at
   * all: Apple hands back a signed identity token and Supabase verifies it.
   *
   * The nonce is the part worth reading twice. A random value is generated here,
   * its SHA-256 hash goes to Apple, and Apple embeds *the hash* in the token it
   * signs. Supabase is then given the original, hashes it, and checks the two
   * match — which is what stops a token intercepted from one sign-in being
   * replayed into another. Sending the same value to both sides would verify
   * happily and prove nothing.
   */
  const signInWithApple = useCallback(async () => {
    // randomUUID is a v4 UUID: 122 bits of entropy, far past what a one-shot
    // nonce needs, and no encoding decisions to get wrong on the way to Apple.
    const rawNonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      rawNonce,
    );

    let credential: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });
    } catch (e) {
      // Apple's sheet is dismissed by tapping outside it, which people do by
      // accident. Returning quietly leaves them where they were.
      if (wasCancelled(e)) return;
      throw new Error(describeAppleError(e));
    }

    const { identityToken } = credential;
    if (!identityToken) throw new Error('Apple did not return an identity token.');

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: identityToken,
      nonce: rawNonce,
    });
    if (error) throw new Error(describeError(error, 'Apple sign-in failed.'));

    // Apple sends the name on the first authorization and never again, so this
    // is the only moment it can be captured. Unawaited failure is deliberate:
    // the session is already valid, and a name is not worth failing a sign-in
    // over — the greeting falls back to something human either way.
    const stored = data.user?.user_metadata?.full_name;
    const name = nameToStore(
      credential.fullName,
      typeof stored === 'string' ? stored : null,
    );
    if (name) {
      await setDisplayName(name).catch(() => {});
      setUser((u) => (u ? { ...u, name } : u));
    }
  }, []);

  /**
   * Sends the recovery email.
   *
   * Deliberately silent about whether the address exists. Reporting "no account
   * with that email" turns this form into a way to find out who has registered,
   * and the person who genuinely typo'd their own address is helped just as well
   * by an email that never arrives as by a message telling them so.
   *
   * The link lands on `reset-password`, which finishes the exchange. PKCE keeps
   * the verifier on this device, so the reset has to be completed on the phone
   * that asked for it — which is also what stops a forwarded email working.
   */
  const resetPassword = useCallback(async (email: string) => {
    const redirectTo = AuthSession.makeRedirectUri({
      scheme: appScheme(),
      path: 'reset-password',
    });

    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    // A missing account is not reported by Supabase either, so anything arriving
    // here is a transport or configuration failure and is worth surfacing.
    if (error) throw new Error(describeError(error, 'Could not send the reset email.'));
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(describeError(error, 'Could not set that password.'));
  }, []);

  const logout = useCallback(async () => {
    // Drop the Gmail grant too — leaving a token that can read someone's inbox
    // on a signed-out device is not a trade worth making for convenience.
    await disconnectGmail().catch(() => {});
    await supabase.auth.signOut().catch(() => {
      // Already invalid server-side, or offline. The local state below is what
      // decides what the user sees, so a failure here must not strand them
      // signed in on a screen they asked to leave.
    });
    // Their answers, their dismissed findings, and the cached entitlements.
    // The Gmail grant is already gone above — revoked, not just deleted — but
    // none of this was, so on a shared device the next person inherited a
    // usage log they never filled in and unlocks they never bought.
    await purgeSessionData();
    hydratedFor.current = null;
    // The reminder scheduler skips work when the subscription list looks
    // unchanged. That cache is module-level and would otherwise outlive the
    // session, so the next person to sign in on this device could be handed the
    // previous one's reminders.
    invalidateReminderCache();
    setUser(null);
    setSubs([]);
    setSubsError(null);
    setSubsLoading(true);
    setPriceChanges([]);
  }, []);

  const setPro = useCallback((v: boolean) => {
    setUser((u) => (u ? { ...u, is_pro: v } : u));
  }, []);

  /*
   * Memoised, because this object is what every screen in the app subscribes to.
   *
   * It used to be an inline literal, so a new one was built on every render of
   * this provider — and the provider re-renders on every setUser, setSubs,
   * setPriceChanges, setSubsError and setSubsLoading. A context value that
   * changes identity re-renders every consumer whether or not the field they
   * read changed, so applying twenty subscriptions from a Gmail scan re-rendered
   * the entire tree twenty times over, and the `reminders` useMemo above was
   * defeated by the object carrying it.
   *
   * The handlers are useCallback for the same reason: one unstable function in
   * here would undo the memo on its own.
   */
  const value = useMemo(
    () => ({
      user,
      loading,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signInWithApple,
      resetPassword,
      updatePassword,
      logout,
      refreshUser,
      subs,
      refreshSubs,
      subsError,
      subsLoading,
      reminders,
      refreshReminders,
      priceChanges,
      refreshPriceChanges,
      setPro,
    }),
    [
      user, loading, subs, subsError, subsLoading, reminders, priceChanges,
      signInWithEmail, signUpWithEmail, signInWithGoogle, signInWithApple,
      resetPassword, updatePassword, logout, refreshUser, refreshSubs,
      refreshReminders, refreshPriceChanges, setPro,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used within AuthProvider');
  return v;
}

