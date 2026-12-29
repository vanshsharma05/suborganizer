import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Keyboard, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { Subscription, SubscriptionInput } from '@/src/api';
import { CancelSheet } from '@/src/cancel-sheet';
import { categoryOf, type CategoryId } from '@/src/categories';
import { CURRENCIES, fmtMoney } from '@/src/currency';
import { anchorDayOf, currentRenewal, monthlyEquivalent, type BillingCycle } from '@/src/cycles';
import { shiftISODate } from '@/src/dates';
import { DateSheet } from '@/src/date-sheet';
import { guessCategory } from '@/src/guess-category';
import { lastPayment, MOST_LEFT, paymentsLeft } from '@/src/instalments';
import { AmountSheet } from '@/src/keypad';
import { fullDay, shortMonthYear } from '@/src/labels';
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
  BrandIcon, Button, Card, Chip, Empty, Field, Header, IconButton, Notice, Screen, Segmented, Sheet,
  Toggle, useClose, usePhoneBack,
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
            label={x.name}
            style={s.service}
            testID={`service-${x.name}`}
          >
            <BrandIcon name={x.name} domain={x.domain} category={x.category} size={54} />
            <Text kind="small" center numberOfLines={x.name.includes(' ') ? 2 : 1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{x.name}</Text>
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
    methods, changes, expenses, currency: own, today, saveSub, removeSub, setSubStatus, putBack,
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
      next: sub ? currentRenewal(sub.next_renewal, sub.billing_cycle, today, sub.anchor_day) : today,
      method: paid !== NO_METHOD ? paid : sub ? null : methods[0]?.label ?? null,
      remind: String(sub?.reminder_days_before ?? 3),
      trial: sub?.is_trial ? sub.trial_ends ?? null : null,
      forWork: sub?.for_work ?? false,
      notes: sub?.notes ?? '',
      /** Payments still to make, or null when it goes on until cancelled. */
      left: sub ? paymentsLeft(sub, today) : null,
    };
  });

  const [form, setForm] = useState(first);
  const set = (patch: Partial<typeof first>): void => setForm((f) => ({ ...f, ...patch }));
  const [sheet, setSheet] = useState<'amount' | 'next' | 'trial' | 'end' | null>(sub ? null : 'amount');
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const domain = serviceNamed(form.name)?.domain ?? sub?.domain ?? start?.domain ?? null;
  const changed = JSON.stringify(form) !== JSON.stringify(first);
  const monthly = monthlyEquivalent(form.amount, form.cycle);
  /** Nothing has been taken for it yet. */
  const onTrial = form.trial !== null && form.trial >= today;
  const ready = form.name.trim() !== '' && form.amount > 0;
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

  // The phone's own back button asks the same question.
  usePhoneBack(() => {
    close();
    return true;
  });

  /** Runs a change and leaves, or stays and says what went wrong. */
  const finish = async (work: () => Promise<void>, said = 'Saved', undo?: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      done(said, said === 'Deleted' ? 'deleted' : 'saved', undo);
      leave();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  // Kept unless the date was changed: something billed on the 31st sits on
  // the 28th in February, and that must not become its new day.
  const anchor = sub && form.next === first.next ? sub.anchor_day ?? anchorDayOf(sub.next_renewal) : anchorDayOf(form.next);
  const sameEnd = form.left === first.left && form.next === first.next && form.cycle === first.cycle;
  const lastOn =
    form.left === null ? null
    : sub && sameEnd ? sub.last_on
    : lastPayment(currentRenewal(form.next, form.cycle, today, anchor), form.cycle, anchor, form.left);

  const input: SubscriptionInput = {
    name: form.name.trim(),
    amount: form.amount,
    currency: form.currency,
    billing_cycle: form.cycle,
    category: form.category,
    next_renewal: form.next,
    anchor_day: anchor,
    last_on: lastOn,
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
  };
  const save = (): Promise<void> => finish(() => saveSub(sub?.id ?? null, input));
  /** Anything else that was changed is saved with it. */
  const setStatus = (status: Subscription['status']): Promise<void> => finish(async () => {
    if (!sub) return;
    if (changed) await saveSub(sub.id, input);
    await setSubStatus(sub.id, status);
  });

  const remove = (): void => {
    if (!sub) return;
    ask({
      title: `Delete ${sub.name}?`,
      body: 'Its past payments leave your reports too. To keep them, mark it as cancelled instead.',
      icon: 'trash',
      danger: true,
      stay: 'Keep it',
      answers: [{ label: 'Delete', onPress: () => void finish(() => removeSub(sub.id), 'Deleted', () => putBack('subscriptions', sub.id)) }],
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
          disabled={!ready || (sub !== undefined && !changed)}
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
                ? `${fmtMoney(Math.round(monthly), form.currency)} a month`
                : `${fmtMoney(Math.round(monthly * 12), form.currency)} a year`}
            </Text>
          </Animated.View>
        )}
        {paid.length > 0 && (
          <Text kind="small" tone="muted" center>
            {fmtMoney(paid.reduce((n, p) => n + p.amount, 0), first.currency)} paid since you added it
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
          label={onTrial ? 'First payment' : 'Next payment'}
          value={fullDay(form.next)}
          onPress={() => setSheet('next')}
          testID="sub-next"
        />
        <PickRow
          icon="flag-outline"
          label="Payments left"
          value={form.left === null ? 'It goes on' : form.left === 0 ? 'All paid' : `${form.left}, until ${shortMonthYear(lastOn!)}`}
          onPress={() => setSheet('end')}
          testID="sub-end"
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
                set(on ? { trial: ends, next: ends } : { trial: null, next: first.next });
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
              {form.left === null
                ? <Button label="Cancel this subscription" look="danger" onPress={() => setCancelling(true)} disabled={busy || !ready} testID="sub-cancel" />
                : <Button label="I finished paying it" look="soft" onPress={() => void setStatus('cancelled')} disabled={busy || !ready} testID="sub-finished" />}
              <Button label="Pause it for now" look="plain" onPress={() => void setStatus('paused')} disabled={busy || !ready} testID="sub-pause" />
            </>
          ) : (
            <Button label="I am paying for this again" look="soft" onPress={() => void setStatus('active')} disabled={busy || !ready} testID="sub-resume" />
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
      <Sheet open={sheet === 'end'} onClose={() => setSheet(null)} title="How many payments are left?">
        <Count value={form.left} onChange={(change) => setForm((f) => ({ ...f, left: change(f.left) }))} />
        <Button label="Done" onPress={() => setSheet(null)} testID="count-done" />
      </Sheet>
      <DateSheet
        open={sheet === 'next'}
        value={form.next}
        title={onTrial ? 'First payment' : 'Next payment'}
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
        onCancelled={() => {
          setCancelling(false);
          void setStatus('cancelled');
        }}
      />
    </Screen>
  );
}

const USUAL = [3, 6, 9, 12, 18, 24] as const;

/** For a phone on EMI or a loan, which stops by itself. */
function Count({ value, onChange }: {
  value: number | null;
  /** Given a change to what is there by then, so fast taps all count. */
  onChange: (change: (had: number | null) => number | null) => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const step = (by: number): void => onChange((had) => Math.min(MOST_LEFT, Math.max(1, (had ?? 0) + by)));
  return (
    <>
      <View style={s.count}>
        <Press quick onPress={() => step(-1)} disabled={(value ?? 0) <= 1} label="One fewer" style={s.step} testID="count-less">
          <Ionicons name="remove" size={26} color={color.accent} />
        </Press>
        <Text kind="hero" center tone={value === null ? 'muted' : 'ink'} style={s.number}>{value ?? '∞'}</Text>
        <Press quick onPress={() => step(1)} label="One more" style={s.step} testID="count-more">
          <Ionicons name="add" size={26} color={color.accent} />
        </Press>
      </View>
      <View style={s.chips}>
        <Chip label="It goes on" selected={value === null} onPress={() => onChange(() => null)} testID="count-never" />
        {USUAL.map((n) => <Chip key={n} label={String(n)} selected={value === n} onPress={() => onChange(() => n)} testID={`count-${n}`} />)}
      </View>
    </>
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
  count: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  number: { minWidth: 120 },
  step: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.tint },
}));
