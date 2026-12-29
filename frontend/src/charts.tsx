/**
 * The two report charts. Both draw themselves in on the UI thread, both can be
 * tapped, and both have the same numbers written out beside them, so nothing
 * depends on seeing a colour or hitting a thin shape.
 */

import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  Easing, interpolateColor, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G } from 'react-native-svg';
import { CATEGORIES, type CategoryId } from './categories';
import { buzz, Press } from './motion';
import { Text } from './text';
import { motion, themed, useTheme } from './theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// -------------------------------------------------------------------- ring --

const STROKE = 30;
/** How much a chosen segment grows. */
const SWELL = 8;
const GAP = 3;

type Arc = { id: CategoryId; start: number; share: number };

/** Segments in the fixed category order, so a category never changes neighbours. */
function arcsOf(slices: readonly { key: CategoryId; amount: number }[]): Arc[] {
  const total = slices.reduce((n, s) => n + s.amount, 0);
  if (total <= 0) return [];
  const arcs: Arc[] = [];
  let start = 0;
  for (const c of CATEGORIES) {
    const amount = slices.find((s) => s.key === c.id)?.amount ?? 0;
    if (amount <= 0) continue;
    arcs.push({ id: c.id, start, share: amount / total });
    start += amount / total;
  }
  return arcs;
}

export function Ring({ slices, size, selected, onSelect, summary, children }: {
  slices: readonly { key: CategoryId; amount: number }[];
  size: number;
  selected: CategoryId | null;
  onSelect: (id: CategoryId | null) => void;
  /** The whole chart in one sentence, for a screen reader. */
  summary: string;
  /** Sits in the middle. */
  children: React.ReactNode;
}) {
  const { color } = useTheme();
  const drawn = useSharedValue(0);
  const arcs = arcsOf(slices);
  const shape = arcs.map((a) => `${a.id}${a.share.toFixed(3)}`).join();
  const radius = (size - STROKE - SWELL) / 2;

  useEffect(() => {
    drawn.value = 0;
    drawn.value = withTiming(1, { duration: motion.draw, easing: Easing.inOut(Easing.cubic) });
  }, [shape, drawn]);

  const pick = (e: GestureResponderEvent): void => {
    const x = e.nativeEvent.locationX - size / 2;
    const y = e.nativeEvent.locationY - size / 2;
    const away = Math.hypot(x, y);
    buzz('select');
    if (away < radius - STROKE || away > size / 2 + 12) return onSelect(null);
    const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
    const hit = arcs.find((a) => turn >= a.start && turn < a.start + a.share);
    onSelect(!hit || hit.id === selected ? null : hit.id);
  };

  return (
    <Pressable
      onPress={pick}
      style={{ width: size, height: size }}
      accessibilityRole="image"
      accessibilityLabel={summary}
    >
      <View pointerEvents="none">
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={radius} stroke={color.sunken} strokeWidth={STROKE} fill="none" />
          <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
            {arcs.map((arc) => (
              <Segment
                key={arc.id}
                arc={arc}
                only={arcs.length === 1}
                size={size}
                radius={radius}
                drawn={drawn}
                state={selected === null ? 'rest' : selected === arc.id ? 'on' : 'off'}
              />
            ))}
          </G>
        </Svg>
      </View>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.middle, { padding: STROKE + SWELL + 10 }]}>
        {children}
      </View>
    </Pressable>
  );
}

/** One category. A dash the length of the segment slides out from its start. */
function Segment({ arc, only, size, radius, drawn, state }: {
  arc: Arc;
  only: boolean;
  size: number;
  radius: number;
  drawn: SharedValue<number>;
  state: 'rest' | 'on' | 'off';
}) {
  const { dark } = useTheme();
  const category = CATEGORIES.find((c) => c.id === arc.id)!;
  const around = 2 * Math.PI * radius;
  const length = Math.max(1.5, arc.share * around - (only ? 0 : GAP));
  const width = useSharedValue(STROKE);
  const strength = useSharedValue(1);

  useEffect(() => {
    width.value = withSpring(state === 'on' ? STROKE + SWELL : STROKE, motion.press);
    strength.value = withTiming(state === 'off' ? 0.3 : 1, { duration: 180 });
  }, [state, width, strength]);

  const { start, share } = arc;
  const props = useAnimatedProps(() => {
    // The sweep passes over each segment in turn.
    const shown = Math.min(1, Math.max(0, (drawn.value - start) / share));
    return {
      strokeDashoffset: length * (1 - shown),
      strokeWidth: width.value,
      strokeOpacity: shown === 0 ? 0 : strength.value,
    };
  });

  return (
    <AnimatedCircle
      cx={size / 2}
      cy={size / 2}
      r={radius}
      stroke={dark ? category.dark : category.light}
      fill="none"
      strokeDasharray={[length, around]}
      rotation={start * 360}
      origin={`${size / 2}, ${size / 2}`}
      animatedProps={props}
    />
  );
}

