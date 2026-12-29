/**
 * What is left on each of the days ahead, as a line that steps down with every
 * payment and up with every salary. Slide a finger along it to read a day.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { dayLabel, shortDay } from './labels';
import { useLedger } from './ledger';
import { Text } from './text';
import { motion, radius, themed, useTheme } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const HEIGHT = 190;
/** Room above and below the line, for its own width and the finger's dot. */
const PAD = 12;
const DOT = 16;

type Point = { on: string; left: number };

/** Steps through every day, and how long the line is, for drawing it in. */
function trace(points: readonly Point[], width: number, y: (n: number) => number): { line: string; length: number } {
  const step = width / Math.max(1, points.length - 1);
  let line = `M0,${y(points[0].left)}`;
  let length = 0;
  points.slice(1).forEach((p, i) => {
    line += ` H${(i + 1) * step} V${y(p.left)}`;
    length += step + Math.abs(y(p.left) - y(points[i].left));
  });
  return { line, length };
}

export function AheadChart({ points, summary }: {
  /** One for each day, today first. */
  points: readonly Point[];
  /** The whole chart in one sentence, for a screen reader. */
  summary: string;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const { money, today } = useLedger();
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);

  const { y, zero, line, length } = useMemo(() => {
    const top = Math.max(1, ...points.map((p) => p.left));
    const bottom = Math.min(0, ...points.map((p) => p.left));
    const place = (n: number): number => PAD + ((top - n) / (top - bottom)) * (HEIGHT - PAD * 2);
    return { y: place, zero: place(0), ...trace(points, width, place) };
  }, [points, width]);

  const drawn = useSharedValue(0);
  useEffect(() => {
    if (width === 0) return;
    drawn.value = 0;
    drawn.value = withTiming(1, { duration: motion.draw, easing: Easing.inOut(Easing.cubic) });
  }, [line, width, drawn]);
  const draw = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.value) }));
  const fill = useAnimatedProps(() => ({ fillOpacity: drawn.value }));

  const last = points.length - 1;
  const read = (x: number): void => setAt(Math.round(Math.min(1, Math.max(0, x / width)) * last));
  // Sideways reads the line; up and down still scrolls the page.
  const slide = Gesture.Pan().activeOffsetX([-8, 8]).failOffsetY([-12, 12])
    .onUpdate((e) => scheduleOnRN(read, e.x));
  const tap = Gesture.Tap().onEnd((e) => scheduleOnRN(read, e.x));

  const shown = points[Math.min(at ?? 0, last)];
  const x = useSharedValue(0);
  const dotY = useSharedValue(0);
  const targetX = (Math.min(at ?? 0, last) / Math.max(1, last)) * width;
  const targetY = y(shown.left);
  useEffect(() => {
    x.value = withSpring(targetX, motion.press);
    dotY.value = withSpring(targetY, motion.press);
  }, [targetX, targetY, x, dotY]);
  const dot = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - DOT / 2 }, { translateY: dotY.value - DOT / 2 }] }));
  const rule = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - 0.75 }] }));

  return (
    <View>
      <View style={s.read} accessibilityLiveRegion="polite">
        <Text kind="label" tone="soft">{dayLabel(shown.on, today)}</Text>
        <Text kind="title" tone={shown.left < 0 ? 'bad' : 'ink'} testID="ahead-left">{shown.left < 0 ? `Short ${money(Math.round(-shown.left))}` : money(Math.floor(shown.left))}</Text>
      </View>
      <GestureDetector gesture={Gesture.Race(slide, tap)}>
        <View style={s.chart} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={summary} testID="ahead-chart">
          {width > 0 && (
            <>
              <Svg width={width} height={HEIGHT}>
                <Defs>
                  <LinearGradient id="ahead" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={color.violet} stopOpacity={0.34} />
                    <Stop offset="1" stopColor={color.violet} stopOpacity={0.04} />
                  </LinearGradient>
                </Defs>
                <AnimatedPath d={`${line} V${zero} H0 Z`} fill="url(#ahead)" animatedProps={fill} />
                <Line x1={0} x2={width} y1={zero} y2={zero} stroke={color.line} strokeWidth={1.5} />
                <AnimatedPath
                  d={line}
                  stroke={color.violet}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={[length, length]}
                  fill="none"
                  animatedProps={draw}
                />
              </Svg>
              <Animated.View pointerEvents="none" style={[s.rule, rule]} />
              <Animated.View pointerEvents="none" style={[s.dot, shown.left < 0 && s.dotBad, dot]} />
            </>
          )}
        </View>
      </GestureDetector>
      <View style={s.ends}>
        <Text kind="small" tone="muted">Today</Text>
        <Text kind="small" tone="muted">{shortDay(points[last].on)}</Text>
      </View>
    </View>
  );
}

const useStyles = themed((t) => ({
  read: { marginBottom: 8 },
  chart: { height: HEIGHT },
  rule: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 1.5, backgroundColor: t.color.line },
  dot: {
    position: 'absolute', left: 0, top: 0, width: DOT, height: DOT, borderRadius: radius.pill, borderWidth: 3,
    borderColor: t.color.card, backgroundColor: t.color.orange,
  },
  dotBad: { backgroundColor: t.color.badFill },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
}));
