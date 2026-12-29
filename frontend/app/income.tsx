import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import type { Income, IncomeInput } from '@/src/api';
import { shiftISODate } from '@/src/dates';
import { DateSheet } from '@/src/date-sheet';
import { incomeDates } from '@/src/income';
import { toTyped } from '@/src/keypad';
import { dayLabel, ordinal } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { MethodPicker } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, Empty, Field, Header, IconButton, Screen, Segmented, useClose } from '@/src/ui';

const NAMES = ['Salary', 'Pocket money', 'Business', 'Rent', 'Gift', 'Refund'] as const;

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
  return <Form key={from?.id ?? 'new'} from={from} />;
}

function Form({ from }: { from?: Income }) {
  const s = useStyles();
  const close = useClose();
  const { methods, incomes, currency, today, saveIncome, changeIncomeFrom, removeIncome } = useLedger();
  const { ask, done } = usePopup();

  const [typed, setTyped] = useState(() => toTyped(from?.amount ?? 0));
  const [name, setName] = useState(from?.name ?? (incomes.length === 0 ? 'Salary' : ''));
  const [repeats, setRepeats] = useState<Income['repeats']>(from?.repeats ?? (incomes.length === 0 ? 'monthly' : 'once'));
  const [on, setOn] = useState(from?.starts_on ?? today);
  const [method, setMethod] = useState<string | null>(() => {
    const used = methodLabel((from ?? incomes[0])?.payment_method);
    // Most money arrives in a bank account.
    return used !== NO_METHOD ? used : methods.find((m) => m.kind === 'bank')?.label ?? methods[0]?.label ?? null;
  });
  const [choosingDay, setChoosingDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const yesterday = shiftISODate(today, -1);
  const repeating = repeats !== 'once';

  const finish = async (work: () => Promise<void>, said = 'Saved'): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      done(said, said === 'Deleted' ? 'trash' : undefined);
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
    repeats,
    ended_on: from?.ended_on ?? null,
    payment_method: method,
  };

  const save = (): void => {
    const [next] = from ? incomeDates(from, shiftISODate(today, 1), shiftISODate(today, 400)) : [];
    const came = from !== undefined && from.repeats !== 'once' && from.starts_on <= today;
    if (!from || !came || !next || from.amount === input.amount) return void finish(() => saveIncome(from?.id ?? null, input));

    // A raise must not rewrite what was earned last year.
    ask({
      title: 'From when?',
      body: `Use the new amount from ${dayLabel(next, today)}, or for past ones too?`,
      icon: 'calendar',
      stay: 'Go back',
      answers: [
        { label: 'All of them', onPress: () => void finish(() => saveIncome(from.id, input)) },
        { label: `From ${dayLabel(next, today)}`, onPress: () => void finish(() => changeIncomeFrom(from.id, next, input)) },
      ],
    });
  };

  const remove = (): void => {
    if (!from) return;
    const came = from.repeats !== 'once' && from.starts_on <= today && !from.ended_on;
    const all = { label: came ? 'Delete all of it' : 'Delete', onPress: () => void finish(() => removeIncome(from.id), 'Deleted') };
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
    <>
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
        <View style={s.chips}>
          <Chip label="Today" selected={on === today} onPress={() => setOn(today)} />
          <Chip label="Yesterday" selected={on === yesterday} onPress={() => setOn(yesterday)} />
          <Chip
            label={on === today || on === yesterday ? 'Another day' : dayLabel(on, today)}
            icon="calendar-outline"
            selected={on !== today && on !== yesterday}
            onPress={() => setChoosingDay(true)}
            testID="income-day"
          />
        </View>
        {repeats === 'monthly' && (
          <Text kind="small" tone="muted">Then on the {ordinal(on)} of every month, by itself.</Text>
        )}

        <Text kind="label" tone="soft">Where did it go?</Text>
        <MethodPicker value={method} onChange={setMethod} />
      </AmountForm>

      <DateSheet
        open={choosingDay}
        value={on}
        title={repeating ? 'The first time it comes' : 'When does it come?'}
        onClose={() => setChoosingDay(false)}
        onPick={setOn}
      />
    </>
  );
}

const useStyles = themed(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
