import Ionicons from '@expo/vector-icons/Ionicons';
import * as Notifications from 'expo-notifications';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { BackHandler, InteractionManager, StyleSheet, View } from 'react-native';
import Animated, {
  interpolateColor, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddMenu } from '@/src/add-menu';
import { feel } from '@/src/feel';
import { useLedger } from '@/src/ledger';
import { Press } from '@/src/motion';
import { rescheduleReminders } from '@/src/notifications';
import { FONT } from '@/src/text';
import { GRADIENTS, motion, NAV, themed, useTheme } from '@/src/theme';

const TABS = [
  { name: 'home', label: 'Home', icon: 'home' },
  { name: 'people', label: 'People', icon: 'people' },
  { name: 'subscriptions', label: 'Subs', icon: 'sync' },
  { name: 'reports', label: 'Reports', icon: 'stats-chart' },
] as const;

/**
 * Tabs out of sight are not frozen. A frozen screen misses changes to shared
 * data, so Home came back showing a total from before the last payment.
 */
export default function TabsLayout() {
  useReminders();
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <Bar {...props} />}>
      {TABS.map((t) => <Tabs.Screen key={t.name} name={t.name} />)}
    </Tabs>
  );
}

/** Keeps reminders matching the lists, and opens the right screen from one. */
function useReminders(): void {
  const { subs, loans, pockets, currency, ready } = useLedger();
  const router = useRouter();
  const tapped = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!ready) return;
    // Many calls to the phone, kept clear of anything still moving.
    const task = InteractionManager.runAfterInteractions(() => void rescheduleReminders({ subs, loans, pockets, currency }));
    return () => task.cancel();
  }, [subs, loans, pockets, currency, ready]);

  useEffect(() => {
    const url = tapped?.notification.request.content.data?.url;
    if (typeof url !== 'string') return;
    Notifications.clearLastNotificationResponse();
    // Home is under whatever is open, so that closes instead of a second Home opening.
    if (url === '/home' && router.canDismiss()) router.dismissTo('/home');
    else router.push(url as Href);
  }, [tapped, router]);
}

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Four places, and one big button for the thing people open the app to do. */
function Bar({ state, navigation }: BarProps) {
  const s = useStyles();
  const { color } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const shown = useSharedValue(0);
  const current = state.routes[state.index].name;

  const toggle = useCallback((next: boolean) => {
    if (next) feel('give');
    setOpen(next);
    shown.value = next ? withSpring(1, motion.settle) : withTiming(0, { duration: 180 });
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      toggle(false);
      return true;
    });
    return () => back.remove();
  }, [open, toggle]);

  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${shown.value * 135}deg` }] }));
  const tab = (t: (typeof TABS)[number]) => (
    <Tab
      key={t.name}
      {...t}
      on={t.name === current}
      onPress={() => {
        toggle(false);
        navigation.navigate(t.name);
      }}
    />
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Lists fade out under the bar instead of running into it. */}
      <LinearGradient
        colors={[`${color.page}00`, color.page]}
        style={[s.fade, { height: bottom + NAV.height + NAV.gap * 2 }]}
        pointerEvents="none"
      />
      <AddMenu shown={shown} open={open} bottom={bottom} onClose={() => toggle(false)} />
      <View style={[s.bar, { bottom: bottom + NAV.gap }]} accessibilityRole="tablist">
        {TABS.slice(0, 2).map(tab)}
        <Press
          onPress={() => toggle(!open)}
          scale={0.88}
          expanded={open}
          label={open ? 'Close' : 'Add something'}
          style={s.add}
          testID="tab-add"
        >
          <LinearGradient colors={GRADIENTS.orange} style={s.addGlow} />
          <Animated.View style={turn}><Ionicons name="add" size={32} color={color.onOrange} /></Animated.View>
        </Press>
        {TABS.slice(2).map(tab)}
      </View>
    </View>
  );
}

function Tab({ name, label, icon, on, onPress }: (typeof TABS)[number] & { on: boolean; onPress: () => void }) {
  const s = useStyles();
  const { color } = useTheme();
  const lit = useSharedValue(on ? 1 : 0);
  const hop = useSharedValue(0);

  useEffect(() => {
    lit.value = withTiming(on ? 1 : 0, { duration: 160 });
    if (on) hop.value = withSequence(withTiming(-4, { duration: 90 }), withSpring(0, motion.press));
  }, [on, lit, hop]);

  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }] }));
  const shade = useAnimatedStyle(() => ({
    color: interpolateColor(lit.value, [0, 1], [color.nightMuted, color.onNight]),
  }));

  return (
    <Press
      onPress={onPress}
      scale={0.9}
      role="tab"
      selected={on}
      label={label}
      style={s.tab}
      testID={`tab-${name}`}
    >
      <Animated.View style={lift}>
        <Ionicons name={on ? icon : `${icon}-outline`} size={23} color={on ? color.onNight : color.nightMuted} />
      </Animated.View>
      <Animated.Text style={[s.label, shade]} maxFontSizeMultiplier={1.1}>{label}</Animated.Text>
    </Press>
  );
}

const useStyles = themed((t) => ({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bar: {
    position: 'absolute', left: NAV.gap, right: NAV.gap, height: NAV.height, borderRadius: NAV.height / 2,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8,
    backgroundColor: t.dark ? t.color.nightRaised : t.color.night,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: NAV.height },
  label: { fontFamily: FONT, fontSize: 14, fontWeight: '600' },
  add: {
    width: 56, height: 56, borderRadius: 28, marginHorizontal: 6, alignItems: 'center', justifyContent: 'center',
  },
  addGlow: { ...StyleSheet.absoluteFillObject, borderRadius: 28 },
}));
