/** The pieces every screen is built from. */

import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler, ActivityIndicator, KeyboardAvoidingView, Modal, RefreshControl, ScrollView, StyleSheet,
  TextInput, View, type RefreshControlProps, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing, FadeIn, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { categoryOf } from './categories';
import { feel } from './feel';
import { Dawn } from './glow';
import { personKey } from './loans';
import { useLocked } from './locked';
import { Press, Shade } from './motion';
import { serviceNamed } from './services';
import { FONT, MAX_FONT_SCALE, Text } from './text';
import { GRADIENTS, GUTTER, motion, NAV, radius, themed, useTheme } from './theme';

export type Icon = keyof typeof Ionicons.glyphMap;

// ------------------------------------------------------------------ headers --

/**
 * Leaves the screen, or goes home when it was opened from outside the app. Does
 * nothing once the screen has been left, so a slow save cannot close the next one.
 */
export function useClose(): () => void {
  const router = useRouter();
  const screen = useNavigation();
  return () => {
    if (!screen.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace('/home');
  };
}

/**
 * The phone's own back button, while this screen is the one in front. Listens
 * once, so whatever opens over the screen later hears it first. Return false to
 * let it do what it always does.
 */
export function usePhoneBack(onBack: () => boolean): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => latest.current());
    return () => back.remove();
  }, []));
}

/** Pull down to fetch again, for a list that draws its own scroll view. */
export function usePull(onRefresh?: () => Promise<void>): RefreshControlProps {
  const { color } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  return {
    refreshing,
    onRefresh: () => {
      setRefreshing(true);
      void onRefresh?.().finally(() => setRefreshing(false));
    },
    tintColor: color.accent,
    colors: [color.violet],
    progressBackgroundColor: color.card,
  };
}

/** Room to leave at the end of a tab, so the floating bar covers nothing. */
export function useNavSpace(): number {
  const insets = useSafeAreaInsets();
  return NAV.height + NAV.gap * 2 + insets.bottom;
}

/** A page that scrolls, with the same margins as every other page. */
export function Screen({ children, header, hero, footer, tab = false, onRefresh }: {
  children: React.ReactNode;
  /** Stays put while the rest scrolls. A tab has none and starts under the clock. */
  header?: React.ReactNode;
  /** The main number of a tab, in the light that fills its top from edge to edge. */
  hero?: React.ReactNode;
  /** Pinned to the bottom, above the keyboard. */
  footer?: React.ReactNode;
  /** Has the floating bar at the bottom. */
  tab?: boolean;
  onRefresh?: () => Promise<void>;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const navSpace = useNavSpace();
  const pull = usePull(onRefresh);

  return (
    <View style={[s.page, !header && !hero && { paddingTop: insets.top }]}>
      {header}
      <KeyboardAvoidingView behavior="padding" style={s.fill}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: (tab ? navSpace : footer ? 0 : insets.bottom) + 28 }}
          refreshControl={onRefresh && <RefreshControl {...pull} progressViewOffset={hero ? insets.top : 0} />}
        >
          {hero && (
            <View style={[s.hero, { paddingTop: insets.top + 12 }]}>
              <Dawn style={s.heroLight} />
              {hero}
            </View>
          )}
          <View style={s.pageBody}>{children}</View>
        </ScrollView>
        {footer && <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>}
      </KeyboardAvoidingView>
    </View>
  );
}

/** The top of a pushed screen: a way out, a title, room for one action. */
export function Header({ title, close = 'back', onClose, right }: {
  title?: string;
  close?: 'back' | 'close';
  /** Runs instead of leaving, for a form with unsaved changes. */
  onClose?: () => void;
  right?: React.ReactNode;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const leave = useClose();
  return (
    <View style={[s.header, { paddingTop: insets.top + 8 }]}>
      <IconButton
        icon={close === 'back' ? 'chevron-back' : 'close'}
        label={close === 'back' ? 'Back' : 'Close'}
        onPress={onClose ?? leave}
      />
      <Text kind="heading" center style={s.headerTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <View style={s.headerRight}>{right}</View>
    </View>
  );
}

/** The top of a tab. */
export function TabTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.tabTitle}>
      <Text kind="title" fit accessibilityRole="header" style={s.fill}>{title}</Text>
      {right && <View style={s.tabAction}>{right}</View>}
    </View>
  );
}

