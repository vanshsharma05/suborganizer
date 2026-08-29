/**
 * What happens when someone taps "Cancel it".
 *
 * Before this existed, that button only set `status = 'cancelled'` in our own
 * database. The user saw the word "cancelled", believed it was done, and kept
 * being charged — the app was quietly the cause of exactly the problem it exists
 * to solve. Marking a row is bookkeeping; the merchant is the only party who can
 * actually stop a payment.
 *
 * So the flow is now: show where to cancel, let them go do it, and only then
 * offer to update the record. The two steps are deliberately separate, and the
 * order matters.
 */

import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { SlideInDown } from 'react-native-reanimated';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { theme } from './theme';
import { BrandAvatar } from './ui';
import { cancelGuideFor } from './cancel-guide';
import type { Subscription } from './api';
import { fmtMoney } from './currency';

export function CancelSheet({
  sub,
  onClose,
  onConfirmCancelled,
}: {
  /** Null closes the sheet. */
  sub: Subscription | null;
  onClose: () => void;
  onConfirmCancelled: () => void;
}) {
  // Before the early return: hooks cannot be called conditionally, and this one
  // is why the null check below sits after it rather than first.
  const insets = useSafeAreaInsets();

  if (!sub) return null;

  const guide = cancelGuideFor(sub);

  const open = async () => {
    if (!guide.url) return;
    try {
      await Linking.openURL(guide.url);
    } catch {
      // No browser, or the scheme was refused. The written steps are still on
      // screen, so there is nothing useful to say here.
    }
  };

  /*
   * `statusBarTranslucent` is Android-only and is set on every other sheet in
   * the app — the paywall, the date picker, the usage review, the subscription
   * filter. This one did not have it, so on Android its backdrop stopped at the
   * status bar and left a pale band across the top while every other sheet
   * dimmed the whole screen. Invisible on iOS, which is how it survived.
   */
  return (
    <Modal
      visible
      transparent
      // fade + SlideInDown, matching the paywall, the date picker and the usage
      // review. Modal's own "slide" moves the scrim with the panel, so the
      // screen behind went dim in one motion instead of settling first — the
      // one sheet in the app that arrived differently from the other three.
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={s.backdrop} onPress={onClose} />

      {/*
        The real inset, not a number that happened to be right on one phone.

        This was `paddingBottom: 34` — the home-indicator inset of a notched
        iPhone, hardcoded. Every other sheet in the app uses insets.bottom, and
        34 is wrong everywhere except the device it was measured on: too much on
        a non-notched iPhone, and short of Android's three-button navigation bar
        at roughly 48, which put the buttons underneath it.
      */}
      <Animated.View
        entering={SlideInDown.duration(300)}
        style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}
        testID="cancel-sheet"
      >
        <View style={s.grabber} />

        <View style={s.head}>
          <BrandAvatar sub={sub} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Cancel {sub.name}</Text>
            <Text style={s.sub}>
              {fmtMoney(sub.amount, sub.currency)} · {sub.billing_cycle}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={s.closeBtn} testID="cancel-sheet-close">
            <Ionicons name="close" size={18} color={theme.color.inkSoft} />
          </Pressable>
        </View>

        <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ paddingBottom: 4 }}>
          <View style={s.stepsBox}>
            <Text style={s.stepsLabel}>
              {guide.generic ? 'Where to look' : `How to cancel ${sub.name}`}
            </Text>
            <Text style={s.stepsText}>{guide.steps}</Text>
          </View>

          {guide.url && (
            <Pressable onPress={open} style={s.openBtn} testID="cancel-sheet-open">
              <Ionicons name="open-outline" size={17} color="#FFFFFF" />
              <Text style={s.openText}>
                {guide.generic ? 'Open Google Play subscriptions' : 'Open cancellation page'}
              </Text>
            </Pressable>
          )}
        </ScrollView>

        <View style={s.divider} />

        <Text style={s.confirmHint}>
          Cancelled it with {sub.name}? Update your list so your totals stay honest.
        </Text>

        <Pressable onPress={onConfirmCancelled} style={s.confirmBtn} testID="cancel-sheet-confirm">
          <Ionicons name="checkmark-circle" size={17} color={theme.color.error} />
          <Text style={s.confirmText}>{"I've cancelled — mark it here"}</Text>
        </Pressable>

        <Pressable onPress={onClose} style={s.laterBtn} testID="cancel-sheet-later">
          <Text style={s.laterText}>Not yet</Text>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,28,30,0.45)' },
  sheet: {
    backgroundColor: theme.color.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 10,
  },
  grabber: {
    alignSelf: 'center', width: 40, height: 4, borderRadius: 2,
    backgroundColor: theme.color.surfaceTertiary, marginBottom: 16,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  title: { color: theme.color.ink, fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  sub: { color: theme.color.inkSoft, fontSize: 13, fontWeight: '600', marginTop: 2 },
  closeBtn: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: theme.color.surfaceSecondary,
    alignItems: 'center', justifyContent: 'center',
  },
  stepsBox: {
    backgroundColor: theme.color.surfaceSecondary,
    borderRadius: 16, padding: 16,
    borderLeftWidth: 3, borderLeftColor: theme.color.brandSecondary,
  },
  stepsLabel: {
    color: theme.color.brandSecondary, fontSize: 11, fontWeight: '800',
    letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6,
  },
  stepsText: { color: theme.color.inkSoft, fontSize: 14, lineHeight: 21 },
  openBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: theme.color.ink, borderRadius: theme.radius.pill,
    paddingVertical: 14, marginTop: 14,
  },
  openText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  divider: { height: 1, backgroundColor: theme.color.border, marginVertical: 18 },
  confirmHint: { color: theme.color.inkMuted, fontSize: 12.5, marginBottom: 12, lineHeight: 18 },
  confirmBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: theme.radius.pill, paddingVertical: 14,
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DC262640',
  },
  confirmText: { color: theme.color.error, fontSize: 14, fontWeight: '800' },
  laterBtn: { alignItems: 'center', paddingVertical: 14 },
  laterText: { color: theme.color.inkMuted, fontSize: 13, fontWeight: '700' },
});
