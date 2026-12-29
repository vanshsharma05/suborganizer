/**
 * What the round button opens: everything people come to write down, in their
 * own words. It grows out of the bar and folds back into it.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import React from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Press, Shade } from './motion';
import { Text } from './text';
import { GUTTER, NAV, radius, themed, useTheme } from './theme';
import type { Icon } from './ui';

const CHOICES: { label: string; detail: string; icon: Icon; href: Href; id: string }[] = [
  { id: 'got', label: 'I got money', detail: 'Salary, gift, refund', icon: 'arrow-down', href: '/income' },
  { id: 'spent', label: 'I spent', detail: 'Cash, card or UPI', icon: 'arrow-up', href: '/add' },
  { id: 'lent', label: 'I lent', detail: 'A friend owes me', icon: 'person-add', href: '/lend' },
  { id: 'borrowed', label: 'I borrowed', detail: 'I owe a friend', icon: 'person-remove', href: { pathname: '/lend', params: { direction: 'borrowed' } } },
  { id: 'moved', label: 'I moved money', detail: 'ATM, bank, card bill', icon: 'swap-horizontal', href: '/move' },
  { id: 'split', label: 'Split a bill', detail: 'Dinner, cab, a trip', icon: 'git-branch', href: '/split' },
  { id: 'repeats', label: 'It repeats', detail: 'Rent, Netflix, EMI', icon: 'repeat', href: { pathname: '/subscription/[id]', params: { id: 'new' } } },
  { id: 'scan', label: 'Screenshot', detail: 'Read a payment', icon: 'image', href: { pathname: '/quick', params: { scan: '1' } } },
];

/** Two to a row. */
const ROWS = Array.from({ length: CHOICES.length / 2 }, (_, i) => CHOICES.slice(i * 2, i * 2 + 2));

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
  const { color } = useTheme();
  const { height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  /** Where the bar and the gap around it end. */
  const floor = bottom + NAV.height + NAV.gap * 2;
  const go = (href: Href): void => {
    onClose();
    router.push(href);
  };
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
        <Shade onPress={onClose} />
      </Animated.View>
      {/* Large text on a small phone can need more room than there is. */}
      <ScrollView
        style={[s.choices, { bottom: floor, maxHeight: height - top - 8 - floor }]}
        contentContainerStyle={s.list}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <Rising order={ROWS.length} shown={shown}>
          <Press onPress={() => go('/quick')} style={[s.choice, s.type]} label="Type it. Lunch 250 gpay" testID="add-type">
            <View style={[s.icon, s.warm]}><Ionicons name="create" size={22} color={color.onOrange} /></View>
            <View style={s.words}>
              <Text kind="heading">Type it</Text>
              <Text kind="small" tone="muted">“Lunch 250 gpay” is enough</Text>
            </View>
          </Press>
        </Rising>
        {ROWS.map((row, i) => (
          <Rising key={row[0].id} order={ROWS.length - 1 - i} shown={shown}>
            <View style={s.row}>
              {row.map((c) => (
                <Press key={c.id} onPress={() => go(c.href)} style={[s.choice, s.half]} label={`${c.label}. ${c.detail}`} testID={`add-${c.id}`}>
                  <View style={s.icon}><Ionicons name={c.icon} size={20} color={color.onPanel} /></View>
                  <View>
                    <Text kind="strong" fit maxFontSizeMultiplier={1.15}>{c.label}</Text>
                    <Text kind="small" tone="muted" maxFontSizeMultiplier={1.1}>{c.detail}</Text>
                  </View>
                </Press>
              ))}
            </View>
          </Rising>
        ))}
      </ScrollView>
    </View>
  );
}

/** Comes up out of the button. The lowest starts first. */
function Rising({ order, shown, children }: { order: number; shown: SharedValue<number>; children: React.ReactNode }) {
  // The last to start still has to finish by the time the menu is open.
  const start = (order / (ROWS.length + 1)) * 0.4;
  const rise = useAnimatedStyle(() => {
    const at = interpolate(shown.value, [start, start + 0.6], [0, 1], Extrapolation.CLAMP);
    return { opacity: at, transform: [{ translateY: (1 - at) * 46 }, { scale: 0.92 + at * 0.08 }] };
  });
  return <Animated.View style={rise}>{children}</Animated.View>;
}

const useStyles = themed((t) => ({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  shade: { backgroundColor: t.color.scrim },
  choices: { position: 'absolute', left: GUTTER, right: GUTTER },
  list: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  choice: { padding: 14, borderRadius: radius.lg, backgroundColor: t.color.card },
  half: { flex: 1, gap: 8 },
  type: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.panel,
  },
  warm: { width: 46, height: 46, borderRadius: 23, backgroundColor: t.color.orange },
  words: { flex: 1 },
}));
