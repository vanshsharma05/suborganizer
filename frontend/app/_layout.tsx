import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/src/auth-context';
import { LedgerProvider } from '@/src/ledger';
import { LockProvider } from '@/src/lock';
import { PopupProvider } from '@/src/popup';
import { PurchaseProvider } from '@/src/purchases';
import { returnGmailAccess } from '@/src/session-data';
import { Splash } from '@/src/splash';
import { ThemeProvider, useTheme } from '@/src/theme';

// The phone's launch screen stays up until ours, drawn the same, is behind it.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
    void returnGmailAccess();
  }, []);

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <LedgerProvider>
              <PurchaseProvider>
                <LockProvider>
                  <PopupProvider>
                    <Screens />
                  </PopupProvider>
                </LockProvider>
              </PurchaseProvider>
            </LedgerProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Off-screen tabs are not frozen. A frozen screen misses changes to shared
 * data, so Home came back showing a total from before the last payment.
 */
function Screens() {
  const { user, loading } = useAuth();
  const { dark, color } = useTheme();
  const [opened, setOpened] = useState(false);
  const open = useCallback(() => setOpened(true), []);

  return (
    <View style={[styles.fill, { backgroundColor: color.page }]}>
      <StatusBar style={!opened || dark ? 'light' : 'dark'} />
      {!loading && (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: color.page },
            animation: Platform.OS === 'android' ? 'slide_from_right' : 'default',
          }}
        >
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Protected guard={user !== null}>
            <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
            <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="add" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="income" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="lend" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="move" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="quick" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="split" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="subscription/[id]" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="savings" />
            <Stack.Screen name="budgets" />
            <Stack.Screen name="spends" />
            <Stack.Screen name="wallet" />
            <Stack.Screen name="card/[id]" />
            <Stack.Screen name="ahead" />
            <Stack.Screen name="history" />
            <Stack.Screen name="money-in" />
            <Stack.Screen name="person/[name]" />
            <Stack.Screen name="profile" />
          </Stack.Protected>
          <Stack.Protected guard={user === null}>
            <Stack.Screen name="auth" options={{ animation: 'fade' }} />
          </Stack.Protected>
        </Stack>
      )}
      {!opened && <Splash ready={!loading} onDone={open} />}
    </View>
  );
}

/**
 * Shown when a screen fails to draw. Built from plain parts and fixed colours,
 * because anything shared could be the thing that broke.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={styles.crash}>
      <Text style={styles.crashTitle}>This screen did not open</Text>
      <Text style={styles.crashBody}>Everything you have written down is saved.</Text>
      {__DEV__ && <Text style={styles.crashBody}>{error.message}</Text>}
      <Pressable onPress={retry} style={styles.crashButton} accessibilityRole="button">
        <Text style={styles.crashLabel}>Try again</Text>
      </Pressable>
      <Text style={styles.crashBody}>If it keeps happening, email taskteamprosupport@gmail.com</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  crash: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32,
    backgroundColor: '#F4F3F8',
  },
  crashTitle: { fontSize: 24, fontWeight: '700', color: '#0F0E14', textAlign: 'center' },
  crashBody: { fontSize: 16, lineHeight: 23, color: '#494656', textAlign: 'center' },
  crashButton: {
    minHeight: 54, paddingHorizontal: 32, borderRadius: 27, justifyContent: 'center',
    backgroundColor: '#0F0E14',
  },
  crashLabel: { fontSize: 17, fontWeight: '600', color: '#FFFFFF' },
});
