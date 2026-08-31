/**
 * The ledger: one-off spending, a month at a time.
 *
 * Subscriptions answer "what will keep charging me". This answers "where did
 * the money actually go", which is the question people with credit cards and
 * few subscriptions were left without.
 *
 * A month is the unit rather than a rolling window because that is the unit a
 * card statement uses, and the whole point is that these two numbers can be
 * compared. It loads one month at a time for the same reason the query is
 * bounded: an imported mailbox is thousands of rows and the screen shows one
 * month of them.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  createExpense, deleteExpense, importExpenses, listBudgets, listExpenses, setBudget,
  type BudgetRow, type Expense, type ExpenseDraft,
} from '@/src/api';
import { findAnomalies, type Anomaly, type Charge } from '@/src/anomalies';
import { budgetHeadline, budgetStatus, daysInMonth, OVERALL } from '@/src/budgets';
import { useAuth } from '@/src/auth-context';
import { convertToPrimary, fmtMoney, symbolFor, useExchangeRate } from '@/src/currency';
import { scanExpenses } from '@/src/gmail/expense-scan';
import { listMailboxes } from '@/src/gmail';
import { theme } from '@/src/theme';
import { Button, Card, EmptyState, Field, SectionHeader, StatusBarScrim } from '@/src/ui';
import { parseAmount } from '@/src/validate';

const CATEGORIES = [
  'Food', 'Groceries', 'Shopping', 'Transport', 'Travel', 'Fuel',
  'Health', 'Entertainment', 'Utilities', 'Other',
];

/** Matches the category colours used on the subscription side. */
const CATEGORY_COLOR: Record<string, string> = {
  Food: '#E8743B', Groceries: '#4CA46A', Shopping: '#5B7FD4', Transport: '#8B6BD4',
  Travel: '#2FA8A0', Fuel: '#C4913B', Health: '#D4557E', Entertainment: '#B4569E',
  Utilities: '#6B8A9E', Other: '#8A8578',
};

const monthBounds = (d: Date): { from: string; to: string } => {
  const iso = (x: Date): string => format(x, 'yyyy-MM-dd');
  return {
    from: iso(new Date(d.getFullYear(), d.getMonth(), 1)),
    to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
  };
};

