/**
 * Touch feedback and movement.
 *
 * Everything animates on the UI thread and nothing sets React state per frame,
 * so a busy screen never makes a movement stutter. Reanimated follows the
 * phone's "reduce motion" setting for every animation here by default.
 */

import * as Haptics from 'expo-haptics';
import React, { useEffect } from 'react';
import {
  Pressable, StyleSheet, TextInput, View, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import Animated, {
  Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';
import { symbolFor } from './currency';
import { FONT } from './text';
import { motion, radius, useTheme } from './theme';

const AnimatedInput = Animated.createAnimatedComponent(TextInput);

/** A small vibration. Never throws: some phones have no motor. */
export function buzz(kind: 'select' | 'press' | 'success'): void {
  const run =
    kind === 'select' ? Haptics.selectionAsync()
    : kind === 'press' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  run.catch(() => {});
}

/** Style properties that place an element in its parent rather than draw it. */
const PLACEMENT = [
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'width', 'minWidth', 'maxWidth',
  'position', 'top', 'right', 'bottom', 'left', 'zIndex', 'margin', 'marginTop', 'marginRight',
  'marginBottom', 'marginLeft', 'marginHorizontal', 'marginVertical',
] as const;

/**
 * Anything that can be tapped. It shrinks slightly under the finger.
 *
 * Placement styles go on the outside and the rest on the part that shrinks, so
 * it lays out exactly like a View with the same style.
 */
export function Press({
  onPress, children, style, scale = 0.97, haptic, disabled, hitSlop, label, role = 'button',
  selected, expanded, testID,
}: {
  onPress?: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  scale?: number;
  /** Only for taps that commit to something. A phone that always buzzes says nothing. */
  haptic?: 'select' | 'press';
  disabled?: boolean;
  hitSlop?: number;
  /** Read aloud by a screen reader. Needed when there is no text inside. */
  label?: string;
  role?: 'button' | 'tab' | 'radio' | 'switch' | 'link';
  selected?: boolean;
  expanded?: boolean;
  testID?: string;
}) {
  const pressed = useSharedValue(0);
  const shrink = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * (1 - scale) }],
  }));

  const drawn = { ...StyleSheet.flatten(style) } as Record<string, unknown>;
  const placed: Record<string, unknown> = {};
  for (const key of PLACEMENT) {
    if (key in drawn) {
      placed[key] = drawn[key];
      delete drawn[key];
    }
  }

  return (
    <Pressable
      style={placed as ViewStyle}
      onPressIn={() => {
        if (haptic) buzz(haptic);
        pressed.value = withSpring(1, motion.press);
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, motion.press);
      }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{
        disabled: disabled === true,
        selected: role === 'radio' || role === 'switch' ? undefined : selected,
        checked: role === 'radio' || role === 'switch' ? selected === true : undefined,
        expanded,
      }}
      testID={testID}
    >
      <Animated.View style={[drawn as ViewStyle, shrink, disabled && styles.disabled]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/** Commas where the currency puts them: 12,34,567 in rupees, 1,234,567 in dollars. */
export function groupDigits(value: number, indian: boolean): string {
  'worklet';
  const digits = String(Math.abs(Math.round(value)));
  let head = digits.slice(0, -3);
  let out = digits.slice(-3);
  const step = indian ? 2 : 3;
  while (head) {
    out = `${head.slice(-step)},${out}`;
    head = head.slice(0, -step);
  }
  return value < 0 && out !== '0' ? `-${out}` : out;
}

/** The largest text size, up to `most`, at which an amount fits a width. */
export function fitAmount(text: string, width: number, most: number): number {
  const narrow = (text.match(/[,.\s]/g) ?? []).length;
  // Widths of the bold digits and commas at this spacing, as shares of the text size.
  return Math.min(most, Math.floor(width / ((text.length - narrow) * 0.59 + narrow * 0.25)));
}

/** The main number of a screen, as large as its length allows. */
export function BigAmount({ value, currency, width, most = 82, center, style }: {
  value: number;
  currency: string;
  /** Space there is for it. */
  width: number;
  most?: number;
  center?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const { color } = useTheme();
  const symbol = symbolFor(currency);
  const indian = currency === 'INR';
  const size = fitAmount(`${symbol}${groupDigits(value, indian)}`, width, most);
  return (
    <CountUp
      value={value}
      symbol={symbol}
      indian={indian}
      style={[
        styles.big,
        { color: color.ink, width, fontSize: size, height: size * 1.16, letterSpacing: size * -0.055 },
        center && styles.center,
        style,
      ]}
    />
  );
}

/**
 * An amount that counts to its new value.
 *
 * Drawn in a text field because that is the one native view whose text can
 * change without going through React. It starts from the last amount shown, so
 * adding a payment nudges the total instead of replaying it from zero.
 */
export function CountUp({
  value, symbol, indian, style,
}: {
  value: number;
  symbol: string;
  indian: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.value = withTiming(value, { duration: motion.draw, easing: Easing.out(Easing.poly(4)) });
  }, [value, shown]);

  const props = useAnimatedProps(() => {
    const text = `${symbol}${groupDigits(shown.value, indian)}`;
    return { text, defaultValue: text } as object;
  });

  return (
    <View accessible accessibilityRole="text" accessibilityLabel={`${symbol}${groupDigits(value, indian)}`}>
      <AnimatedInput
        editable={false}
        focusable={false}
        caretHidden
        contextMenuHidden
        pointerEvents="none"
        importantForAccessibility="no"
        underlineColorAndroid="transparent"
        allowFontScaling={false}
        animatedProps={props}
        style={[styles.count, style]}
      />
    </View>
  );
}

/** A grey block in the shape of what is still loading. */
export function Skeleton({ height, width = '100%', round = radius.md, style }: {
  height: number;
  width?: ViewStyle['width'];
  round?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { color } = useTheme();
  const glow = useSharedValue(1);

  useEffect(() => {
    glow.value = withRepeat(withTiming(0.45, { duration: 800 }), -1, true);
  }, [glow]);

  const pulse = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View
      style={[{ height, width, borderRadius: round, backgroundColor: color.sunken }, style, pulse]}
    />
  );
}

const styles = StyleSheet.create({
  disabled: { opacity: 0.45 },
  big: { fontWeight: '800' },
  center: { textAlign: 'center' },
  count: { padding: 0, margin: 0, includeFontPadding: false, fontFamily: FONT },
});
