import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { AmountSheet } from '@/src/keypad';
import { dayLabel } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { BigAmount, buzz } from '@/src/motion';
import { guessKind, METHOD_KINDS, methodIcon, type MethodKind, type PaymentMethod } from '@/src/payment-methods';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Button, Card, Chip, Field, Header, Notice, Row, Screen, SectionTitle, Sheet } from '@/src/ui';
import { holdsMoney, pockets, setOn, type Pocket } from '@/src/wallet';

/** Every place someone keeps money or pays from, and what is in each. */
export default function Wallet() {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const {
    methods, expenses, subs, changes, loans, incomes, today, currency, money, convert, refresh,
    setBalance, addMethod, removeMethod,
  } = useLedger();
  const [opened, setOpened] = useState<PaymentMethod | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const all = useMemo(
    () => pockets(methods, { expenses, subs, changes, loans, incomes, today, convert }),
    [methods, expenses, subs, changes, loans, incomes, today, convert],
  );
  const held = all.filter((p) => holdsMoney(p.method));
  const ways = all.filter((p) => !holdsMoney(p.method));
  const known = held.filter((p) => p.now !== null);
  const bank = known.find((p) => p.method.kind === 'bank');

  const run = (work: Promise<void>): void => {
    setProblem(null);
    work.then(() => buzz('success'), (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not save that.'));
  };
  const drop = (method: PaymentMethod): void => {
    setOpened(null);
    run(removeMethod(method.id));
  };

  const note = ({ method, now }: Pocket): string => {
    if (now !== null) return `You set it ${dayLabel(setOn(method)!, today).toLowerCase()}`;
    if (holdsMoney(method)) return 'Tap to say how much is in it';
    if (method.kind === 'upi') return bank ? `Comes out of ${bank.method.label}` : 'Paid from your bank';
    return 'Paid later, so not counted';
  };
  const row = (p: Pocket, i: number, list: readonly Pocket[]) => (
    <Row
      key={p.method.id}
      lead={<View style={s.icon}><Ionicons name={methodIcon(p.method.label, methods)} size={22} color={color.accent} /></View>}
      title={p.method.label}
      detail={note(p)}
      right={p.now === null
        ? <Ionicons name={holdsMoney(p.method) ? 'add' : 'chevron-forward'} size={20} color={color.faint} />
        : <Text kind="heading" tone={p.now < 0 ? 'bad' : 'ink'} tabular>{p.now < 0 ? '−' : ''}{money(Math.abs(p.now))}</Text>}
      onPress={() => setOpened(p.method)}
      last={i === list.length - 1}
      testID={`wallet-${p.method.label}`}
    />
  );
  const current = all.find((p) => p.method.id === opened?.id);

  return (
    <Screen header={<Header title="Wallet" />} onRefresh={refresh}>
      <View style={s.panel}>
        <Text kind="strong" tone="onPanel" center>You have</Text>
        <BigAmount
          value={known.reduce((n, p) => n + p.now!, 0)}
          currency={currency}
          width={width - GUTTER * 2 - 40}
          most={64}
          center
          style={s.total}
        />
        <Text kind="label" tone="onPanel" center style={s.explain}>
          {known.length > 0
            ? 'It moves by itself when you write down a spend, a bill or money you got.'
            : 'Type how much is in your cash and bank once. We keep it up to date from what you write down.'}
        </Text>
      </View>
      {problem && <View style={s.notice}><Notice text={problem} /></View>}

      {held.length > 0 && (
        <>
          <SectionTitle title="Where it is" />
          <Card style={s.list}>{held.map(row)}</Card>
        </>
      )}
      {ways.length > 0 && (
        <>
          <SectionTitle title="Ways you pay" />
          <Card style={s.list}>{ways.map(row)}</Card>
        </>
      )}
      <Button label="Add a card, bank or UPI app" look="soft" icon="add" onPress={() => setAdding(true)} style={s.add} testID="wallet-add" />

      <AmountSheet
        open={opened !== null && holdsMoney(opened)}
        title={`How much is in ${opened?.label}?`}
        value={Math.max(0, current?.now ?? 0)}
        currency={currency}
        saveLabel="Save"
        zero
        onSave={(amount) => {
          setOpened(null);
          run(setBalance(opened!.id, amount));
        }}
        onRemove={methods.length > 1 ? () => drop(opened!) : undefined}
        onClose={() => setOpened(null)}
      />
      <Sheet open={opened !== null && !holdsMoney(opened)} onClose={() => setOpened(null)} title={opened?.label}>
        <Text tone="soft" center>
          {opened?.kind === 'upi'
            ? 'A UPI app pays straight from your bank, so what you spend with it is taken off your bank amount.'
            : 'Most cards are paid later, so spending on this one does not change what you have now.'}
        </Text>
        {methods.length > 1 && <Button label={`Remove ${opened?.label}`} look="danger" onPress={() => drop(opened!)} testID="wallet-remove" />}
        <Text kind="small" tone="muted" center>Past payments keep the name.</Text>
      </Sheet>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add another">
        {adding && (
          <NewMethod
            taken={methods.map((m) => m.label.toLowerCase())}
            onAdd={(label, kind) => {
              setAdding(false);
              run(addMethod(label, kind));
            }}
          />
        )}
      </Sheet>
    </Screen>
  );
}

function NewMethod({ taken, onAdd }: { taken: readonly string[]; onAdd: (label: string, kind: MethodKind) => void }) {
  const s = useStyles();
  const [label, setLabel] = useState('');
  const [picked, setPicked] = useState<MethodKind | null>(null);
  const name = label.trim();
  const kind = picked ?? guessKind(name) ?? 'card';
  const used = taken.includes(name.toLowerCase());

  return (
    <>
      <Field
        label="Name"
        value={label}
        onChangeText={setLabel}
        placeholder="HDFC card, GPay, PhonePe"
        autoCapitalize="words"
        maxLength={40}
        returnKeyType="done"
        testID="method-name"
      />
      <View style={s.chips}>
        {METHOD_KINDS.map((k) => (
          <Chip key={k.id} label={k.label} icon={k.icon} selected={k.id === kind} onPress={() => setPicked(k.id)} />
        ))}
      </View>
      {used && <Text kind="small" tone="warn">You already have one called {name}.</Text>}
      <Button label="Add" onPress={() => onAdd(name, kind)} disabled={name === '' || used} testID="method-save" />
    </>
  );
}

const useStyles = themed((t) => ({
  panel: { gap: 4, padding: 20, paddingBottom: 24, borderRadius: radius.xl, backgroundColor: t.color.panel },
  total: { color: t.color.onPanel },
  explain: { fontWeight: '500' },
  notice: { marginTop: 14 },
  list: { paddingVertical: 4 },
  icon: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  add: { marginTop: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
