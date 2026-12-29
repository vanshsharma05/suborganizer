import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import { nextBill } from '@/src/cards';
import { toTyped } from '@/src/keypad';
import { useLedger } from '@/src/ledger';
import { methodIcon, type PaymentMethod } from '@/src/payment-methods';
import { DayPicker } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, useClose } from '@/src/ui';
import { useCheck } from '@/src/use-check';
import { holdsMoney, isCredit, keptApart } from '@/src/wallet';

/**
 * Money that changes place without being spent: cash from an ATM, one bank to
 * another, or a card bill. What was bought on the card was written down already.
 */
export default function Move() {
  const s = useStyles();
  const close = useClose();
  const params = useLocalSearchParams<{ from?: string; to?: string }>();
  const { pockets, currency, today, moveMoney } = useLedger();
  const { done } = usePopup();
  const check = useCheck();

  const places = pockets.map((p) => p.method).filter((m) => holdsMoney(m) || keptApart(m));
  const cards = pockets.map((p) => p.method).filter(isCredit);
  /** Opened from a bill, so only cards are offered. */
  const billing = cards.some((m) => m.label === params.to);
  const targets = billing ? cards : [...places, ...cards];
  const named = (label: string | undefined, list: readonly PaymentMethod[]) => list.find((m) => m.label === label)?.label;

  const [from, setFrom] = useState(() =>
    named(params.from, places)
    ?? places.find((m) => m.kind === 'bank' && m.balance !== null && m.label !== params.to)?.label
    ?? places.find((m) => m.kind === 'bank' && m.label !== params.to)?.label
    ?? places.find((m) => m.label !== params.to)?.label);
  const [to, setTo] = useState(() => named(params.to, targets) ?? targets.find((m) => m.label !== from)?.label);
  const [typed, setTyped] = useState(() => {
    const bill = pockets.find((p) => p.method.label === params.to && isCredit(p.method));
    return toTyped(nextBill(bill?.bills ?? [])?.left ?? Math.max(0, bill?.now ?? 0));
  });
  const [on, setOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const paying = cards.some((m) => m.label === to);

  /** Picking the same place twice swaps them, which is what was meant. */
  const pickFrom = (label: string): void => {
    if (label === to) setTo(from);
    setFrom(label);
  };
  const pickTo = (label: string): void => {
    if (label === from) setFrom(to && named(to, places) ? to : places.find((m) => m.label !== label)?.label);
    setTo(label);
  };

  const next = (): void => {
    if (!from || !to || from === to) return setProblem('Pick two different places. You can add one in your wallet.');
    check(
      { kind: 'moved', amount: Number(typed), name: '', on, due: null, method: from, to, category: 'Other' },
      () => void save(from, to),
    );
  };
  const save = async (out: string, into: string): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await moveMoney({ from_method: out, to_method: into, amount: Number(typed), currency, moved_on: on });
      done(paying ? 'Bill paid' : 'Moved', paying ? 'paid' : 'moved');
      close();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
      setBusy(false);
    }
  };

  const chips = (list: readonly PaymentMethod[], value: string | undefined, onPick: (label: string) => void, side: string) => (
    <View style={s.chips}>
      {list.map((m) => (
        <Chip
          key={m.id}
          label={m.label}
          icon={methodIcon(m.label, list)}
          selected={m.label === value}
          onPress={() => onPick(m.label)}
          testID={`${side}-${m.label}`}
        />
      ))}
    </View>
  );

  return (
    <AmountForm
      title={paying ? 'Pay a card bill' : 'I moved money'}
      typed={typed}
      onType={setTyped}
      unit={currency}
      problem={problem}
      saveLabel={paying ? 'I paid it' : 'Save'}
      onSave={next}
      busy={busy}
    >
      <Text kind="label" tone="soft">{billing ? 'Paid from' : 'Out of'}</Text>
      {chips(places, from, pickFrom, 'from')}
      <Text kind="label" tone="soft">{billing ? 'Which card' : 'Into'}</Text>
      {chips(targets, to, pickTo, 'to')}
      <Text kind="label" tone="soft">When</Text>
      <DayPicker value={on} onChange={setOn} title="Which day?" latest={today} />
      <Text kind="small" tone="muted">
        {paying
          ? 'This is not counted as spending again. What you bought on the card already was.'
          : 'Moving money is not spending, so your totals stay the same.'}
      </Text>
    </AmountForm>
  );
}

const useStyles = themed(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