export default function Expenses() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const rate = useExchangeRate();
  const primary = (user?.primary_currency || 'INR').toUpperCase();

  const [month, setMonth] = useState(() => new Date());
  const [rows, setRows] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [budgets, setBudgets] = useState<BudgetRow[]>([]);
  const [settingBudget, setSettingBudget] = useState(false);
  /* The three months before this one, for anomalies. Nothing is called unusual
   * off a single month of history - see anomalies.ts. */
  const [history, setHistory] = useState<Expense[]>([]);

  const bounds = useMemo(() => monthBounds(month), [month]);

  const load = useCallback(async () => {
    try {
      const priorStart = format(
        new Date(month.getFullYear(), month.getMonth() - 3, 1), 'yyyy-MM-dd',
      );
      const dayBefore = format(
        new Date(month.getFullYear(), month.getMonth(), 0), 'yyyy-MM-dd',
      );
      const [current, past, caps] = await Promise.all([
        listExpenses(bounds.from, bounds.to),
        listExpenses(priorStart, dayBefore),
        listBudgets().catch(() => [] as BudgetRow[]),
      ]);
      setRows(current);
      setHistory(past);
      setBudgets(caps);
    } catch (e) {
      Alert.alert('Expenses', e instanceof Error ? e.message : 'Could not load your expenses.');
    } finally {
      setLoading(false);
    }
  }, [bounds.from, bounds.to, month]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const total = useMemo(
    () => rows.reduce((sum, r) => sum + convertToPrimary(r.amount, r.currency, primary, rate), 0),
    [rows, primary, rate],
  );

  const byCategory = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const r of rows) {
      acc[r.category] = (acc[r.category] ?? 0)
        + convertToPrimary(r.amount, r.currency, primary, rate);
    }
    return Object.entries(acc).sort((a, b) => b[1] - a[1]);
  }, [rows, primary, rate]);

  /** Grouped by day, newest first, so a month reads as a diary rather than a wall. */
  const byDay = useMemo(() => {
    const acc: Record<string, Expense[]> = {};
    for (const r of rows) (acc[r.spent_on] ??= []).push(r);
    return Object.entries(acc).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [rows]);

  const isThisMonth = useMemo(() => {
    const now = new Date();
    return month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth();
  }, [month]);

  const overall = useMemo(
    () => budgets.find((b) => b.category === OVERALL) ?? null,
    [budgets],
  );

  const status = useMemo(() => {
    if (!overall) return null;
    const now = new Date();
    // Looking at a past month, the whole month has happened: judge it against
    // its own last day rather than today, or every old month reads as "on
    // track to overspend" forever.
    const dayOfMonth = isThisMonth ? now.getDate() : daysInMonth(month);
    return budgetStatus(
      { category: OVERALL, amount: overall.amount, currency: overall.currency,
        includes_subscriptions: overall.includes_subscriptions },
      total,
      dayOfMonth,
      daysInMonth(month),
    );
  }, [overall, total, month, isThisMonth]);

  const anomalies: Anomaly[] = useMemo(() => {
    const toCharge = (r: Expense): Charge => ({
      merchant: r.merchant, category: r.category, amount: r.amount, on: r.spent_on,
    });
    return findAnomalies(rows.map(toCharge), history.map(toCharge)).slice(0, 3);
  }, [rows, history]);

  const shiftMonth = (by: number): void => {
    setLoading(true);
    setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  };

  const runImport = async (): Promise<void> => {
    if (importing) return;
    const boxes = await listMailboxes();
    if (boxes.length === 0) {
      Alert.alert(
        'No mailbox connected',
        'Connect Gmail from the Scan screen first, then transactions can be read from your bank alerts.',
      );
      return;
    }

    setImporting(true);
    try {
      const { candidates, examined } = await scanExpenses();
      if (candidates.length === 0) {
        Alert.alert('Nothing found', `Read ${examined} emails and found no transactions.`);
        return;
      }

      const drafts: ExpenseDraft[] = candidates.map((c) => ({
        merchant: c.merchant,
        amount: c.amount,
        currency: c.currency,
        spent_on: c.spentOn,
        category: c.category,
        payment_method: c.paymentMethod,
        source: 'gmail',
        message_id: c.messageId,
        subscription_id: null,
        notes: null,
      }));

      const added = await importExpenses(drafts);
      await load();
      Alert.alert(
        'Import complete',
        added === 0
          ? `Found ${candidates.length} transactions, all of which were already in your ledger.`
          : `Added ${added} transaction${added === 1 ? '' : 's'} from ${examined} emails.`,
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Could not read your mail.');
    } finally {
      setImporting(false);
    }
  };

  const confirmDelete = (row: Expense): void => {
    Alert.alert(`Delete ${row.merchant}?`, 'This removes it from your ledger.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteExpense(row.id);
            setRows((rs) => rs.filter((r) => r.id !== row.id));
          } catch (e) {
            Alert.alert('Expenses', e instanceof Error ? e.message : 'Could not delete that.');
          }
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <StatusBarScrim />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/dashboard'))}
          style={s.backBtn}
          testID="expenses-back"
        >
          <Ionicons name="chevron-back" size={22} color={theme.color.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Expenses</Text>
          <Text style={s.subtitle}>What you actually spent</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 96 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
            tintColor={theme.color.inkSoft}
          />
        }
      >
        <View style={s.monthRow}>
          <Pressable onPress={() => shiftMonth(-1)} hitSlop={12} testID="month-prev">
            <Ionicons name="chevron-back" size={20} color={theme.color.inkSoft} />
          </Pressable>
          <Text style={s.monthLabel}>{format(month, 'MMMM yyyy')}</Text>
          <Pressable
            onPress={() => !isThisMonth && shiftMonth(1)}
            hitSlop={12}
            testID="month-next"
          >
            <Ionicons
              name="chevron-forward"
              size={20}
              // Nothing has been spent in the future, so forward stops at today.
              color={isThisMonth ? theme.color.surfaceTertiary : theme.color.inkSoft}
            />
          </Pressable>
        </View>

        {status ? (
          <Card style={{ marginBottom: 12 }} onPress={() => setSettingBudget(true)}>
            <View style={s.budgetTop}>
              <Text style={s.totalCaption}>Budget</Text>
              <Text style={s.budgetCap}>{fmtMoney(status.cap, primary)}</Text>
            </View>
            <View style={s.budgetTrack}>
              <View
                style={[
                  s.budgetFill,
                  {
                    width: `${Math.min(100, status.ratio * 100)}%`,
                    backgroundColor:
                      status.state === 'over' ? '#D4557E'
                        : status.state === 'close' ? '#C4913B' : '#4CA46A',
                  },
                ]}
              />
              {/* Where the month is heading, marked on the bar. A number that
                  has not happened yet must not look like one that has, so it is
                  a tick rather than more fill. */}
              {status.onTrackToOverspend && (
                <View
                  style={[
                    s.paceTick,
                    { left: `${Math.min(99, (status.cap / status.projected) * 100)}%` },
                  ]}
                />
              )}
            </View>
            <Text
              style={[
                s.budgetLine,
                status.state === 'over' && { color: '#D4557E' },
                status.onTrackToOverspend && { color: '#C4913B' },
              ]}
            >
              {budgetHeadline(status, (n) => fmtMoney(n, primary))}
            </Text>
            {isThisMonth && status.state !== 'over' && (
              <Text style={s.budgetSub}>
                {fmtMoney(status.dailyAllowance, primary)} a day for the rest of the month
              </Text>
            )}
          </Card>
        ) : (
          <Card style={{ marginBottom: 12 }} onPress={() => setSettingBudget(true)}>
            <View style={s.budgetTop}>
              <Text style={s.budgetLine}>Set a monthly budget</Text>
              <Ionicons name="chevron-forward" size={16} color={theme.color.inkSoft} />
            </View>
            <Text style={s.budgetSub}>
              A total on its own is neither good nor bad. A budget is what makes it mean something.
            </Text>
          </Card>
        )}

        {anomalies.length > 0 && (
          <View style={{ marginBottom: 12 }}>
            {anomalies.map((a, i) => (
              <View key={i} style={s.alert}>
                <Ionicons
                  name={a.kind === 'new-merchant' ? 'help-circle-outline' : 'trending-up-outline'}
                  size={16}
                  color="#C4913B"
                />
                <Text style={s.alertText}>
                  {a.kind === 'category-spike'
                    ? `${a.category} is ${a.multiple.toFixed(1)}x its usual, ${fmtMoney(a.thisMonth, primary)} against ${fmtMoney(a.usual, primary)}`
                    : a.kind === 'new-merchant'
                      ? `First charge from ${a.merchant}, ${fmtMoney(a.amount, primary)}`
                      : `${a.merchant} charged ${fmtMoney(a.amount, primary)}, usually ${fmtMoney(a.usual, primary)}`}
                </Text>
              </View>
            ))}
          </View>
        )}

        <Card style={{ marginBottom: 16 }}>
          <Text style={s.totalCaption}>Spent this month</Text>
          <Text style={s.total}>{fmtMoney(total, primary)}</Text>
          <Text style={s.totalMeta}>
            {rows.length === 0
              ? 'Nothing recorded yet'
              : `${rows.length} transaction${rows.length === 1 ? '' : 's'}`}
          </Text>
        </Card>

        {byCategory.length > 0 && (
          <>
            <SectionHeader title="Where it went" />
            <Card style={{ marginBottom: 16 }}>
              {byCategory.slice(0, 6).map(([cat, amount]) => (
                <View key={cat} style={s.catRow}>
                  <View style={[s.dot, { backgroundColor: CATEGORY_COLOR[cat] ?? '#8A8578' }]} />
                  <Text style={s.catName}>{cat}</Text>
                  <View style={s.barTrack}>
                    <View
                      style={[
                        s.barFill,
                        {
                          backgroundColor: CATEGORY_COLOR[cat] ?? '#8A8578',
                          width: `${total > 0 ? Math.max(4, (amount / total) * 100) : 0}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={s.catAmount}>{fmtMoney(amount, primary, { compact: true })}</Text>
                </View>
              ))}
            </Card>
          </>
        )}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 32 }} color={theme.color.inkSoft} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title="No expenses yet"
            body="Add what you spend by hand, or import transactions straight from your bank's emails."
            actionLabel="Import from Gmail"
            onAction={runImport}
          />
        ) : (
          byDay.map(([day, items]) => (
            <View key={day} style={{ marginBottom: 14 }}>
              <Text style={s.dayLabel}>{format(new Date(`${day}T12:00:00`), 'EEEE d MMM')}</Text>
              {items.map((r) => (
                <Pressable key={r.id} onLongPress={() => confirmDelete(r)} style={s.row}>
                  <View style={[s.dot, { backgroundColor: CATEGORY_COLOR[r.category] ?? '#8A8578' }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.merchant} numberOfLines={1}>{r.merchant}</Text>
                    <Text style={s.rowMeta} numberOfLines={1}>
                      {r.category}
                      {r.payment_method ? ` · ${r.payment_method}` : ''}
                      {r.source === 'gmail' ? ' · from Gmail' : ''}
                    </Text>
                  </View>
                  <Text style={s.amount}>{fmtMoney(r.amount, r.currency)}</Text>
                </Pressable>
              ))}
            </View>
          ))
        )}

        {rows.length > 0 && (
          <Button
            label={importing ? 'Reading your mail…' : 'Import from Gmail'}
            onPress={runImport}
            variant="tinted"
            icon="mail-outline"
            loading={importing}
            full
            style={{ marginTop: 8 }}
          />
        )}
      </ScrollView>

      <View style={[s.fabWrap, { bottom: insets.bottom + 20 }]}>
        <Button
          label="Add expense"
          onPress={() => setAdding(true)}
          icon="add"
          testID="expense-add"
        />
      </View>

      <SetBudget
        visible={settingBudget}
        primary={primary}
        current={overall}
        onClose={() => setSettingBudget(false)}
        onSaved={async () => { setSettingBudget(false); await load(); }}
      />

      <AddExpense
        visible={adding}
        primary={primary}
        onClose={() => setAdding(false)}
        onSaved={async () => { setAdding(false); await load(); }}
      />
    </View>
  );
}

// ----------------------------------------------------------------- budget --

function SetBudget({
  visible, primary, current, onClose, onSaved,
}: {
  visible: boolean;
  primary: string;
  current: BudgetRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Seed from whatever is already set, each time the sheet opens.
  React.useEffect(() => {
    if (visible) {
      setAmount(current ? String(current.amount) : '');
      setErr(null);
    }
  }, [visible, current]);

  const save = async (): Promise<void> => {
    const value = parseAmount(amount);
    if (value === undefined || value <= 0) {
      setErr('Enter an amount.');
      return;
    }
    setBusy(true);
    try {
      await setBudget({ category: OVERALL, amount: value, currency: primary });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={s.grabber} />
        <Text style={s.sheetTitle}>Monthly budget</Text>
        <Text style={s.sheetBody}>
          What you want to keep one-off spending under each month. Subscriptions are counted
          separately, so a food budget is not eaten by Netflix.
        </Text>

        <Field
          label="Amount"
          value={amount}
          onChangeText={setAmount}
          placeholder="20000"
          keyboardType="decimal-pad"
          prefix={symbolFor(primary)}
          testID="budget-amount"
          error={err ?? undefined}
        />

        <Button label="Save budget" onPress={save} loading={busy} full style={{ marginTop: 16 }} />
      </View>
    </Modal>
  );
}

// ------------------------------------------------------------------- form --

function AddExpense({
  visible, primary, onClose, onSaved,
}: {
  visible: boolean;
  primary: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Other');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reset = (): void => {
    setMerchant(''); setAmount(''); setCategory('Other'); setErr(null);
  };

  const save = async (): Promise<void> => {
    const value = parseAmount(amount);
    if (!merchant.trim()) return setErr('Give it a name.');
    if (value === undefined || value <= 0) return setErr('Enter an amount.');

    setBusy(true);
    try {
      await createExpense({
        merchant: merchant.trim(),
        amount: value,
        currency: primary,
        spent_on: format(new Date(), 'yyyy-MM-dd'),
        category,
        payment_method: null,
        source: 'manual',
        message_id: null,
        subscription_id: null,
        notes: null,
      });
      reset();
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={s.grabber} />
        <Text style={s.sheetTitle}>Add expense</Text>

        <Field label="What was it?" value={merchant} onChangeText={setMerchant}
          placeholder="Blue Tokai" autoCapitalize="words" testID="expense-merchant" />
        <Field label="Amount" value={amount} onChangeText={setAmount}
          placeholder="0" keyboardType="decimal-pad" prefix={symbolFor(primary)}
          testID="expense-amount" error={err ?? undefined} />

        <Text style={s.fieldLabel}>Category</Text>
        <View style={s.chips}>
          {CATEGORIES.map((c) => (
            <Pressable
              key={c}
              onPress={() => setCategory(c)}
              style={[s.chip, category === c && s.chipOn]}
            >
              <Text style={[s.chipText, category === c && s.chipTextOn]}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <Button label="Save" onPress={save} loading={busy} full style={{ marginTop: 16 }} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingBottom: 12,
    backgroundColor: theme.color.surface,
  },
  backBtn: { padding: 8, marginLeft: -4 },
  title: { fontSize: 20, fontWeight: '700', color: theme.color.ink },
  subtitle: { fontSize: 12, color: theme.color.inkSoft, marginTop: 1 },

  monthRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 4, marginBottom: 12,
  },
  monthLabel: { fontSize: 15, fontWeight: '600', color: theme.color.ink },

  totalCaption: { fontSize: 12, color: theme.color.inkSoft },

  budgetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  budgetCap: { fontSize: 13, fontWeight: '700', color: theme.color.ink },
  budgetTrack: {
    height: 8, borderRadius: 4, marginTop: 8, marginBottom: 8, position: 'relative',
    backgroundColor: theme.color.surfaceTertiary, overflow: 'hidden',
  },
  budgetFill: { height: 8, borderRadius: 4 },
  paceTick: {
    position: 'absolute', top: 0, bottom: 0, width: 2,
    backgroundColor: theme.color.ink, opacity: 0.35,
  },
  budgetLine: { fontSize: 13.5, fontWeight: '600', color: theme.color.ink },
  budgetSub: { fontSize: 11.5, color: theme.color.inkSoft, marginTop: 3, lineHeight: 16 },

  alert: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    backgroundColor: 'rgba(196,145,59,0.10)', borderRadius: 12,
    paddingVertical: 10, paddingHorizontal: 12, marginBottom: 6,
  },
  alertText: { flex: 1, fontSize: 12, color: theme.color.ink, lineHeight: 17 },

  sheetBody: { fontSize: 12.5, color: theme.color.inkSoft, lineHeight: 18, marginBottom: 14 },
  total: { fontSize: 34, fontWeight: '800', color: theme.color.ink, marginTop: 2 },
  totalMeta: { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },

  catRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  catName: { fontSize: 13, color: theme.color.ink, width: 92 },
  barTrack: {
    flex: 1, height: 6, borderRadius: 3,
    backgroundColor: theme.color.surfaceTertiary, overflow: 'hidden',
  },
  barFill: { height: 6, borderRadius: 3 },
  catAmount: { fontSize: 12, color: theme.color.inkSoft, width: 62, textAlign: 'right' },

  dayLabel: {
    fontSize: 12, fontWeight: '600', color: theme.color.inkSoft,
    marginBottom: 6, marginLeft: 2,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: theme.color.raised, borderRadius: 12,
    paddingVertical: 11, paddingHorizontal: 12, marginBottom: 6,
  },
  merchant: { fontSize: 14, fontWeight: '600', color: theme.color.ink },
  rowMeta: { fontSize: 11, color: theme.color.inkSoft, marginTop: 1 },
  amount: { fontSize: 14, fontWeight: '700', color: theme.color.ink },

  fabWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    backgroundColor: theme.color.surface,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 16, paddingTop: 10,
  },
  grabber: {
    width: 36, height: 4, borderRadius: 2, alignSelf: 'center',
    backgroundColor: theme.color.surfaceTertiary, marginBottom: 12,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: theme.color.ink, marginBottom: 12 },
  fieldLabel: {
    fontSize: 12, fontWeight: '600', color: theme.color.inkSoft,
    marginTop: 12, marginBottom: 6,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    backgroundColor: theme.color.surfaceSecondary,
  },
  chipOn: { backgroundColor: theme.color.inverse },
  chipText: { fontSize: 12, color: theme.color.inkSoft, fontWeight: '600' },
  chipTextOn: { color: theme.color.raised },
});
