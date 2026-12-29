/**
 * The first second. It starts identical to the phone's own launch screen, then
 * lifts away like a sheet of paper with the app already waiting underneath.
 */

import React, { useEffect } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Logo } from './logo';
import { radius } from './theme';

/**
 * Matches the launch screen in app.json: same colour, same size of mark. Any
 * larger and Android 12 cuts its corners off, because it shows it in a circle.
 */
const INK = '#0F0E14';
const MARK = 170;

export function Splash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { height } = useWindowDimensions();
  const lift = useSharedValue(0);

  useEffect(() => {
    if (!ready) return;
    lift.value = withDelay(
      260,
      withTiming(1, { duration: 620, easing: Easing.bezier(0.7, 0, 0.2, 1) }, (finished) => {
        if (finished) scheduleOnRN(onDone);
      }),
    );
  }, [ready, onDone, lift]);

  const cover = useAnimatedStyle(() => ({
    transform: [{ translateY: -lift.value * (height + 80) }],
    borderBottomLeftRadius: Math.min(1, lift.value * 6) * radius.xl,
    borderBottomRightRadius: Math.min(1, lift.value * 6) * radius.xl,
  }));
  // The mark lags a little behind the sheet it is printed on.
  const mark = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value * height * 0.3 }] }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.cover, cover]} pointerEvents="none">
      <Animated.View style={mark}>
        <Logo size={MARK} bars="#FFFFFF" />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
});