export function SectionTitle({ title, action, onAction }: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  const s = useStyles();
  return (
    <View style={s.section}>
      <Text kind="heading" accessibilityRole="header" style={s.fill}>{title}</Text>
      {action && (
        <Press onPress={onAction} hitSlop={12}>
          <Text kind="label" tone="accent">{action}</Text>
        </Press>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ buttons --

export function Button({ label, onPress, look = 'filled', icon, busy, disabled, style, testID }: {
  label: string;
  onPress: () => void;
  /** `danger` leads to something red, `bad` does it. `night` is for the dark areas. */
  look?: 'filled' | 'soft' | 'plain' | 'danger' | 'bad' | 'night';
  icon?: Icon;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const [fill, ink] = {
    filled: ['transparent', color.onOrange],
    soft: [color.tint, color.accent],
    plain: ['transparent', color.ink],
    danger: [color.badTint, color.bad],
    bad: [color.badFill, '#FFFFFF'],
    night: [color.nightRaised, color.onNight],
  }[look];

  return (
    <Press
      onPress={onPress}
      disabled={disabled || busy}
      style={[s.button, { backgroundColor: fill }, style]}
      label={label}
      testID={testID}
    >
      {look === 'filled' && <LinearGradient colors={GRADIENTS.orange} style={styles.glow} />}
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={20} color={ink} />}
          <Text kind="strong" fit maxFontSizeMultiplier={1.2} style={[s.shrink, { color: ink }]}>{label}</Text>
        </>
      )}
    </Press>
  );
}

export function IconButton({ icon, label, onPress, tone = 'ink', disabled, quick, testID }: {
  icon: Icon;
  label: string;
  onPress: () => void;
  tone?: 'ink' | 'bad';
  disabled?: boolean;
  /** For stepping through months, where fast taps are meant. */
  quick?: boolean;
  testID?: string;
}) {
  const s = useStyles();
  const { color } = useTheme();
  return (
    <Press onPress={onPress} scale={0.9} label={label} disabled={disabled} quick={quick} style={s.iconButton} testID={testID}>
      <Ionicons name={icon} size={22} color={color[tone]} />
    </Press>
  );
}

/** A pill that can be picked. */
export function Chip({ label, icon, selected = false, onPress, role = 'radio', testID }: {
  label: string;
  icon?: Icon;
  selected?: boolean;
  onPress: () => void;
  role?: 'radio' | 'button';
  testID?: string;
}) {
  const s = useStyles();
  const { color } = useTheme();
  return (
    <Press
      onPress={onPress}
      role={role}
      selected={selected}
      label={label}
      style={[s.chip, selected && s.chipOn]}
      testID={testID}
    >
      {icon && <Ionicons name={icon} size={18} color={selected ? color.onFill : color.soft} />}
      <Text kind="label" tone={selected ? 'onFill' : 'ink'} numberOfLines={1} style={s.shrink}>{label}</Text>
    </Press>
  );
}

/** Two to four choices in a row, with a pill that slides to the chosen one. */
export function Segmented<T extends string>({ options, value, onChange, style }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const s = useStyles();
  const [width, setWidth] = useState(0);
  const found = options.findIndex((o) => o.value === value);
  const at = Math.max(0, found);
  const slot = (width - 8) / options.length;
  const x = useSharedValue(at);

  useEffect(() => {
    x.value = withSpring(at, motion.press);
  }, [at, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * slot }] }));

  return (
    <View style={[s.segments, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && found >= 0 && <Animated.View style={[s.segmentPill, { width: slot }, pill]} />}
      {options.map((o) => (
        <Press
          key={o.value}
          onPress={() => onChange(o.value)}
          role="radio"
          selected={o.value === value}
          label={o.label}
          style={s.segment}
          testID={`segment-${o.value}`}
        >
          <Text kind="label" tone={o.value === value ? 'ink' : 'muted'} fit maxFontSizeMultiplier={1.2}>{o.label}</Text>
        </Press>
      ))}
    </View>
  );
}

export function Toggle({ on, onChange, label }: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  const s = useStyles();
  const x = useSharedValue(on ? 1 : 0);

  useEffect(() => {
    x.value = withSpring(on ? 1 : 0, motion.press);
  }, [on, x]);

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 22 }] }));
  return (
    <Press
      onPress={() => {
        feel('give');
        onChange(!on);
      }}
      role="switch"
      selected={on}
      label={label}
      scale={0.95}
      hitSlop={8}
    >
      <View style={[s.track, on && s.trackOn]}>
        <Animated.View style={[s.knob, knob]} />
      </View>
    </Press>
  );
}

