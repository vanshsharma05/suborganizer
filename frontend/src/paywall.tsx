/**
 * Where money changes hands.
 *
 * One sheet, one pitch, two plans: name the specific thing being bought, show
 * the number it is worth, let them pick a billing period, one button. The
 * version of this that lists nine features and three tiers is the version people
 * close.
 *
 * What the sheet never does:
 *
 *   Invent a price. Everything shown comes from `plans[id].price`, which came
 *   from Play. When the store has not answered yet the button says so and does
 *   nothing, which is better than a confident "₹59" that turns out to be ₹75 at
 *   the till.
 *
 *   Compute a discount. "Save 72%" would have to be derived by parsing two
 *   formatted currency strings, which is a lie waiting for the first user whose
 *   store shows a different currency, a regional price, or a sale. Yearly is
 *   marked as the better value and the two prices are shown next to each other;
 *   the arithmetic is the reader's, and it is not hard arithmetic.
 *
 *   Round up the value. The headline figure is the audit's own total for what is
 *   still locked. If that is ₹240 the sheet says ₹240 and the user decides — the
 *   moment this app oversells a saving is the moment its one asset, being right
 *   about money, is gone.
 *
 * ------------------------------------------------------------- the objection --
 *
 * A subscription tracker charging a subscription is the joke every reviewer
 * makes first, and the honest answer is not to hide from it: this costs less
 * than the thing it finds, or it is not worth keeping. The footnote says so and
 * says where the cancel button is. An app about unwanted recurring charges that
 * makes its own hard to cancel deserves the review it will get.
 *
 * Play also *requires* the price, the billing period, the renewal and the fact
 * that it auto-renews to be disclosed before purchase. That is not decoration —
 * subscriptions get rejected for missing it.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeIn, FadeInDown, SlideInDown } from 'react-native-reanimated';
import type { PlanId } from './entitlements';
import { usePurchases } from './purchases';
import { theme } from './theme';
import { fmtMoney } from './currency';
import { Press } from './motion';

const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'list', text: 'Every finding, with the arithmetic behind it' },
  { icon: 'navigate', text: 'Exactly what to change, and where to click' },
  { icon: 'trending-up', text: 'New findings as prices rise and trials convert' },
];

/** Copy for each base plan. The price itself always comes from the store. */
const PLAN_COPY: Record<PlanId, { title: string; period: string; note?: string }> = {
  yearly: { title: 'Yearly', period: 'a year', note: 'Best value' },
  monthly: { title: 'Monthly', period: 'a month' },
};

/** Yearly first, and selected by default — it is the better deal for both sides. */
const ORDER: PlanId[] = ['yearly', 'monthly'];

