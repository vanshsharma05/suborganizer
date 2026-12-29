import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Keyboard, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { Subscription } from '@/src/api';
import { CancelSheet } from '@/src/cancel-sheet';
import { categoryOf, type CategoryId } from '@/src/categories';
import { CURRENCIES, fmtMoney } from '@/src/currency';
import { anchorDayOf, monthlyEquivalent, type BillingCycle } from '@/src/cycles';
import { shiftISODate } from '@/src/dates';
import { DateSheet } from '@/src/date-sheet';
import { guessCategory } from '@/src/guess-category';
import { AmountSheet } from '@/src/keypad';
import { fullDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { chargesOf } from '@/src/month';
import { Press } from '@/src/motion';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { CategoryPicker, MethodPicker, PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { searchServices, serviceNamed, type Service } from '@/src/services';
import { Text } from '@/src/text';
import { radius, themed, useTheme } from '@/src/theme';
import {
  BrandIcon, Button, Card, Chip, Empty, Field, Header, IconButton, Notice, Screen, Segmented,
  Toggle, useClose,
} from '@/src/ui';

const CYCLES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
] as const;

const REMINDERS = [
  { value: '1', label: '1 day' },
  { value: '3', label: '3 days' },
  { value: '7', label: '1 week' },
  { value: '14', label: '2 weeks' },
] as const;

/** Opens the right record before the form exists, so saving cannot blank it. */
export default function SubscriptionScreen() {
  const { id, service } = useLocalSearchParams<{ id: string; service?: string }>();
  const { subs, ready } = useLedger();
  const close = useClose();
  const sub = subs.find((x) => x.id === id);

  if (id === 'new') return <NewSubscription start={service ? serviceNamed(service) : undefined} />;
  if (sub) return <Form key={sub.id} sub={sub} />;
  return (
    <Screen header={<Header title="Subscription" close="close" />}>
      {ready && (
        <Empty icon="help-circle" title="This one is gone" body="It may have been deleted on another phone." action="Go back" onAction={close} />
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- picking --

/** Picking a name first fills in the logo and category for most people. */
function NewSubscription({ start }: { start?: Service }) {
  const s = useStyles();
  const [chosen, setChosen] = useState<Partial<Service> | undefined>(start);
  const [query, setQuery] = useState('');
  if (chosen) return <Form start={chosen} />;

  const found = searchServices(query);
  const own = query.trim();
  return (
    <Screen header={<Header title="It repeats" close="close" />}>
      <View style={s.pickName}>
        <Field
          label="What do you pay for?"
          value={query}
          onChangeText={setQuery}
          placeholder="Netflix, rent, gym"
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={80}
          testID="sub-search"
        />
      </View>
      {own !== '' && !serviceNamed(own) && (
        <Button label={`Add “${own}”`} look="soft" onPress={() => setChosen({ name: own, category: guessCategory(own) ?? 'Other' })} style={s.own} testID="sub-own" />
      )}
      <View style={s.grid}>
        {found.map((x) => (
          <Press
            key={x.name}
            onPress={() => {
              Keyboard.dismiss();
              setChosen(x);
            }}
            haptic="select"
            label={x.name}
            style={s.service}
            testID={`service-${x.name}`}
          >
            <BrandIcon name={x.name} domain={x.domain} category={x.category} size={54} />
            <Text kind="small" center numberOfLines={2} maxFontSizeMultiplier={1.1}>{x.name}</Text>
          </Press>
        ))}
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------- form --

function Form({ sub, start }: { sub?: Subscription; start?: Partial<Service> }) {
  const s = useStyles();
  const { color } = useTheme();
  const leave = useClose();
  const {
    methods, changes, expenses, currency: own, today, saveSub, removeSub, setSubStatus,
  } = useLedger();
  const { ask, done } = usePopup();

  /** What it opened with, to tell whether anything was changed. */
  const [first] = useState(() => {
    const paid = methodLabel(sub ? sub.payment_method : expenses[0]?.payment_method);
    return {
      name: sub?.name ?? start?.name ?? '',
      amount: sub?.amount ?? 0,
      currency: sub?.currency ?? own,
      cycle: (sub?.billing_cycle ?? 'monthly') as BillingCycle,
      category: categoryOf(sub?.category ?? start?.category).id as CategoryId,
      next: sub?.next_renewal ?? today,
      method: paid !== NO_METHOD ? paid : sub ? null : methods[0]?.label ?? null,
      remind: String(sub?.reminder_days_before ?? 3),
      trial: sub?.is_trial ? sub.trial_ends ?? null : null,
      forWork: sub?.for_work ?? false,
      notes: sub?.notes ?? '',
    };
  });

  const [form, setForm] = useState(first);
  const set = (patch: Partial<typeof first>): void => setForm((f) => ({ ...f, ...patch }));
  const [sheet, setSheet] = useState<'amount' | 'next' | 'trial' | null>(sub ? null : 'amount');
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const domain = sub?.domain ?? start?.domain ?? serviceNamed(form.name)?.domain ?? null;
  const changed = JSON.stringify(form) !== JSON.stringify(first);
  const monthly = monthlyEquivalent(form.amount, form.cycle);
  const paid = useMemo(() => (sub ? chargesOf(sub, changes, today) : []), [sub, changes, today]);

  const close = (): void => {
    if (!changed) return leave();
    ask({
      title: 'Leave without saving?',
      body: sub ? 'Your changes will be lost.' : 'This will not be added.',
      icon: 'exit',
      stay: 'Keep editing',
      answers: [{ label: 'Leave', onPress: leave }],
    });
  };

  /** Runs a change and leaves, or stays and says what went wrong. */
  const finish = async (work: () => Promise<void>, said = 'Saved'): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      done(said, said === 'Deleted' ? 'trash' : undefined);
      leave();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const save = (): Promise<void> => finish(() => saveSub(sub?.id ?? null, {
    name: form.name.trim(),
    amount: form.amount,
    currency: form.currency,
    billing_cycle: form.cycle,
    category: form.category,
    next_renewal: form.next,
    // Kept unless the date was changed: something billed on the 31st sits on
    // the 28th in February, and that must not become its new day.
    anchor_day: sub && form.next === sub.next_renewal
      ? sub.anchor_day ?? anchorDayOf(form.next)
      : anchorDayOf(form.next),
    domain,
    brand_color: sub?.brand_color ?? null,
    notes: form.notes.trim() || null,
    status: sub?.status ?? 'active',
    reminder_days_before: Number(form.remind),
    snoozed_until: sub?.snoozed_until ?? null,
    is_trial: form.trial !== null,
    trial_ends: form.trial,
    payment_method: form.method,
    for_work: form.forWork,
  }));

  const remove = (): void => {
    if (!sub) return;
    ask({
      title: `Delete ${sub.name}?`,
      body: 'Its past payments leave your reports too. To keep them, mark it as cancelled instead.',
      icon: 'trash',
      danger: true,
      stay: 'Keep it',
      answers: [{ label: 'Delete', onPress: () => void finish(() => removeSub(sub.id), 'Deleted') }],
    });
  };

  return (
    <Screen
      header={
        <Header
          title={sub ? 'Subscription' : 'Add subscription'}
          close="close"
          onClose={close}
          right={sub && <IconButton icon="trash-outline" label="Delete" tone="bad" onPress={remove} testID="sub-delete" />}
        />
      }
      footer={
        <Button
          label={sub ? 'Save' : 'Add subscription'}
          onPress={() => void save()}
          busy={busy}
          disabled={form.name.trim() === '' || form.amount <= 0 || (sub !== undefined && !changed)}
          testID="sub-save"
        />
      }
    >
      <View style={s.top}>
        <BrandIcon name={form.name} domain={domain} category={form.category} size={72} />
        <Press onPress={() => setSheet('amount')} label={`Price, ${fmtMoney(form.amount, form.currency)}`} style={s.price} testID="sub-amount">
          <Text kind="hero" center tone={form.amount > 0 ? 'ink' : 'muted'} numberOfLines={1} adjustsFontSizeToFit>
            {fmtMoney(form.amount, form.currency)}
          </Text>
          <Ionicons name="pencil" size={18} color={color.accent} />
        </Press>
        {form.amount > 0 && (
          <Animated.View entering={FadeIn.duration(250)} style={s.yearly}>
            <Text kind="strong" tone="accent" center>
              {form.cycle === 'yearly'
                ? `${fmtMoney(monthly, form.currency)} a month`
                : `${fmtMoney(monthly * 12, form.currency)} a year`}
            </Text>
          </Animated.View>
        )}
        {paid.length > 0 && (
          <Text kind="small" tone="muted" center>
            {fmtMoney(paid.reduce((n, p) => n + p.amount, 0), form.currency)} paid since you added it
          </Text>
        )}
      </View>

      {problem && <Notice text={problem} />}

      <View style={s.group}>
        <Field label="Name" value={form.name} onChangeText={(name) => set({ name })} autoCapitalize="words" maxLength={80} testID="sub-name" />
        <Segmented options={CYCLES} value={form.cycle} onChange={(cycle) => set({ cycle })} />
      </View>

      <Card style={s.rows}>
        <PickRow
          icon="calendar-outline"
          label={form.trial ? 'First payment' : 'Next payment'}
          value={fullDay(form.next)}
          onPress={() => setSheet('next')}
          testID="sub-next"
        />
        <PickRow
          icon="gift-outline"
          label="Free trial"
          right={
            <Toggle
              on={form.trial !== null}
              label="Free trial"
              onChange={(on) => {
                const ends = shiftISODate(today, 14);
                set(on ? { trial: ends, next: ends } : { trial: null });
              }}
            />
          }
          last={form.trial === null}
        />
        {form.trial !== null && (
          <PickRow icon="hourglass-outline" label="Trial ends" value={fullDay(form.trial)} onPress={() => setSheet('trial')} last testID="sub-trial" />
        )}
      </Card>

      <View style={s.group}>
        <Text kind="label" tone="soft">Paid with</Text>
        <MethodPicker value={form.method} onChange={(method) => set({ method })} />
        <Text kind="label" tone="soft">Remind me before</Text>
        <Segmented options={REMINDERS} value={form.remind as '3'} onChange={(remind) => set({ remind })} />
        <Text kind="label" tone="soft">Category</Text>
        <CategoryPicker value={form.category} onChange={(category) => set({ category })} />
        <Text kind="label" tone="soft">Currency</Text>
        <View style={s.chips}>
          {CURRENCIES.map((c) => (
            <Chip key={c} label={c === 'INR' ? 'Rupees ₹' : 'Dollars $'} selected={c === form.currency} onPress={() => set({ currency: c })} />
          ))}
        </View>
        <PickRow
          icon="briefcase-outline"
          label="For work, to claim back"
          right={<Toggle on={form.forWork} onChange={(forWork) => set({ forWork })} label="For work" />}
          last
        />
        <Field label="Note" value={form.notes} onChangeText={(notes) => set({ notes })} placeholder="Shared with family" multiline maxLength={500} />
      </View>

      {sub && (
        <View style={s.group}>
          {sub.status === 'active' ? (
            <>
              <Button label="Cancel this subscription" look="danger" onPress={() => setCancelling(true)} disabled={busy} testID="sub-cancel" />
              <Button label="Pause it for now" look="plain" onPress={() => void finish(() => setSubStatus(sub.id, 'paused'))} disabled={busy} testID="sub-pause" />
            </>
          ) : (
            <Button label="I am paying for this again" look="soft" onPress={() => void finish(() => setSubStatus(sub.id, 'active'))} disabled={busy} testID="sub-resume" />
          )}
        </View>
      )}

      <AmountSheet
        open={sheet === 'amount'}
        title={form.name ? `What does ${form.name} cost?` : 'What does it cost?'}
        value={form.amount}
        currency={form.currency}
        saveLabel="Done"
        onSave={(amount) => {
          set({ amount });
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />
      <DateSheet
        open={sheet === 'next'}
        value={form.next}
        title={form.trial ? 'First payment' : 'Next payment'}
        onClose={() => setSheet(null)}
        onPick={(next) => set({ next })}
      />
      <DateSheet
        open={sheet === 'trial'}
        value={form.trial ?? today}
        title="Trial ends"
        onClose={() => setSheet(null)}
        // The first payment is taken the day the trial ends.
        onPick={(trial) => set({ trial, next: trial })}
      />
      <CancelSheet
        sub={cancelling && sub ? sub : null}
        onClose={() => setCancelling(false)}
        onCancelled={(gone) => {
          setCancelling(false);
          void finish(() => setSubStatus(gone.id, 'cancelled'));
        }}
      />
    </Screen>
  );
}

const useStyles = themed((t) => ({
  pickName: { marginTop: 8 },
  own: { marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 18, marginTop: 22 },
  service: { width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  top: { alignItems: 'center', gap: 10, marginBottom: 20 },
  price: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  yearly: {
    borderRadius: radius.pill, backgroundColor: t.color.tint, paddingHorizontal: 18, paddingVertical: 8,
  },
  group: { gap: 14, marginBottom: 20, marginTop: 4 },
  rows: { paddingVertical: 4, marginBottom: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
