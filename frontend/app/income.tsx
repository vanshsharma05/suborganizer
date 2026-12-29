import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import type { Income, IncomeInput } from '@/src/api';
import { shiftISODate } from '@/src/dates';
import { dayName } from '@/src/day-grid';
import { incomeDates } from '@/src/income';
import { toTyped } from '@/src/keypad';
import { dayWords, ordinal } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { findPerson, openDebts } from '@/src/loans';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { DayPicker, MethodPicker, PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, Empty, Field, Header, IconButton, Screen, Segmented, Toggle, useClose } from '@/src/ui';
import { useCheck } from '@/src/use-check';

const NAMES = ['Salary', 'Pocket money', 'Business', 'Rent', 'Gift', 'Refund', 'Cashback', 'Interest'] as const;

/** The ones that nearly always come again next month. */
const MONTHLY: readonly string[] = ['Salary', 'Pocket money', 'Rent'];

const REPEATS = [
  { value: 'once', label: 'Once' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
] as const;

/** Opens the right record before the form exists, so it never starts blank. */
export default function IncomeScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { incomes, ready } = useLedger();
  const close = useClose();
  const from = incomes.find((i) => i.id === id);

  if (id && !from) {
    return (
      <Screen header={<Header title="Money in" close="close" />}>
        {ready && (
          <Empty icon="help-circle" title="This one is gone" body="It may have been deleted on another phone." action="Go back" onAction={close} />
        )}
      </Screen>
    );
  }
  // Whether this is the first income is only known once the rest has loaded.
  return <Form key={from?.id ?? `new-${ready}`} from={from} />;
}