// ------------------------------------------------------------------- content --

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  return <View style={[s.card, style]}>{children}</View>;
}

/** One line of a list: picture, name and detail, something on the right. */
export function Row({ lead, title, detail, detailTone = 'muted', right, action, onPress, last, testID }: {
  lead?: React.ReactNode;
  title: string;
  detail?: string;
  detailTone?: 'muted' | 'accent' | 'good' | 'warn' | 'bad';
  right?: React.ReactNode;
  /** A button of its own at the end of the line, beside what `onPress` opens. */
  action?: React.ReactNode;
  onPress?: () => void;
  /** Leaves out the line underneath. */
  last?: boolean;
  testID?: string;
}) {
  const s = useStyles();
  const line = !last && s.rowLine;
  const body = (
    <View style={[s.row, !action && line]}>
      {lead}
      <View style={s.fill}>
        <Text kind="strong" numberOfLines={2}>{title}</Text>
        {detail !== undefined && (
          <Text kind="small" tone={detailTone} numberOfLines={2}>{detail}</Text>
        )}
      </View>
      {right}
    </View>
  );
  const main = onPress ? <Press onPress={onPress} scale={0.985} style={action ? s.fill : undefined} testID={testID}>{body}</Press> : body;
  return action ? <View style={[s.rowAction, line]}>{main}{action}</View> : main;
}

/** A person's first letter. The same friend always has the same colour. */
export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const { color } = useTheme();
  const looks = [
    [color.violet, '#0F0E14'], [color.panel, color.onPanel], [color.fill, color.onFill], [color.tint, color.accent],
  ] as const;
  const key = personKey(name);
  const [fill, ink] = looks[[...key].reduce((n, c) => n + c.charCodeAt(0), 0) % looks.length];
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill }]}>
      <Text kind="strong" maxFontSizeMultiplier={1} style={{ color: ink, fontSize: size * 0.4, lineHeight: size * 0.5, fontWeight: '700' }}>
        {[...key][0]?.toUpperCase() ?? ''}
      </Text>
    </View>
  );
}

/** The category's icon on a pale circle of its own colour. */
export function CategoryIcon({ category, icon, size = 44 }: { category: string; icon?: Icon; size?: number }) {
  const { dark, color } = useTheme();
  const c = categoryOf(category);
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: dark ? `${c.dark}59` : `${c.light}4D` }]}>
      <Ionicons name={icon ?? c.icon} size={size * 0.48} color={color.ink} />
    </View>
  );
}

/** A brand's logo, or a plain picture of the thing when there is no logo to show. */
export function BrandIcon({ name, domain, category, size = 44 }: {
  name: string;
  domain?: string | null;
  category: string;
  size?: number;
}) {
  const { color } = useTheme();
  // Remembers which domain failed, so a reused row tries again for a new one.
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  if (!domain || failed === domain) return <CategoryIcon category={category} icon={serviceNamed(name)?.icon} size={size} />;
  return (
    <View style={[styles.tile, styles.brand, { width: size, height: size, borderRadius: size / 2, borderColor: color.line }]}>
      {loaded !== domain && (
        // Only a slow connection gets to see the letter.
        <Animated.View entering={FadeIn.delay(500)} style={styles.letter}>
          <Text kind="strong" maxFontSizeMultiplier={1} style={{ color: '#5B5868', fontSize: size * 0.4, lineHeight: size * 0.5 }}>{[...name][0]}</Text>
        </Animated.View>
      )}
      <Image
        source={`https://www.google.com/s2/favicons?domain=${domain}&sz=128`}
        style={{ width: size * 0.54, height: size * 0.54 }}
        contentFit="contain"
        cachePolicy="memory-disk"
        recyclingKey={domain}
        onLoad={() => setLoaded(domain)}
        onError={() => setFailed(domain)}
      />
    </View>
  );
}

export function Empty({ icon, title, body, action, onAction }: {
  icon: Icon;
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={30} color={color.accent} /></View>
      <Text kind="heading" center>{title}</Text>
      <Text tone="soft" center>{body}</Text>
      {action && onAction && <Button label={action} onPress={onAction} style={s.emptyAction} />}
    </View>
  );
}

