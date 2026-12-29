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
import Svg, { Circle, Path } from 'react-native-svg';
import { categoryOf, type CategoryId } from './categories';
import { Press } from './motion';
import { Text } from './text';
import { motion, themed, useTheme } from './theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

// -------------------------------------------------------------------- ring --

/** How thick the ring is, and how much a chosen segment grows on each side. */
const BAND = 40;
const SWELL = 5;
/** Between two segments. */
const GAP = 5;
/** How round their corners are. */
const CORNER = 7;
/** The least of the ring anything takes, so ₹20 of chai can still be seen and tapped. */
const LEAST = 0.026;

type Arc = { id: CategoryId; start: number; share: number };

/** Largest first from the top, in the order of the list below it. */
function arcsOf(slices: readonly { key: CategoryId; amount: number }[]): Arc[] {
  const total = slices.reduce((n, s) => n + s.amount, 0);
  const shares = slices
    .filter((s) => s.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((s) => ({ id: s.key, share: Math.max(LEAST, s.amount / total) }));
  // What the small ones were given comes off everyone alike.
  const all = shares.reduce((n, s) => n + s.share, 0);
  let start = 0;
  return shares.map(({ id, share }) => {
    const arc = { id, start, share: share / all };
    start += arc.share;
    return arc;
  });
}

/**
 * A piece of the ring, drawn smaller than it looks: a thick outline in the same
 * colour, with round joins, fills it out and rounds its corners.
 */
function piece(from: number, to: number, middle: number, outer: number): string {
  'worklet';
  const inner = outer - BAND + CORNER;
  const edge = outer - CORNER;
  const point = (r: number, turn: number): string => {
    const angle = (turn - 0.25) * 2 * Math.PI;
    return `${(middle + r * Math.cos(angle)).toFixed(2)} ${(middle + r * Math.sin(angle)).toFixed(2)}`;
  };
  // The same distance from the next segment at both edges, so the gap is even.
  const inset = (r: number): number => Math.min((to - from) / 2, (CORNER + GAP / 2) / (2 * Math.PI * r));
  const [a, b] = [inset(edge), inset(inner)];
  const wide = (cut: number): number => (to - from - 2 * cut > 0.5 ? 1 : 0);
  return `M${point(edge, from + a)}A${edge} ${edge} 0 ${wide(a)} 1 ${point(edge, to - a)}L${point(inner, to - b)}A${inner} ${inner} 0 ${wide(b)} 0 ${point(inner, from + b)}Z`;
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
  const drawn = useSharedValue(0);
  const arcs = arcsOf(slices);
  const shape = arcs.map((a) => `${a.id}${a.share.toFixed(3)}`).join();
  const outer = size / 2 - SWELL;

  useEffect(() => {
    drawn.value = 0;
    drawn.value = withTiming(1, { duration: motion.draw, easing: Easing.inOut(Easing.cubic) });
  }, [shape, drawn]);

  const pick = (e: GestureResponderEvent): void => {
    const x = e.nativeEvent.locationX - size / 2;
    const y = e.nativeEvent.locationY - size / 2;
    const away = Math.hypot(x, y);
    if (away < outer - BAND - 10 || away > outer + 14) return onSelect(null);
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
          {arcs.map((arc) => (
            <Segment
              key={arc.id}
              arc={arc}
              only={arcs.length === 1}
              middle={size / 2}
              outer={outer}
              drawn={drawn}
              state={selected === null ? 'rest' : selected === arc.id ? 'on' : 'off'}
            />
          ))}
        </Svg>
      </View>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.middle, { padding: BAND + SWELL + 10 }]}>
        {children}
      </View>
    </Pressable>
  );
}

/** One category. It grows out from its start when the ring draws itself. */
function Segment({ arc: { id, start, share }, only, middle, outer, drawn, state }: {
  arc: Arc;
  only: boolean;
  middle: number;
  outer: number;
  drawn: SharedValue<number>;
  state: 'rest' | 'on' | 'off';
}) {
  const { dark } = useTheme();
  const category = categoryOf(id);
  const fill = dark ? category.dark : category.light;
  const swell = useSharedValue(0);
  const strength = useSharedValue(1);

  useEffect(() => {
    swell.value = withSpring(state === 'on' ? SWELL * 2 : 0, motion.press);
    strength.value = withTiming(state === 'off' ? 0.28 : 1, { duration: 180 });
  }, [state, swell, strength]);

  const props = useAnimatedProps(() => {
    // The sweep passes over each segment in turn.
    const shown = Math.min(1, Math.max(0, (drawn.value - start) / share));
    return {
      d: piece(start, start + share * shown, middle, outer),
      strokeWidth: CORNER * 2 + swell.value,
      opacity: shown === 0 ? 0 : strength.value,
    };
  });
  const whole = useAnimatedProps(() => ({
    strokeWidth: BAND + swell.value,
    opacity: drawn.value,
  }));

  // An arc cannot join up with itself.
  if (only) return <AnimatedCircle cx={middle} cy={middle} r={outer - BAND / 2} stroke={fill} fill="none" animatedProps={whole} />;
  return <AnimatedPath fill={fill} stroke={fill} strokeLinejoin="round" animatedProps={props} />;
}

// -------------------------------------------------------------------- bars --

const BARS_HEIGHT = 150;

/** One bar for each month, on a panel. Tapping one opens that month. */
export function MonthBars({ months, selected, onSelect, money, label }: {
  months: readonly { month: string; amount: number }[];
  selected: string;
  onSelect: (month: string) => void;
  money: (amount: number) => string;
  /** The short name under a bar. */
  label: (month: string) => string;
}) {
  const s = useStyles();
  const { color } = useTheme();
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
            scale={0.96}
            role="tab"
            selected={on}
            label={`${name}, ${money(amount)}`}
            style={s.column}
            testID={`bar-${month}`}
          >
            <View style={s.track}>
              <Bar share={amount / top} on={on} order={i} height={BARS_HEIGHT} round={tight ? 9 : 16} colors={[color.panelBar, color.onPanel]} />
            </View>
            <Text kind="label" tone="onPanel" style={!on && s.quiet} center numberOfLines={1} maxFontSizeMultiplier={1.1}>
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
  const { color } = useTheme();
  const top = Math.max(1, ...amounts);
  return (
    <View style={s.mini}>
      {amounts.map((amount, i) => (
        <View key={i} style={s.miniColumn}>
          <Bar share={amount / top} on={i === amounts.length - 1} order={i} height={48} round={6} colors={[color.tint, color.orange]} />
        </View>
      ))}
    </View>
  );
}

function Bar({ share, on, order, height, round, colors }: {
  share: number;
  on: boolean;
  order: number;
  height: number;
  round: number;
  /** At rest, and when chosen. */
  colors: [string, string];
}) {
  const [rest, chosen] = colors;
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
    backgroundColor: interpolateColor(lit.value, [0, 1], [rest, chosen]),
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
  quiet: { opacity: 0.72 },
  mini: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 50 },
  miniColumn: { flex: 1 },
  line: { height: 8, borderRadius: 4, backgroundColor: t.color.sunken, overflow: 'hidden' },
  lineFill: { height: 8, borderRadius: 4 },
}));
