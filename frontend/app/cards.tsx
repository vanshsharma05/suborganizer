/**
 * Spending by the thing that paid for it.
 *
 * Every issuer shows you its own statement and none of them show the others,
 * so the one number nobody running three cards can get is "which of these is
 * actually costing me the most". This is that number.
 *
 * Subscriptions and one-off spending are counted together on purpose. They are
 * separate tables because they are different kinds of fact; a card does not
 * care about that distinction.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { listExpenses, type Expense } from '@/src/api';
import { useAuth } from '@/src/auth-context';
import { spendByCard, UNKNOWN_CARD, type CardSpend } from '@/src/cards';
import { convertToPrimary, fmtMoney, useExchangeRate } from '@/src/currency';
import { monthlyCostOf } from '@/src/cycles';
import { describePaymentMethod, unpackPaymentMethod } from '@/src/gmail/payment-method';
import { theme } from '@/src/theme';
import { Card, EmptyState, StatusBarScrim } from '@/src/ui';

/** An icon that suggests what kind of instrument this is, without claiming a brand. */
function iconFor(label: string): keyof typeof Ionicons.glyphMap {
  const l = label.toLowerCase();
  if (l === UNKNOWN_CARD.toLowerCase()) return 'help-circle-outline';
  if (/upi|pay|phonepe|bhim|gpay/.test(l)) return 'phone-portrait-outline';
  if (/wallet|paytm|mobikwik|freecharge/.test(l)) return 'wallet-outline';
  return 'card-outline';
}

export default function Cards() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, subs } = useAuth();
  const rate = useExchangeRate();
  const primary = (user?.primary_currency || 'INR').toUpperCase();

  const [rows, setRows] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  const month = useMemo(() => new Date(), []);
  const bounds = useMemo(() => {
    const iso = (d: Date): string => format(d, 'yyyy-MM-dd');
    return {
      from: iso(new Date(month.getFullYear(), month.getMonth(), 1)),
      to: iso(new Date(month.getFullYear(), month.getMonth() + 1, 0)),
    };
  }, [month]);

  const load = useCallback(async () => {
    try {
      setRows(await listExpenses(bounds.from, bounds.to));
    } catch {
      // The screen degrades to subscriptions only, which is still useful.
    } finally {
      setLoading(false);
    }
  }, [bounds.from, bounds.to]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const cards: CardSpend[] = useMemo(() => {
    const charges = [
      ...rows.map((r) => ({
        label: r.payment_method,
        merchant: r.merchant,
        amount: convertToPrimary(r.amount, r.currency, primary, rate),
        kind: 'expense' as const,
      })),
      // Subscriptions contribute their monthly equivalent: a yearly plan on a
      // card is a real cost of holding that card, just not all in one month.
      ...subs
        .filter((sc) => sc.status === 'active')
        .map((sc) => ({
          label: describePaymentMethod(unpackPaymentMethod(sc.payment_method)),
          merchant: sc.name,
          amount: convertToPrimary(monthlyCostOf(sc), sc.currency, primary, rate),
          kind: 'subscription' as const,
        })),
    ];
    return spendByCard(charges);
  }, [rows, subs, primary, rate]);

  const grand = useMemo(() => cards.reduce((sum, c) => sum + c.total, 0), [cards]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <StatusBarScrim />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/dashboard'))}
          style={s.backBtn}
          testID="cards-back"
        >
          <Ionicons name="chevron-back" size={22} color={theme.color.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Cards</Text>
          <Text style={s.subtitle}>{format(month, 'MMMM')} · every way you pay</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={theme.color.inkSoft} />
        ) : cards.length === 0 ? (
          <EmptyState
            icon="card-outline"
            title="Nothing to group yet"
            body="Once expenses are imported or subscriptions carry a payment method, this shows what each card is costing you."
            actionLabel="Go to Expenses"
            onAction={() => router.push('/expenses')}
          />
        ) : (
          <>
            <Card style={{ marginBottom: 16 }}>
              <Text style={s.caption}>Across every card this month</Text>
              <Text style={s.grand}>{fmtMoney(grand, primary)}</Text>
              <Text style={s.caption}>
                {cards.length} payment method{cards.length === 1 ? '' : 's'}
              </Text>
            </Card>

            {cards.map((c) => {
              const share = grand > 0 ? (c.total / grand) * 100 : 0;
              const unknown = c.label === UNKNOWN_CARD;
              return (
                <Card key={c.label} style={{ marginBottom: 10 }}>
                  <View style={s.cardTop}>
                    <View style={[s.icon, unknown && { backgroundColor: theme.color.surfaceSecondary }]}>
                      <Ionicons
                        name={iconFor(c.label)}
                        size={18}
                        color={unknown ? theme.color.inkSoft : theme.color.ink}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.cardLabel, unknown && { color: theme.color.inkSoft }]}>
                        {c.label}
                      </Text>
                      <Text style={s.cardMeta}>
                        {c.count} charge{c.count === 1 ? '' : 's'} · {Math.round(share)}% of the month
                      </Text>
                    </View>
                    <Text style={s.cardTotal}>{fmtMoney(c.total, primary)}</Text>
                  </View>

                  <View style={s.barTrack}>
                    <View style={[s.barFill, { width: `${Math.max(2, share)}%` }]} />
                  </View>

                  <View style={s.splitRow}>
                    <Text style={s.split}>
                      Subscriptions {fmtMoney(c.fromSubscriptions, primary, { compact: true })}
                    </Text>
                    <Text style={s.split}>
                      Spending {fmtMoney(c.fromExpenses, primary, { compact: true })}
                    </Text>
                  </View>

                  {c.topMerchant && (
                    <Text style={s.top}>
                      Biggest: {c.topMerchant.name} ·{' '}
                      {fmtMoney(c.topMerchant.amount, primary, { compact: true })}
                    </Text>
                  )}
                </Card>
              );
            })}

            {cards.some((c) => c.label === UNKNOWN_CARD) && (
              <Text style={s.footnote}>
                &ldquo;{UNKNOWN_CARD}&rdquo; is spending whose payment method could not be read from
                the receipt. It is money you spent, just not money we can attribute to a card.
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingBottom: 12, backgroundColor: theme.color.surface,
  },
  backBtn: { padding: 8, marginLeft: -4 },
  title: { fontSize: 20, fontWeight: '700', color: theme.color.ink },
  subtitle: { fontSize: 12, color: theme.color.inkSoft, marginTop: 1 },

  caption: { fontSize: 12, color: theme.color.inkSoft },
  grand: { fontSize: 32, fontWeight: '800', color: theme.color.ink, marginVertical: 2 },

  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: {
    width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.color.surfaceTertiary,
  },
  cardLabel: { fontSize: 14, fontWeight: '700', color: theme.color.ink },
  cardMeta: { fontSize: 11, color: theme.color.inkSoft, marginTop: 1 },
  cardTotal: { fontSize: 15, fontWeight: '800', color: theme.color.ink },

  barTrack: {
    height: 6, borderRadius: 3, marginTop: 10,
    backgroundColor: theme.color.surfaceTertiary, overflow: 'hidden',
  },
  barFill: { height: 6, borderRadius: 3, backgroundColor: theme.color.brand },

  splitRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  split: { fontSize: 11.5, color: theme.color.inkSoft },
  top: { fontSize: 11.5, color: theme.color.inkSoft, marginTop: 6 },

  footnote: {
    fontSize: 11.5, color: theme.color.inkSoft, lineHeight: 17,
    marginTop: 10, paddingHorizontal: 2,
  },
});