/** Something that went wrong, said where it matters, with a way to try again. */
export function Notice({ text, tone = 'bad', action, onAction }: {
  text: string;
  tone?: 'bad' | 'warn' | 'good';
  action?: string;
  onAction?: () => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const tint = { bad: color.badTint, warn: color.warnTint, good: color.goodTint }[tone];
  const icon = ({ bad: 'alert-circle', warn: 'time', good: 'checkmark-circle' } as const)[tone];

  useEffect(() => {
    if (tone === 'bad') feel('failed');
  }, [tone, text]);

  return (
    <Animated.View entering={FadeIn.duration(200)} style={[s.notice, { backgroundColor: tint }]} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={20} color={color[tone]} />
      <Text kind="label" tone={tone} style={s.fill}>{text}</Text>
      {action && (
        <Press onPress={onAction} hitSlop={12}>
          <Text kind="label" tone={tone} style={s.underline}>{action}</Text>
        </Press>
      )}
    </Animated.View>
  );
}

// -------------------------------------------------------------------- input --

export function Field({ label, ref, action, ...input }: Omit<TextInputProps, 'style'> & {
  label: string;
  /** A button at the end of the line. */
  action?: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void };
  ref?: React.Ref<TextInput>;
}) {
  const s = useStyles();
  const { color, dark } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[s.field, focused && s.fieldOn]}>
      <Text kind="small" tone="muted">{label}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={color.muted}
        keyboardAppearance={dark ? 'dark' : 'light'}
        selectionColor={color.accent}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[s.input, action && s.beside]}
      />
      {action && (
        <Press onPress={action.onPress} label={action.label} style={s.action}>
          <Ionicons name={action.icon} size={22} color={color.soft} />
        </Press>
      )}
    </View>
  );
}

