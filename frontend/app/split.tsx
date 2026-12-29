import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { AmountForm } from '@/src/amount-form';
import { guessCategory } from '@/src/guess-category';
import { useLedger } from '@/src/ledger';
import { peopleIn, personKey } from '@/src/loans';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { DayPicker, MethodPicker } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { shares } from '@/src/split';
import { Text } from '@/src/text';
import { radius, themed } from '@/src/theme';
import { Chip, Field, IconButton, useClose } from '@/src/ui';

const SUGGESTED = 8;

/**
 * One bill, several people. Only the owner's own share counts as their
 * spending; everyone else's is money owed.
 */
export default function Split() {
  const s = useStyles();
  const close = useClose();
  const { loans, methods, expenses, currency, today, money, saveExpense, removeExpense, saveLoans } = useLedger();
  const { done } = usePopup();

  const [typed, setTyped] = useState('');
  const [what, setWhat] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [including, setIncluding] = useState(true);
  /** Who paid the whole bill. Null for the owner. */
  const [payer, setPayer] = useState<string | null>(null);
  const [on, setOn] = useState(today);
  const [method, setMethod] = useState<string | null>(() => {
    const used = methodLabel(expenses[0]?.payment_method);
    return used === NO_METHOD ? methods[0]?.label ?? null : used;
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The first half once it is saved, so trying again changes it and adds no other. */
  const spent = useRef<string | null>(null);

  /** Friends written down before, most recent first. */
  const friends = useMemo(() => [...peopleIn(loans).values()].slice(0, SUGGESTED), [loans]);
  const offered = [...friends, ...people.filter((p) => !friends.includes(p))];

  const [mine = 0, ...theirs] = shares(Number(typed), people.length + 1);
  const equal = shares(Number(typed), people.length);
  const each = including ? theirs : equal;
  const own = including ? mine : 0;

  const toggle = (person: string): void => {
    if (payer === person) setPayer(null);
    setPeople((had) => (had.includes(person) ? had.filter((p) => p !== person) : [...had, person]));
  };
  const add = (): void => {
    const typedName = name.trim();
    if (typedName === '') return;
    const known = offered.find((p) => personKey(p) === personKey(typedName)) ?? typedName;
    if (!people.includes(known)) setPeople([...people, known]);
    setName('');
  };

  const save = async (): Promise<void> => {
    if (name.trim() !== '') return setProblem(`Add ${name.trim()} first, or clear the name.`);
    if (people.length === 0) return setProblem('Pick who shared it with you.');
    setBusy(true);
    setProblem(null);
    const title = what.trim() || 'Shared bill';
    const loan = { currency, given_on: on, due_on: null, note: title, closed_on: null };
    try {
      if (own > 0) {
        spent.current = await saveExpense(spent.current, {
          merchant: title, amount: own, currency, spent_on: on, category: guessCategory(title) ?? 'Other',
          // A friend paid, so nothing has left the wallet yet.
          payment_method: payer ? null : method, for_work: false, excluded: false, posted_on: null, message_id: null, notes: null,
        });
      }
      else if (spent.current) {
        await removeExpense(spent.current);
        spent.current = null;
      }
      await saveLoans(payer
        ? [{ ...loan, person: payer, direction: 'borrowed', amount: own, payment_method: null }]
        : people.flatMap((person, i) => (each[i] > 0 ? [{ ...loan, person, direction: 'lent' as const, amount: each[i], payment_method: method }] : [])));
      done('Split and saved');
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const summary =
    people.length === 0 || !Number(typed) ? null
    : payer ? `You owe ${payer} ${money(own)}`
    : people.length === 1 ? `${people[0]} owes you ${money(each[0])}`
    : `Each of them owes you ${money(each[each.length - 1])}`;

  return (
    <AmountForm
      title="Split a bill"
      typed={typed}
      onType={setTyped}
      unit={currency}
      problem={problem}
      saveLabel="Split it"
      onSave={() => void save()}
      busy={busy}
    >
      {summary && (
        <Animated.View entering={FadeIn.duration(200)} style={s.summary}>
          <Text kind="strong" tone="accent" center testID="split-summary">{summary}</Text>
          {own > 0 && !payer && <Text kind="small" tone="soft" center>Your own share is {money(own)}</Text>}
        </Animated.View>
      )}

      <Text kind="label" tone="soft">Who shared it?</Text>
      <Animated.View layout={LinearTransition.duration(200)} style={s.chips}>
        <Chip
          label="Me"
          icon={including ? 'checkmark' : undefined}
          selected={including}
          role="button"
          onPress={() => {
            // Someone who had no share owes nothing to the one who paid.
            if (including) setPayer(null);
            setIncluding(!including);
          }}
          testID="split-me"
        />
        {offered.map((p) => (
          <Chip key={p} label={p} icon={people.includes(p) ? 'checkmark' : undefined} selected={people.includes(p)} role="button" onPress={() => toggle(p)} testID={`split-${p}`} />
        ))}
      </Animated.View>
      <View style={s.add}>
        <View style={s.fill}>
          <Field
            label="Someone else"
            value={name}
            onChangeText={setName}
            onSubmitEditing={add}
            placeholder="Type a name"
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            submitBehavior="submit"
            maxLength={60}
            testID="split-name"
          />
        </View>
        {name.trim() !== '' && (
          <IconButton
            icon="add"
            label="Add them"
            onPress={() => {
              add();
              Keyboard.dismiss();
            }}
            testID="split-add"
          />
        )}
      </View>

      {people.length > 0 && including && (
        <>
          <Text kind="label" tone="soft">Who paid the bill?</Text>
          <View style={s.chips}>
            <Chip label="I did" selected={payer === null} onPress={() => setPayer(null)} testID="payer-me" />
            {people.map((p) => <Chip key={p} label={p} selected={payer === p} onPress={() => setPayer(p)} testID={`payer-${p}`} />)}
          </View>
        </>
      )}

      <Field
        label="What was it for?"
        value={what}
        onChangeText={setWhat}
        placeholder="Dinner, cab, Goa trip"
        autoCapitalize="sentences"
        returnKeyType="done"
        maxLength={80}
        testID="split-what"
      />

      {!payer && (
        <>
          <Text kind="label" tone="soft">Paid with</Text>
          <MethodPicker value={method} onChange={setMethod} />
        </>
      )}

      <Text kind="label" tone="soft">When</Text>
      <DayPicker value={on} onChange={setOn} title="When was it?" latest={today} testID="split-day" />
    </AmountForm>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  summary: { gap: 2, padding: 14, borderRadius: radius.md, backgroundColor: t.color.tint },
}));
