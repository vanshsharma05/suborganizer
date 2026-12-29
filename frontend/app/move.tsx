import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { AmountForm } from '@/src/amount-form';
import { DateSheet } from '@/src/date-sheet';
import { shiftISODate } from '@/src/dates';
import { toTyped } from '@/src/keypad';
import { dayLabel } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { methodIcon, type PaymentMethod } from '@/src/payment-methods';
import { usePopup } from '@/src/popup';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Chip, useClose } from '@/src/ui';
import { holdsMoney, isCredit } from '@/src/wallet';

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

  const places = pockets.map((p) => p.method).filter(holdsMoney);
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
    return toTyped(Math.max(0, bill?.now ?? 0));
  });
  const [on, setOn] = useState(today);
  const [choosingDay, setChoosingDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const paying = cards.some((m) => m.label === to);
  const yesterday = shiftISODate(today, -1);

  /** Picking the same place twice swaps them, which is what was meant. */
  const pickFrom = (label: string): void => {
    if (label === to) setTo(from);
    setFrom(label);
  };
  const pickTo = (label: string): void => {
    if (label === from) setFrom(to && named(to, places) ? to : places.find((m) => m.label !== label)?.label);
    setTo(label);
  };

  const save = async (): Promise<void> => {
    if (!from || !to || from === to) return setProblem('Pick two different places. You can add one in your wallet.');
    setBusy(true);
    setProblem(null);
    try {
      await moveMoney({ from_method: from, to_method: to, amount: Number(typed), currency, moved_on: on });
      done(paying ? 'Bill paid' : 'Moved', paying ? 'checkmark' : 'swap-horizontal');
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
    <>
      <AmountForm
        title={paying ? 'Pay a card bill' : 'I moved money'}
        typed={typed}
        onType={setTyped}
        unit={currency}
        problem={problem}
        saveLabel={paying ? 'I paid it' : 'Save'}
        onSave={() => void save()}
        busy={busy}
      >
        <Text kind="label" tone="soft">{billing ? 'Paid from' : 'Out of'}</Text>
        {chips(places, from, pickFrom, 'from')}
        <Text kind="label" tone="soft">{billing ? 'Which card' : 'Into'}</Text>
        {chips(targets, to, pickTo, 'to')}
        <Text kind="label" tone="soft">When</Text>
        <View style={s.chips}>
          <Chip label="Today" selected={on === today} onPress={() => setOn(today)} />
          <Chip label="Yesterday" selected={on === yesterday} onPress={() => setOn(yesterday)} />
          <Chip
            label={on === today || on === yesterday ? 'Another day' : dayLabel(on, today)}
            icon="calendar-outline"
            selected={on !== today && on !== yesterday}
            onPress={() => setChoosingDay(true)}
          />
        </View>
        <Text kind="small" tone="muted">
          {paying
            ? 'This is not counted as spending again. What you bought on the card already was.'
            : 'Moving money is not spending, so your totals stay the same.'}
        </Text>
      </AmountForm>
      <DateSheet open={choosingDay} value={on} latest={today} title="Which day?" onClose={() => setChoosingDay(false)} onPick={setOn} />
    </>
  );
}

const useStyles = themed(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