export function Search({ value, onChange, placeholder, autoFocus }: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const s = useStyles();
  const { color, dark } = useTheme();
  return (
    <View style={s.search}>
      <Ionicons name="search" size={20} color={color.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={color.muted}
        keyboardAppearance={dark ? 'dark' : 'light'}
        selectionColor={color.accent}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        autoCorrect={false}
        autoFocus={autoFocus}
        returnKeyType="search"
        style={[s.input, s.fill]}
      />
      {value !== '' && (
        <Press onPress={() => onChange('')} label="Clear search" hitSlop={12}>
          <Ionicons name="close-circle" size={20} color={color.muted} />
        </Press>
      )}
    </View>
  );
}

// -------------------------------------------------------------------- sheet --

/** Pulled down this far, or flicked this fast, a sheet closes. */
const PULL_TO_CLOSE = 110;
const FLICK_TO_CLOSE = 900;

/** Skips drawing while closed, so a sheet keeps its content on the way out. */
const Held = React.memo(
  function Held({ children }: { open: boolean; children: React.ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => !next.open,
);

/** A panel that slides up from the bottom. Pull it down or tap outside to close. */
export function Sheet({ open, onClose, title, children }: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const locked = useLocked();
  /** Still true while the sheet slides away. */
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  const height = useSharedValue(0);
  const up = useSharedValue(0);
  const pull = useSharedValue(0);

  useEffect(() => {
    if (!mounted) return;
    if (open) {
      // Opened again before it had finished closing.
      if (height.value > 0) {
        up.value = withSpring(1, motion.settle);
        pull.value = withSpring(0, motion.settle);
      }
      return;
    }
    up.value = withTiming(0, { duration: 230, easing: Easing.in(Easing.quad) }, (finished) => {
      if (!finished) return;
      height.value = 0;
      pull.value = 0;
      scheduleOnRN(setMounted, false);
    });
  }, [open, mounted, up, height, pull]);

  const drag = Gesture.Pan()
    .onChange((e) => {
      const before = pull.value;
      pull.value = Math.max(0, before + e.changeY);
      // Felt at the point where letting go closes it.
      if (before <= PULL_TO_CLOSE && pull.value > PULL_TO_CLOSE) scheduleOnRN(feel, 'give');
    })
    .onEnd((e) => {
      if (pull.value > PULL_TO_CLOSE || e.velocityY > FLICK_TO_CLOSE) scheduleOnRN(onClose);
      else pull.value = withSpring(0, motion.settle);
    });

  const panel = useAnimatedStyle(() => ({
    opacity: height.value === 0 ? 0 : 1,
    transform: [{ translateY: (1 - up.value) * height.value + pull.value }],
  }));
  const shade = useAnimatedStyle(() => ({
    opacity: up.value * (1 - pull.value / Math.max(1, height.value)),
  }));

  return (
    <Modal visible={mounted && !locked} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={s.fill}>
        <Animated.View style={[s.scrim, shade]}>
          <Shade onPress={onClose} />
        </Animated.View>
        <KeyboardAvoidingView behavior="padding" style={s.sheetWrap} pointerEvents="box-none">
          <Animated.View
            style={[s.sheet, panel]}
            onLayout={(e) => {
              // Its size is known only now, and the slide starts from there.
              if (height.value === 0) up.value = withSpring(1, motion.settle);
              height.value = e.nativeEvent.layout.height;
            }}
          >
            <Held open={open}>
              <GestureDetector gesture={drag}>
                <View style={s.sheetTop}>
                  <View style={s.handle} />
                  {title && <Text kind="heading" center accessibilityRole="header">{title}</Text>}
                </View>
              </GestureDetector>
              <ScrollView
                bounces={false}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[s.sheetBody, { paddingBottom: insets.bottom + 20 }]}
              >
                {children}
              </ScrollView>
            </Held>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  brand: { backgroundColor: '#FFFFFF', borderWidth: 1 },
  letter: { position: 'absolute' },
  glow: { ...StyleSheet.absoluteFillObject, borderRadius: radius.pill },
});

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  underline: { textDecorationLine: 'underline' },

  page: { flex: 1, backgroundColor: t.color.page },
  hero: { paddingHorizontal: GUTTER, paddingBottom: 20, marginBottom: 6 },
  heroLight: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  pageBody: { paddingHorizontal: GUTTER, paddingTop: 8 },
  footer: { paddingHorizontal: GUTTER, paddingTop: 12, backgroundColor: t.color.page },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingBottom: 8,
  },
  headerTitle: { flex: 1 },
  headerRight: { minWidth: 48, alignItems: 'flex-end' },
  tabTitle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  // The icon, not its larger touch area, lines up with the margin.
  tabAction: { marginRight: -13 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, marginBottom: 12 },

  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 58, paddingHorizontal: 14, borderRadius: radius.pill,
  },
  iconButton: {
    width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 16,
    borderRadius: radius.pill, backgroundColor: t.color.card, maxWidth: '100%',
  },
  chipOn: { backgroundColor: t.color.fill },

  segments: {
    flexDirection: 'row', padding: 4, borderRadius: radius.pill, backgroundColor: t.color.sunken,
  },
  segmentPill: {
    position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: radius.pill,
    backgroundColor: t.dark ? t.color.line : t.color.card,
  },
  segment: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  track: { width: 54, height: 32, borderRadius: 16, padding: 3, backgroundColor: t.color.line },
  trackOn: { backgroundColor: t.color.orange },
  knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF' },

  card: { backgroundColor: t.color.card, borderRadius: radius.lg, padding: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 11 },
  rowAction: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.color.line },

  empty: { alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 16 },
  emptyIcon: {
    width: 72, height: 72, borderRadius: 36, marginBottom: 6, alignItems: 'center',
    justifyContent: 'center', backgroundColor: t.color.tint,
  },
  emptyAction: { marginTop: 12, alignSelf: 'stretch' },
  notice: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md,
  },

  field: {
    minHeight: 64, paddingHorizontal: 16, paddingTop: 9, paddingBottom: 7, justifyContent: 'center',
    borderRadius: radius.md, backgroundColor: t.color.card,
    borderWidth: 1.5, borderColor: t.color.card,
  },
  fieldOn: { borderColor: t.color.accent },
  beside: { paddingRight: 44 },
  action: { position: 'absolute', right: 4, top: 6, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  input: { fontFamily: FONT, fontSize: 17, fontWeight: '500', color: t.color.ink, padding: 0, minHeight: 26 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16,
    borderRadius: radius.pill, backgroundColor: t.color.card,
  },

  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: t.color.scrim },
  sheet: {
    maxHeight: '92%', backgroundColor: t.color.page,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
  },
  sheetTop: { gap: 14, paddingTop: 10, paddingBottom: 14, paddingHorizontal: GUTTER },
  handle: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', backgroundColor: t.color.faint },
  sheetBody: { paddingHorizontal: GUTTER, gap: 16 },
}));
