/**
 * The frame around "I spent", "I got", "I moved money" and "Split a bill": the
 * amount large on a warm panel, the questions in the middle, and the keys and
 * the save button always in reach.
 */

import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dawn } from './glow';
import { amountText, Keypad } from './keypad';
import { fitAmount } from './motion';
import { Text } from './text';
import { GUTTER, motion, radius, themed } from './theme';
import { Button, Header, Notice } from './ui';

export function AmountForm({ title, right, typed, onType, unit, problem, saveLabel, onSave, busy, children }: {
  title: string;
  right?: React.ReactNode;
  /** The amount as typed so far. */
  typed: string;
  onType: (change: (had: string) => string) => void;
  unit: string;
  problem: string | null;
  saveLabel: string;
  onSave: () => void;
  busy: boolean;
  children: React.ReactNode;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const typing = useKeyboardOpen();
  const text = amountText(typed, unit);

  return (
    <View style={s.page}>
      <View style={s.panel}>
        <Dawn style={s.dawn} />
        <Header title={title} close="close" right={right} />
        <Popping on={typed}>
          <Text
            tone="onPanel"
            center
            numberOfLines={1}
            maxFontSizeMultiplier={1}
            style={[s.amount, { fontSize: fitAmount(text, width - GUTTER * 2, 68) }, !typed && s.empty]}
            testID="amount"
          >
            {text}
          </Text>
        </Popping>
      </View>
      <KeyboardAvoidingView behavior="padding" style={s.fill}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {problem && <Notice text={problem} />}
          {children}
        </ScrollView>
        {/* The phone's own keyboard needs this space while a name is typed. */}
        {!typing && (
          <View style={[s.pad, { paddingBottom: insets.bottom + 12 }]}>
            <Keypad onType={onType} />
            <Button label={saveLabel} onPress={onSave} busy={busy} disabled={!(Number(typed) > 0)} testID="form-save" />
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

/** Nudges its content each time `on` changes, so every key is felt. */
function Popping({ on, children }: { on: string; children: React.ReactNode }) {
  const pop = useSharedValue(1);
  useEffect(() => {
    if (on) pop.value = withSequence(withTiming(1.035, { duration: 60 }), withSpring(1, motion.press));
  }, [on, pop]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: t.color.page },
  panel: {
    paddingBottom: 18, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl,
  },
  dawn: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  amount: { fontWeight: '800', letterSpacing: -3, lineHeight: 80, paddingHorizontal: GUTTER },
  empty: { opacity: 0.45 },
  body: { paddingHorizontal: GUTTER, paddingTop: 18, paddingBottom: 24, gap: 14 },
  pad: { paddingHorizontal: GUTTER, paddingTop: 4, gap: 4, backgroundColor: t.color.page },
}));
