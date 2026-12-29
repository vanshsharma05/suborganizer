/**
 * What the round button opens: the six things people come to write down, in
 * their own words. It grows out of the bar and folds back into it.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Press } from './motion';
import { Text } from './text';
import { GUTTER, NAV, radius, themed, useTheme } from './theme';
import type { Icon } from './ui';

const CHOICES: { label: string; detail: string; icon: Icon; href: Href; id: string }[] = [
  { id: 'spent', label: 'I spent', detail: 'Cash, card or UPI', icon: 'arrow-up', href: '/add' },
  { id: 'got', label: 'I got money', detail: 'Salary, rent, a gift', icon: 'arrow-down', href: '/income' },
  { id: 'lent', label: 'I lent money', detail: 'A friend owes me', icon: 'person-add', href: '/lend' },
  { id: 'borrowed', label: 'I borrowed', detail: 'I owe a friend', icon: 'person-remove', href: { pathname: '/lend', params: { direction: 'borrowed' } } },
  { id: 'moved', label: 'I moved money', detail: 'ATM, card bill, bank to bank', icon: 'swap-horizontal', href: '/move' },
  { id: 'repeats', label: 'It repeats', detail: 'Netflix, rent, gym, phone', icon: 'repeat', href: { pathname: '/subscription/[id]', params: { id: 'new' } } },
];

export function AddMenu({ shown, open, bottom, onClose }: {
  /** 0 when closed, 1 when open. Shared with the button that turns. */
  shown: SharedValue<number>;
  open: boolean;
  /** The phone's own space below the bar. */
  bottom: number;
  onClose: () => void;
}) {
  const s = useStyles();
  const router = useRouter();
  const shade = useAnimatedStyle(() => ({ opacity: interpolate(shown.value, [0, 1], [0, 1], Extrapolation.CLAMP) }));

  return (
    <View
      style={s.fill}
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'yes' : 'no-hide-descendants'}
      accessibilityViewIsModal={open}
    >
      <Animated.View style={[s.fill, s.shade, shade]}>
        <Pressable style={s.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      </Animated.View>
      <View style={[s.choices, { bottom: bottom + NAV.height + NAV.gap * 2 }]} pointerEvents="box-none">
        {CHOICES.map((c, i) => (
          <Choice
            key={c.id}
            {...c}
            order={CHOICES.length - 1 - i}
            shown={shown}
            onPress={() => {
              onClose();
              router.push(c.href);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function Choice({ id, label, detail, icon, order, shown, onPress }: (typeof CHOICES)[number] & {
  /** The lowest rises first, so the menu seems to come out of the button. */
  order: number;
  shown: SharedValue<number>;
  onPress: () => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  // The last to start still has to finish by the time the menu is open.
  const start = (order / CHOICES.length) * 0.4;
  const rise = useAnimatedStyle(() => {
    const at = interpolate(shown.value, [start, start + 0.6], [0, 1], Extrapolation.CLAMP);
    return { opacity: at, transform: [{ translateY: (1 - at) * 46 }, { scale: 0.92 + at * 0.08 }] };
  });
  return (
    <Animated.View style={rise}>
      <Press onPress={onPress} haptic="press" style={s.choice} label={`${label}. ${detail}`} testID={`add-${id}`}>
        <View style={s.icon}><Ionicons name={icon} size={22} color={color.onPanel} /></View>
        <View style={s.words}>
          <Text kind="heading">{label}</Text>
          <Text kind="small" tone="muted">{detail}</Text>
        </View>
      </Press>
    </Animated.View>
  );
}

const useStyles = themed((t) => ({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  shade: { backgroundColor: t.color.scrim },
  choices: { position: 'absolute', left: GUTTER, right: GUTTER, gap: 8 },
  choice: {
    flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 14,
    borderRadius: radius.lg, backgroundColor: t.color.card,
  },
  icon: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.panel,
  },
  words: { flex: 1 },
}));