function Form({ from }: { from?: Income }) {
  const s = useStyles();
  const close = useClose();
  const {
    methods, incomes, loans, currency, today, convert, money, saveIncome, changeIncomeFrom, removeIncome, settle, putBack,
  } = useLedger();
  const { ask, done } = usePopup();
  const check = useCheck();

  const [typed, setTyped] = useState(() => toTyped(from?.amount ?? 0));
  const [name, setName] = useState(from?.name ?? (incomes.length === 0 ? 'Salary' : ''));
  const [repeats, setRepeats] = useState<Income['repeats']>(from?.repeats ?? (incomes.length === 0 ? 'monthly' : 'once'));
  const [on, setOn] = useState(from?.starts_on ?? today);
  const [method, setMethod] = useState<string | null>(() => {
    const used = methodLabel((from ?? incomes[0])?.payment_method);
    if (from || used !== NO_METHOD) return used === NO_METHOD ? null : used;
    // Most money arrives in a bank account.
    return methods.find((m) => m.kind === 'bank')?.label ?? methods[0]?.label ?? null;
  });
  const [sure, setSure] = useState(from?.sure ?? true);
  const [excluded, setExcluded] = useState(from?.excluded ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const repeating = repeats !== 'once';

  const finish = async (work: () => Promise<void>, said = 'Saved', undo?: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      done(said, said === 'Deleted' ? 'deleted' : 'saved', undo);
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const input: IncomeInput = {
    name: name.trim() || 'Money in',
    amount: Number(typed),
    currency: from?.currency ?? currency,
    starts_on: on,
    // The 31st stays the 31st, though it started in a shorter month.
    anchor_day: on === from?.starts_on ? from.anchor_day ?? null : null,
    repeats,
    ended_on: from?.ended_on ?? null,
    sure,
    excluded,
    payment_method: method,
  };

  const add = (): void => check(
    { kind: 'got', amount: input.amount, name: input.name, on, due: null, method, to: null, category: 'Other' },
    () => void finish(() => saveIncome(null, input)),
  );

  /** A friend paying back is not income. Written as both, it would count twice. */
  const addNew = (): void => {
    const debts = openDebts(loans, 'lent', today, convert);
    // Nobody has paid back money that is still to come.
    const friend = repeating || on > today ? null : findPerson(debts, name);
    if (!friend) return add();
    const all = input.amount >= friend.amount;
    const extra = Math.max(0, Math.round((input.amount - friend.amount) * 100) / 100);
    ask({
      title: `Is ${friend.name} paying you back?`,
      body: `${friend.name} owes you ${money(friend.amount)}.`,
      icon: 'people',
      stay: 'Go back',
      answers: [
        { label: 'No, it is new money', onPress: add },
        {
          label: extra > 0 ? `Yes, and ${money(extra)} extra` : all ? 'Yes, all of it' : 'Yes, a part of it',
          onPress: () => void finish(async () => {
            await settle(friend, { amount: input.amount - extra, paid_on: on, payment_method: method }, input.currency);
            if (extra === 0) return;
            // The debt is settled now, so trying again must only save the rest.
            setTyped(toTyped(extra));
            await saveIncome(null, { ...input, amount: extra });
          }),
        },
      ],
    });
  };

  const save = (): void => {
    if (!from) return addNew();
    // The new details may move the day, so the next one is counted with them.
    const [next] = incomeDates({ ...from, ...input }, shiftISODate(today, 1), shiftISODate(today, 400));
    const came = from.repeats !== 'once' && from.starts_on <= today;
    const same = from.amount === input.amount && from.sure === sure && methodLabel(from.payment_method) === methodLabel(method);
    if (!came || !repeating || !next || same) return void finish(() => saveIncome(from.id, input));

    // A raise or a new bank must not rewrite what was earned last year.
    ask({
      title: 'From when?',
      body: `Use the new details from ${dayWords(next, today)}, or for past ones too?`,
      icon: 'calendar',
      stay: 'Go back',
      answers: [
        { label: 'All of them', onPress: () => void finish(() => saveIncome(from.id, input)) },
        { label: `From ${dayWords(next, today)}`, onPress: () => void finish(() => changeIncomeFrom(from.id, next, input)) },
      ],
    });
  };

  const remove = (): void => {
    if (!from) return;
    const came = from.repeats !== 'once' && from.starts_on <= today && !from.ended_on;
    const all = { label: came ? 'Delete all of it' : 'Delete', onPress: () => void finish(() => removeIncome(from.id), 'Deleted', () => putBack('incomes', from.id)) };
    ask({
      title: came ? `Does ${from.name} still come?` : `Delete ${from.name}?`,
      body: came ? 'You can stop it from today and keep the past, or delete all of it.' : 'It leaves your totals.',
      icon: came ? 'help' : 'trash',
      danger: !came,
      stay: came ? 'Go back' : 'Keep it',
      answers: came
        ? [all, { label: 'Stop from today', onPress: () => void finish(() => saveIncome(from.id, { ...input, ended_on: shiftISODate(today, 1) }), 'Stopped') }]
        : [all],
    });
  };

  return (
    <AmountForm
      title={from ? 'Edit money in' : 'I got money'}
      right={from && <IconButton icon="trash-outline" label="Delete" tone="bad" onPress={remove} testID="income-delete" />}
      typed={typed}
      onType={setTyped}
      unit={input.currency}
      problem={problem}
      saveLabel="Save"
      onSave={save}
      busy={busy}
    >
      <View style={s.chips}>
        {NAMES.map((n) => (
          <Chip
            key={n}
            label={n}
            selected={n === name}
            onPress={() => {
              setName(n);
              if (!from) setRepeats(MONTHLY.includes(n) ? 'monthly' : 'once');
            }}
            testID={`income-${n}`}
          />
        ))}
      </View>
      <Field
        label="Or type where it came from"
        value={name}
        onChangeText={setName}
        placeholder="Freelance work"
        autoCapitalize="sentences"
        returnKeyType="done"
        maxLength={80}
        testID="income-name"
      />

      <Text kind="label" tone="soft">Does it come again?</Text>
      <Segmented options={REPEATS} value={repeats} onChange={setRepeats} />

      <Text kind="label" tone="soft">{repeating ? 'First time' : 'When'}</Text>
      <DayPicker value={on} onChange={setOn} title={repeating ? 'The first time it comes' : 'When does it come?'} testID="income-day" />
      {repeats === 'monthly' && (
        <Text kind="small" tone="muted">Then on the {input.anchor_day ? dayName(input.anchor_day) : ordinal(on)} of every month, by itself.</Text>
      )}

      <Text kind="label" tone="soft">Where did it go?</Text>
      <MethodPicker value={method} onChange={setMethod} any />

      <View>
        <PickRow
          icon="shield-checkmark-outline"
          label="It will surely come"
          right={<Toggle on={sure} onChange={setSure} label="It will surely come" />}
        />
        <PickRow
          icon="eye-off-outline"
          label="Leave it out of my totals"
          right={<Toggle on={excluded} onChange={setExcluded} label="Leave it out of my totals" />}
          last
        />
      </View>
    </AmountForm>
  );
}

const useStyles = themed(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
