import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import type { Expense } from '@/src/api';
import { categoryOf, type CategoryId } from '@/src/categories';
import { billDay, nextOn } from '@/src/cards';
import { shiftISODate } from '@/src/dates';
import { guessCategory } from '@/src/guess-category';
import { toTyped } from '@/src/keypad';
import { shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { CategoryPicker, DayPicker, MethodPicker, PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { plainName } from '@/src/services';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, Empty, Field, Header, IconButton, Toggle, useClose } from '@/src/ui';
import { useCheck } from '@/src/use-check';
import { isCredit } from '@/src/wallet';

/** Finds the payment before the form exists, so it never starts blank. */
export default function Add() {
  const s = useStyles();
  const { id, method } = useLocalSearchParams<{ id?: string; method?: string }>();
  const { expenses, ready } = useLedger();
  const close = useClose();
  const from = expenses.find((e) => e.id === id);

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
  // A link from outside the app can open this before anything has loaded, so it starts again with the usual answers.
  return <Form key={from?.id ?? `new-${ready}`} from={from} paidWith={method} />;
}

function Form({ from, paidWith }: { from?: Expense; paidWith?: string }) {
  const s = useStyles();
  const close = useClose();
  const { expenses, methods, currency, today, convert, saveExpense, removeExpense, putBack } = useLedger();
  const { ask, done } = usePopup();
  const check = useCheck();

  const [typed, setTyped] = useState(() => toTyped(from?.amount ?? 0));
  const [name, setName] = useState(from?.merchant ?? '');
  const [category, setCategory] = useState<CategoryId>(categoryOf(from?.category).id);
  /** Once someone picks a category, their choice stops being replaced. */
  const [picked, setPicked] = useState(from !== undefined);
  const [method, setMethod] = useState<string | null>(() => {
    if (paidWith) return paidWith;
    const label = methodLabel((from ?? expenses[0])?.payment_method);
    return label === NO_METHOD ? methods[0]?.label ?? null : label;
  });
  const [on, setOn] = useState(from?.spent_on ?? today);
  const [forWork, setForWork] = useState(from?.for_work ?? false);
  const [excluded, setExcluded] = useState(from?.excluded ?? false);
  const [nextBill, setNextBill] = useState(Boolean(from?.posted_on));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const unit = from?.currency ?? currency;
  const amount = Number(typed);
  const chosen = methods.find((m) => m.label === method);
  const made = chosen && isCredit(chosen) ? billDay(chosen) : null;
  /** The day the card's bill for that date is made. */
  const closes = made === null ? null : nextOn(made, on);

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
    if (!picked) setCategory(categoryOf(e.category).id);
    const label = methodLabel(e.payment_method);
    if (label !== NO_METHOD) setMethod(label);
    if (!typed) setTyped(toTyped(convert(e.amount, e.currency)));
  };

  const merchant = name.trim() || categoryOf(category).label;
  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await saveExpense(from?.id ?? null, {
        merchant,
        amount,
        currency: unit,
        spent_on: on,
        category,
        payment_method: method,
        for_work: forWork,
        excluded,
        posted_on: nextBill && closes ? shiftISODate(closes, 1) : null,
        message_id: from?.message_id ?? null,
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
          setBusy(true);
          removeExpense(from.id).then(() => {
            done('Deleted', 'deleted', () => putBack('expenses', from.id));
            close();
          }, (e: unknown) => {
            setProblem(e instanceof Error ? e.message : 'Could not delete that.');
            setBusy(false);
          });
        },
      }],
    });
  };

  return (
    <AmountForm
      title={from ? 'Edit spend' : 'I spent'}
      right={from && <IconButton icon="trash-outline" label="Delete" tone="bad" onPress={remove} testID="add-delete" />}
      typed={typed}
      onType={setTyped}
      unit={unit}
      problem={problem}
      saveLabel="Save"
      onSave={() => (from ? void save() : check(
        { kind: 'spent', amount, name: merchant, on, due: null, method, to: null, category },
        () => void save(),
      ))}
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
      {!from && suggestions.length > 0 && (
        <View style={s.chips}>
          {suggestions.map((e) => (
            <Chip key={e.id} label={e.merchant} role="button" onPress={() => reuse(e)} />
          ))}
        </View>
      )}

      <Text kind="label" tone="soft">Paid with</Text>
      <MethodPicker value={method} onChange={setMethod} />
      {chosen?.kind === 'held' && <Text kind="small" tone="muted">This is not your own money, so it stays out of your totals.</Text>}

      <Text kind="label" tone="soft">Category</Text>
      <CategoryPicker
        value={category}
        onChange={(next) => {
          setPicked(true);
          setCategory(next);
        }}
      />

      <Text kind="label" tone="soft">When</Text>
      <DayPicker value={on} onChange={setOn} title="When did you pay?" latest={today} testID="add-day" />

      <View>
        {closes && (
          <PickRow
            icon="card-outline"
            label={`Put it on the bill after ${shortDay(closes)}`}
            right={<Toggle on={nextBill} onChange={setNextBill} label="Put it on the next bill" />}
          />
        )}
        <PickRow
          icon="briefcase-outline"
          label="For work, to claim back"
          right={<Toggle on={forWork} onChange={setForWork} label="For work" />}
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

const useStyles = themed((t) => ({
  page: { flex: 1, backgroundColor: t.color.page },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