export function UpgradeSheet({
  visible,
  onClose,
  /** Money still behind the lock, in the user's primary currency. */
  worth,
  currency,
  onPurchased,
}: {
  visible: boolean;
  onClose: () => void;
  worth?: number;
  currency?: string;
  onPurchased?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { plans, buy, ready, storeAvailable } = usePurchases();
  const [selected, setSelected] = useState<PlanId>('yearly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * Memoised because it is a useEffect dependency below.
   *
   * As a bare `.filter` it was a new array on every render, so the effect that
   * corrects the selected plan ran on every render too. Harmless — the guard
   * inside stops it looping — but it is dead work on the one screen that has to
   * feel immediate, and a dependency that always changes is a dependency array
   * that has stopped meaning anything.
   */
  const available = useMemo(() => ORDER.filter((id) => plans[id]), [plans]);

  // If the default is the one plan Play did not return — a base plan left
  // inactive in the console, most likely — move to whatever did arrive rather
  // than showing a selected row with no price and a dead button.
  useEffect(() => {
    if (available.length > 0 && !plans[selected]) setSelected(available[0]);
  }, [available, plans, selected]);

  const plan = plans[selected];
  const price = plan?.price;

  const purchase = async () => {
    setError(null);
    setBusy(true);
    try {
      const result = await buy(selected);
      if (result.status === 'purchased') {
        onPurchased?.();
        onClose();
      } else if (result.status === 'unavailable' || result.status === 'failed') {
        setError(result.reason);
      }
      // 'cancelled' is the user changing their mind. Saying anything about it
      // turns a shrug into a rejection they have to dismiss.
    } finally {
      setBusy(false);
    }
  };

  const buyable = ready && storeAvailable && Boolean(price);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} testID="paywall-backdrop" />

      <Animated.View
        entering={SlideInDown.duration(320)}
        style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}
      >
        <View style={s.grabber} />

        <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
          <Text style={s.eyebrow}>Unlock the full audit</Text>

          {worth !== undefined && worth > 0 && currency ? (
            <>
              <Text style={s.worth} numberOfLines={1} adjustsFontSizeToFit testID="paywall-worth">
                {fmtMoney(worth, currency)}
              </Text>
              <Text style={s.worthSub}>a year, sitting in findings you cannot read yet</Text>
            </>
          ) : (
            <Text style={s.title}>See every one of them</Text>
          )}

          <View style={s.points}>
            {POINTS.map((p, i) => (
              <Animated.View
                key={p.text}
                entering={FadeInDown.delay(90 + i * 60).duration(360)}
                style={s.point}
              >
                <View style={s.pointIcon}>
                  <Ionicons name={p.icon} size={14} color={theme.color.brandPrimary} />
                </View>
                <Text style={s.pointText}>{p.text}</Text>
              </Animated.View>
            ))}
          </View>

          <View style={s.plans}>
            {available.map((id) => {
              const copy = PLAN_COPY[id];
              const on = id === selected;
              return (
                <Press
                  key={id}
                  onPress={() => setSelected(id)}
                  // The flick a toggle gives, not the thump of a button. Picking
                  // a plan is not the purchase; the buy button below is.
                  haptic="selection"
                  style={[s.plan, on && s.planOn]}
                  // Press does not forward accessibilityRole/State, so the
                  // selected state has to live in the label or a screen reader
                  // reads two identical rows with no way to tell which is on.
                  accessibilityLabel={
                    `${copy.title}, ${plans[id]?.price ?? ''} ${copy.period}${on ? ', selected' : ''}`
                  }
                  testID={`paywall-plan-${id}`}
                >
                  <View style={[s.radio, on && s.radioOn]}>
                    {on && <Ionicons name="checkmark" size={12} color="#FFFFFF" />}
                  </View>

                  <View style={s.planText}>
                    <Text style={s.planTitle}>{copy.title}</Text>
                    <Text style={s.planPeriod}>{plans[id]?.price} {copy.period}</Text>
                  </View>

                  {copy.note && <Text style={s.planBadge}>{copy.note}</Text>}
                </Press>
              );
            })}
          </View>

          {error && (
            <Animated.View entering={FadeIn.duration(240)} style={s.error}>
              <Ionicons name="alert-circle" size={15} color={theme.color.brandDeep} />
              <Text style={s.errorText} testID="paywall-error">{error}</Text>
            </Animated.View>
          )}

          {/* Through Press like every other primary button. This was the last
              bare Pressable in the app, which meant the one tap the whole screen
              exists to earn was the one that did not answer. */}
          <Press
            onPress={purchase}
            disabled={busy || !buyable}
            haptic="medium"
            style={s.buyWrap}
            accessibilityLabel={price ? `Subscribe for ${price}` : 'Subscribe'}
            testID="paywall-buy"
          >
            <LinearGradient
              colors={theme.color.coralGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={s.buy}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={s.buyText}>
                  {!storeAvailable
                    ? 'Subscriptions not available yet'
                    : !ready || !price
                      ? 'Checking price…'
                      : `Subscribe · ${price}`}
                </Text>
              )}
            </LinearGradient>
          </Press>

          {/* Play requires the renewal terms before purchase, and the cancel
              route is the part this particular app cannot be coy about. */}
          <Text style={s.footnote}>
            {price
              ? `${price} ${PLAN_COPY[selected].period}, renewing automatically until you cancel. Cancel anytime in Google Play — it takes about four taps, and we will not make it harder than that.`
              : 'Renews automatically until you cancel. Cancel anytime in Google Play.'}
          </Text>

          <Pressable onPress={onClose} style={s.dismiss} testID="paywall-dismiss">
            <Text style={s.dismissText}>Not now</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(20,16,14,0.55)' },

  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    maxHeight: '88%',
    backgroundColor: theme.color.surface,
    borderTopLeftRadius: 30, borderTopRightRadius: 30,
    paddingHorizontal: 26, paddingTop: 12,
  },
  grabber: {
    alignSelf: 'center', width: 40, height: 4, borderRadius: 2,
    backgroundColor: theme.color.border, marginBottom: 18,
  },

  eyebrow: {
    color: theme.color.brandPrimary, fontSize: 11, fontWeight: '800',
    letterSpacing: 1.2, textTransform: 'uppercase',
  },
  title: {
    color: theme.color.ink, fontSize: 27, fontWeight: '800',
    letterSpacing: -0.9, lineHeight: 33, marginTop: 6,
  },
  worth: {
    color: theme.color.ink, fontSize: 46, fontWeight: '800',
    letterSpacing: -2, marginTop: 4,
  },
  worthSub: { color: theme.color.inkSoft, fontSize: 13.5, lineHeight: 19, marginTop: 2 },

  points: { gap: 12, marginTop: 22 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pointIcon: {
    width: 28, height: 28, borderRadius: 10,
    backgroundColor: theme.color.surfaceSecondary,
    alignItems: 'center', justifyContent: 'center',
  },
  pointText: { flex: 1, color: theme.color.ink, fontSize: 13.5, fontWeight: '600', lineHeight: 19 },

  plans: { gap: 10, marginTop: 22 },
  plan: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1.5, borderColor: theme.color.border,
    borderRadius: 16, paddingVertical: 14, paddingHorizontal: 14,
  },
  planOn: { borderColor: theme.color.brandPrimary, backgroundColor: theme.color.surfaceSecondary },
  radio: {
    width: 20, height: 20, borderRadius: 10,
    borderWidth: 1.5, borderColor: theme.color.border,
    alignItems: 'center', justifyContent: 'center',
  },
  radioOn: { borderColor: theme.color.brandPrimary, backgroundColor: theme.color.brandPrimary },
  planText: { flex: 1 },
  planTitle: { color: theme.color.ink, fontSize: 14.5, fontWeight: '800' },
  planPeriod: { color: theme.color.inkSoft, fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  planBadge: {
    color: theme.color.brandPrimary, fontSize: 10.5, fontWeight: '800',
    letterSpacing: 0.6, textTransform: 'uppercase',
  },

  error: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    backgroundColor: '#FDECE7', borderRadius: 14, padding: 12, marginTop: 18,
  },
  errorText: { flex: 1, color: theme.color.brandDeep, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },

  buyWrap: { marginTop: 18, borderRadius: theme.radius.pill, overflow: 'hidden' },
  buy: { height: 56, alignItems: 'center', justifyContent: 'center' },
  buyText: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800' },

  footnote: {
    color: theme.color.inkMuted, fontSize: 11.5, lineHeight: 17,
    textAlign: 'center', marginTop: 12, paddingHorizontal: 8,
  },
  dismiss: { alignItems: 'center', paddingVertical: 14 },
  dismissText: { color: theme.color.inkSoft, fontSize: 13.5, fontWeight: '700' },
});