// -------------------------------------------------------------------- bars --

const BARS_HEIGHT = 210;

/** One bar for each month. Tapping one opens that month. */
export function MonthBars({ months, selected, onSelect, money, label }: {
  months: readonly { month: string; amount: number }[];
  selected: string;
  onSelect: (month: string) => void;
  money: (amount: number) => string;
  /** The short name under a bar. */
  label: (month: string) => string;
}) {
  const s = useStyles();
  const top = Math.max(1, ...months.map((m) => m.amount));
  // Twelve names side by side need to be shorter than six.
  const tight = months.length > 7;

  return (
    <View style={[s.bars, tight && s.tight]}>
      {months.map(({ month, amount }, i) => {
        const on = month === selected;
        const name = label(month);
        return (
          <Press
            key={month}
            onPress={() => onSelect(month)}
            haptic="select"
            scale={0.96}
            role="tab"
            selected={on}
            label={`${name}, ${money(amount)}`}
            style={s.column}
            testID={`bar-${month}`}
          >
            <View style={s.track}>
              <Bar share={amount / top} on={on} order={i} height={BARS_HEIGHT} round={tight ? 9 : 16} />
            </View>
            <Text kind="label" tone={on ? 'ink' : 'muted'} center numberOfLines={1} maxFontSizeMultiplier={1.1}>
              {tight ? name.slice(0, 1) : name}
            </Text>
          </Press>
        );
      })}
    </View>
  );
}

/** The shape of the last few months, too small to tap. The last one stands out. */
export function MiniBars({ amounts }: { amounts: readonly number[] }) {
  const s = useStyles();
  const top = Math.max(1, ...amounts);
  return (
    <View style={s.mini}>
      {amounts.map((amount, i) => (
        <View key={i} style={s.miniColumn}>
          <Bar share={amount / top} on={i === amounts.length - 1} order={i} height={48} round={6} />
        </View>
      ))}
    </View>
  );
}

function Bar({ share, on, order, height, round }: {
  share: number;
  on: boolean;
  order: number;
  height: number;
  round: number;
}) {
  const { color } = useTheme();
  const grown = useSharedValue(0);
  const lit = useSharedValue(on ? 1 : 0);

  useEffect(() => {
    grown.value = withDelay(order * 45, withSpring(share, motion.arrive));
  }, [share, order, grown]);
  useEffect(() => {
    lit.value = withTiming(on ? 1 : 0, { duration: 220 });
  }, [on, lit]);

  const look = useAnimatedStyle(() => ({
    height: Math.max(6, Math.max(0, grown.value) * height),
    backgroundColor: interpolateColor(lit.value, [0, 1], [color.tint, color.orange]),
  }));
  return <Animated.View style={[{ width: '100%', borderRadius: round }, look]} />;
}

/** A thin line showing how much of the whole one thing is. */
export function ShareLine({ share, fill }: { share: number; fill: string }) {
  const s = useStyles();
  const width = useSharedValue(0);

  useEffect(() => {
    width.value = withTiming(Math.min(1, Math.max(0, share)), {
      duration: motion.draw, easing: Easing.out(Easing.cubic),
    });
  }, [share, width]);

  const grow = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));
  return (
    <View style={s.line}>
      <Animated.View style={[s.lineFill, { backgroundColor: fill }, grow]} />
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: 'center', justifyContent: 'center' },
});

const useStyles = themed((t) => ({
  bars: { flexDirection: 'row', gap: 10 },
  tight: { gap: 5 },
  column: { flex: 1, gap: 10 },
  // A little taller than the tallest bar, for the spring to overshoot into.
  track: { height: BARS_HEIGHT + 10, justifyContent: 'flex-end' },
  mini: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 50 },
  miniColumn: { flex: 1 },
  line: { height: 8, borderRadius: 4, backgroundColor: t.color.sunken, overflow: 'hidden' },
  lineFill: { height: 8, borderRadius: 4 },
}));
