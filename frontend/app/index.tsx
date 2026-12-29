import { Redirect } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAuth } from '@/src/auth-context';
import { isWelcomed } from '@/src/first-run';
import { Dawn } from '@/src/glow';
import { useLedger } from '@/src/ledger';
import { Logo } from '@/src/logo';
import { Text } from '@/src/text';

/** Sends someone new to the questions, and everyone else to their money. */
export default function Index() {
  const { user } = useAuth();
  const { ready, error, subs, expenses, incomes, loans, pockets } = useLedger();
  const [welcomed, setWelcomed] = useState<boolean | null>(null);

  useEffect(() => {
    void isWelcomed().then(setWelcomed);
  }, []);

  if (!user) return <Redirect href="/auth" />;
  if (!ready || welcomed === null) {
    return (
      <View style={styles.page} accessibilityLabel="Loading">
        <Dawn />
        {/* Only seen on a slow connection, the first time on a phone. */}
        <Animated.View entering={FadeIn.delay(500).duration(300)} style={styles.middle}>
          <Logo size={64} />
          <Text kind="strong" tone="onPanel">Opening your wallet</Text>
        </Animated.View>
      </View>
    );
  }
  const empty = [subs, expenses, incomes, loans].every((list) => list.length === 0) && pockets.every((p) => p.now === null);
  // With no answer from the server, an empty wallet may only be an unread one.
  return <Redirect href={empty && !welcomed && !error ? '/welcome' : '/home'} />;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
});
