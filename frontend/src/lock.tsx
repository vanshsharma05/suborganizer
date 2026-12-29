/**
 * Asks for a fingerprint, a face or the phone's own code before showing
 * anyone's money. Off until someone turns it on.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useAuth } from './auth-context';
import { Dawn } from './glow';
import { Locked } from './locked';
import { Logo } from './logo';
import { Text } from './text';
import { Button } from './ui';

const KEY = 'app.lock.v1';

/** Away this long, it locks. Reading an OTP and coming back does not. */
const LOCK_AFTER_MS = 30_000;

type LockValue = {
  /** Turned on by its owner. */
  on: boolean;
  /** Turns it on or off, after checking who is asking. False when they could not say. */
  change: (on: boolean) => Promise<boolean>;
};

const Ctx = createContext<LockValue>({ on: false, change: async () => false });

export const useLock = (): LockValue => useContext(Ctx);

/** False on a phone with no screen lock at all, where there is nothing to ask for. */
export async function canLock(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE);
  return level !== LocalAuthentication.SecurityLevel.NONE;
}

async function isOwner(promptMessage: string): Promise<boolean> {
  const { success } = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'Cancel' }).catch(() => ({ success: false }));
  return success;
}

export function LockProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const left = useRef<number | null>(null);
  const asking = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => setOn(v !== null), () => {});
  }, []);

  // The next person to sign in on this phone chooses for themselves.
  const signedIn = user !== null;
  const wasIn = useRef(signedIn);
  useEffect(() => {
    if (wasIn.current && !signedIn) setOn(false);
    wasIn.current = signedIn;
  }, [signedIn]);

  const locked = signedIn && on && !open;

  const unlock = useCallback(async (): Promise<void> => {
    if (asking.current) return;
    asking.current = true;
    // Someone who has since removed their screen lock must still get in.
    if (!(await canLock()) || (await isOwner('Open SubOrganizer'))) setOpen(true);
    asking.current = false;
  }, []);

  useEffect(() => {
    if (locked && AppState.currentState === 'active') void unlock();
  }, [locked, unlock]);

  // Going back would move about in the pages underneath.
  useEffect(() => {
    if (!locked) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => back.remove();
  }, [locked]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background') left.current = Date.now();
      if (state !== 'active' || left.current === null) return;
      if (Date.now() - left.current > LOCK_AFTER_MS) setOpen(false);
      left.current = null;
    });
    return () => listener.remove();
  }, []);

  const change = useCallback(async (next: boolean): Promise<boolean> => {
    if (!(await isOwner(next ? 'Turn on the app lock' : 'Turn off the app lock'))) return false;
    await (next ? AsyncStorage.setItem(KEY, 'on') : AsyncStorage.removeItem(KEY));
    setOpen(true);
    setOn(next);
    return true;
  }, []);

  const value = useMemo(() => ({ on, change }), [on, change]);
  return (
    <Ctx.Provider value={value}>
      <View style={styles.fill} accessibilityElementsHidden={locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}>
        <Locked.Provider value={locked}>{children}</Locked.Provider>
      </View>
      {locked && (
        <Animated.View exiting={FadeOut.duration(220)} style={StyleSheet.absoluteFill} accessibilityViewIsModal>
          <Dawn sparks={10} />
          <View style={styles.middle}>
            <Logo size={72} />
            <Text kind="title" tone="onPanel" center>Locked</Text>
            <Button label="Open it" icon="lock-open" onPress={() => void unlock()} style={styles.button} testID="lock-open" />
          </View>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  button: { alignSelf: 'stretch', maxWidth: 320 },
});
