/**
 * The warm light behind the main numbers, and the small sparks in it.
 *
 * Sparks are plain round views moved on the UI thread by one shared clock, so a
 * dozen of them cost one animation. They drift while a screen is new, then slow
 * to a stop: a screen left open must not keep a phone warm.
 */

import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useId, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withDelay, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { GRADIENTS, radius, useTheme } from './theme';

/** How long sparks drift after a screen opens, and how long they take to stop. */
const DRIFT_FOR = 16_000;
const DRIFT_STOP = 3_000;

const SPARKS = ['#FF7A3D', '#FFFFFF', '#FFB07C', '#8B7CEB'] as const;

/** Lilac turning to orange, with the light coming from below. Fills its parent. */
export function Dawn({ sparks = 0, style }: {
  /** How many drift in it. None by default. */
  sparks?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { dark } = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.clip, style]} pointerEvents="none">
      <LinearGradient colors={GRADIENTS.dawn[dark ? 'dark' : 'light']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <Light color="#FF7A3D" strength={dark ? 0.55 : 0.6} style={styles.sun} />
      {sparks > 0 && <Sparks count={sparks} />}
    </View>
  );
}

/** The panel in the same light that holds the main number of a screen. */
export function Panel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.panel, style]}>
      <Dawn style={styles.round} />
      {children}
    </View>
  );
}

/** A soft round light that fades to nothing at its edge. */
export function Light({ color, strength, style }: { color: string; strength: number; style?: StyleProp<ViewStyle> }) {
  // Two lights on one screen must not share a gradient.
  const id = `light${useId().replace(/\W/g, '')}`;
  return (
    <View style={style} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={color} stopOpacity={strength} />
            <Stop offset="0.55" stopColor={color} stopOpacity={strength * 0.32} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50" cy="50" rx="50" ry="50" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Evenly scattered, and the same every time, so nothing jumps on a redraw. */
const scatter = (i: number, step: number): number => (i * step + 0.13) % 1;

/** Small lights rising slowly through their parent. */
function Sparks({ count }: { count: number }) {
  const still = useReducedMotion();
  const [height, setHeight] = useState(0);
  const clock = useSharedValue(0);
  const pace = useSharedValue(0);
  const { setActive } = useFrameCallback(({ timeSincePreviousFrame }) => {
    // A long gap means the app was away. Carry on from where it was.
    clock.value += (Math.min(timeSincePreviousFrame ?? 0, 50) / 1000) * pace.value;
  }, false);

  useFocusEffect(useCallback(() => {
    if (still) return;
    const stop = (): void => setActive(false);
    setActive(true);
    pace.value = 1;
    pace.value = withDelay(DRIFT_FOR, withTiming(0, { duration: DRIFT_STOP }, (done) => {
      if (done) scheduleOnRN(stop);
    }));
    return stop;
  }, [still, setActive, pace]));

  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && Array.from({ length: count }, (_, i) => <Spark key={i} order={i} height={height} clock={clock} />)}
    </View>
  );
}

function Spark({ order, height, clock }: { order: number; height: number; clock: SharedValue<number> }) {
  const size = 3 + scatter(order, 0.377) * 5;
  const start = scatter(order, 0.618);
  const speed = 0.035 + scatter(order, 0.271) * 0.04;
  const sway = 6 + scatter(order, 0.519) * 12;

  const drift = useAnimatedStyle(() => {
    // From the bottom to the top and round again, unseen at both ends.
    const at = (start + clock.value * speed) % 1;
    return {
      opacity: Math.sin(at * Math.PI) * 0.75,
      transform: [
        { translateY: height * (1 - at) },
        { translateX: Math.sin((at + start) * Math.PI * 4) * sway },
        { scale: 1 - at * 0.45 },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        styles.spark,
        { left: `${4 + scatter(order, 0.754) * 92}%`, width: size, height: size, borderRadius: size / 2, backgroundColor: SPARKS[order % SPARKS.length] },
        drift,
      ]}
    />
  );
}

const BURST = 16;

/** Sparks thrown out from the middle of its parent, once, when it appears. */
export function Burst({ reach = 90, delay = 0 }: { reach?: number; delay?: number }) {
  const out = useSharedValue(0);
  useEffect(() => {
    out.value = withDelay(delay, withTiming(1, { duration: 850, easing: Easing.out(Easing.cubic) }));
  }, [out, delay]);
  return (
    <View style={[StyleSheet.absoluteFill, styles.middle]} pointerEvents="none">
      {Array.from({ length: BURST }, (_, i) => <Shard key={i} order={i} reach={reach} out={out} />)}
    </View>
  );
}

function Shard({ order, reach, out }: { order: number; reach: number; out: SharedValue<number> }) {
  const angle = (order / BURST) * Math.PI * 2 + scatter(order, 0.377) * 0.5;
  const far = reach * (0.6 + scatter(order, 0.618) * 0.4);
  const size = 5 + scatter(order, 0.271) * 5;
  const fly = useAnimatedStyle(() => {
    const at = out.value;
    return {
      opacity: at === 0 ? 0 : 1 - at * at,
      transform: [
        { translateX: Math.cos(angle) * far * at },
        // Falls a little as it slows, as anything thrown does.
        { translateY: Math.sin(angle) * far * at + at * at * 22 },
        { scale: 1 - at * 0.6 },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.shard, { width: size, height: size, borderRadius: size / 2, backgroundColor: SPARKS[order % SPARKS.length] }, fly]}
    />
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  panel: { gap: 6, padding: 20 },
  round: { borderRadius: radius.xl },
  sun: { position: 'absolute', left: '-15%', right: '-15%', bottom: '-55%', height: '110%' },
  spark: { position: 'absolute', top: 0 },
  shard: { position: 'absolute' },
});
