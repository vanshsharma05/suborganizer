import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import type { Expense } from '@/src/api';
import { categoryOf, type CategoryId } from '@/src/categories';
import { shiftISODate } from '@/src/dates';
import { DateSheet } from '@/src/date-sheet';
import { guessCategory } from '@/src/guess-category';
import { toTyped } from '@/src/keypad';
import { dayLabel } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { CategoryPicker, MethodPicker, PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { plainName } from '@/src/services';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, Empty, Field, Header, IconButton, Toggle, useClose } from '@/src/ui';

/** Opens the right payment before the form exists, so it never starts blank. */
export default function Add() {
  const s = useStyles();
  const { id, like } = useLocalSearchParams<{ id?: string; like?: string }>();
  const { expenses, ready } = useLedger();
  const close = useClose();
  const from = expenses.find((e) => e.id === (id ?? like));

  if (id && !from) {
    return (
      <View style={s.page}>
        <Header title="Edit spend" close="close" />
        {ready && (
          <Empty icon="help-circle" title="This payment is gone" body="It may have been deleted on another phone." action="Go back" onAction={close} />
        )}
      </View>
    );
  }
  return <Form key={from?.id ?? 'new'} from={from} editing={id !== undefined} />;
}

function Form({ from, editing }: { from?: Expense; editing: boolean }) {
  const s = useStyles();
  const close = useClose();
  const { expenses, methods, currency, today, saveExpense, removeExpense } = useLedger();
  const { ask, done } = usePopup();

  const [typed, setTyped] = useState(() => toTyped(from?.amount ?? 0));
  const [name, setName] = useState(from?.merchant ?? '');
  const [category, setCategory] = useState<CategoryId>(categoryOf(from?.category).id);
  /** Once someone picks a category, their choice stops being replaced. */
  const [picked, setPicked] = useState(from !== undefined);
  const [method, setMethod] = useState<string | null>(() => {
    const label = methodLabel((from ?? expenses[0])?.payment_method);
    return label === NO_METHOD ? methods[0]?.label ?? null : label;
  });
  const [on, setOn] = useState(editing && from ? from.spent_on : today);
  const [forWork, setForWork] = useState(from?.for_work ?? false);
  const [choosingDay, setChoosingDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const unit = from?.currency ?? currency;
  const amount = Number(typed);
  const yesterday = shiftISODate(today, -1);

  /** Names used before that fit what has been typed so far. */
  const suggestions = useMemo(() => {
    const wanted = plainName(name);
    const seen = new Set<string>();
    const out: Expense[] = [];
    for (const e of expenses) {
      const own = plainName(e.merchant);
      if (own === wanted || seen.has(own) || !own.includes(wanted)) continue;
      seen.add(own);
      out.push(e);
      if (out.length === 4) break;
    }
    return out;
  }, [expenses, name]);

  const rename = (next: string): void => {
    setName(next);
    if (picked) return;
    const before = expenses.find((e) => plainName(e.merchant) === plainName(next) && next.trim() !== '');
    setCategory(before ? categoryOf(before.category).id : guessCategory(next) ?? 'Other');
  };

  const reuse = (e: Expense): void => {
    Keyboard.dismiss();
    setName(e.merchant);
    setCategory(categoryOf(e.category).id);
    const label = methodLabel(e.payment_method);
    if (label !== NO_METHOD) setMethod(label);
    if (!typed) setTyped(toTyped(e.amount));
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await saveExpense(editing && from ? from.id : null, {
        merchant: name.trim() || categoryOf(category).label,
        amount,
        currency: unit,
        spent_on: on,
        category,
        payment_method: method,
        for_work: forWork,
        notes: from?.notes ?? null,
      });
      done('Saved');
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const remove = (): void => {
    if (!from) return;
    ask({
      title: `Delete ${from.merchant}?`,
      body: 'This payment is removed from your totals and reports.',
      icon: 'trash',
      danger: true,
      stay: 'Keep it',
      answers: [{
        label: 'Delete',
        onPress: () => {
          removeExpense(from.id).then(() => {
            done('Deleted', 'deleted');
            close();
          }, (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not delete that.'));
        },
      }],
    });
  };

  return (
    <>
      <AmountForm
        title={editing ? 'Edit spend' : 'I spent'}
        right={editing && <IconButton icon="trash-outline" label="Delete" tone="bad" onPress={remove} testID="add-delete" />}
        typed={typed}
        onType={setTyped}
        unit={unit}
        problem={problem}
        saveLabel="Save"
        onSave={() => void save()}
        busy={busy}
      >
        <Field
          label="What was it for?"
          value={name}
          onChangeText={rename}
          placeholder="Lunch, petrol, groceries"
          autoCapitalize="sentences"
          returnKeyType="done"
          maxLength={80}
          testID="add-name"
        />
        {!editing && suggestions.length > 0 && (
          <View style={s.chips}>
            {suggestions.map((e) => (
              <Chip key={e.id} label={e.merchant} role="button" onPress={() => reuse(e)} />
            ))}
          </View>
        )}

        <Text kind="label" tone="soft">Paid with</Text>
        <MethodPicker value={method} onChange={setMethod} />

        <Text kind="label" tone="soft">Category</Text>
        <CategoryPicker
          value={category}
          onChange={(next) => {
            setPicked(true);
            setCategory(next);
          }}
        />

        <Text kind="label" tone="soft">When</Text>
        <View style={s.chips}>
          <Chip label="Today" selected={on === today} onPress={() => setOn(today)} />
          <Chip label="Yesterday" selected={on === yesterday} onPress={() => setOn(yesterday)} />
          <Chip
            label={on === today || on === yesterday ? 'Another day' : dayLabel(on, today)}
            icon="calendar-outline"
            selected={on !== today && on !== yesterday}
            onPress={() => setChoosingDay(true)}
            testID="add-day"
          />
        </View>

        <PickRow
          icon="briefcase-outline"
          label="For work, to claim back"
          right={<Toggle on={forWork} onChange={setForWork} label="For work" />}
          last
        />
      </AmountForm>

      <DateSheet
        open={choosingDay}
        value={on}
        latest={today}
        title="When did you pay?"
        onClose={() => setChoosingDay(false)}
        onPick={setOn}
      />
    </>
  );
}

const useStyles = themed((t) => ({
  page: { flex: 1, backgroundColor: t.color.page },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
