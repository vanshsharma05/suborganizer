import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { AmountEntry } from '@/src/keypad';
import { dayLabel, ordinal, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { Press } from '@/src/motion';
import { methodIcon, type MethodKind, type PaymentMethod } from '@/src/payment-methods';
import { PickRow } from '@/src/pickers';
import { usePopup, type Outcome } from '@/src/popup';
import { Pouch } from '@/src/pouch';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Button, Card, Chip, Field, Header, Notice, Row, Screen, SectionTitle, Segmented, Sheet } from '@/src/ui';
import { holdsMoney, isCredit, setOn, type Pocket } from '@/src/wallet';

/** What the panel at the bottom is asking. */
type Panel = { ask: 'add' } | { ask: 'about' | 'amount' | 'day'; id: string };

const SHOWN_TRANSFERS = 4;

/** Every place someone keeps money or pays from, and what is in each. */
export default function Wallet() {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { ask, done } = usePopup();
  const {
    methods, pockets, transfers, today, currency, money, convert, refresh, changeMethod, addMethod, removeMethod, undoMove,
  } = useLedger();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const bills = pockets.filter((p) => isCredit(p.method) && (p.now ?? 0) > 0);
  const ways = pockets.filter((p) => !holdsMoney(p.method) && !isCredit(p.method));
  const current = panel && 'id' in panel ? pockets.find((p) => p.method.id === panel.id) : undefined;
  const banks = methods.filter((m) => m.kind === 'bank');

  /** Changes made while the panel stays open show for themselves. */
  const run = (work: Promise<unknown>, said?: string, what?: Outcome): void => {
    setProblem(null);
    work.then(() => said && done(said, what), (e: unknown) => {
      setPanel(null);
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
    });
  };
  const open = ({ method, now }: Pocket): void =>
    setPanel({ ask: now === null && (holdsMoney(method) || isCredit(method)) ? 'amount' : 'about', id: method.id });

  const saveAmount = ({ method }: Pocket, amount: number): void => {
    const next = isCredit(method) && method.due_day === null;
    setPanel(next ? { ask: 'day', id: method.id } : null);
    run(changeMethod(method.id, { balance: amount }), next ? undefined : 'Saved');
  };
  const remove = (method: PaymentMethod): void => {
    setPanel(null);
    ask({
      title: `Remove ${method.label}?`,
      body: holdsMoney(method) || isCredit(method)
        ? 'Its amount leaves your wallet. Past payments keep the name.'
        : 'Past payments keep the name.',
      icon: 'trash',
      danger: true,
      stay: 'Keep it',
      answers: [{ label: 'Remove', onPress: () => run(removeMethod(method.id), 'Removed', 'deleted') }],
    });
  };
  const add = (label: string, kind: MethodKind, debit: boolean): void => {
    run(addMethod(label, kind).then(async (made) => {
      if (debit && banks[0]) await changeMethod(made.id, { bank_id: banks[0].id });
      setPanel({ ask: holdsMoney(made) || (kind === 'card' && !debit) ? 'amount' : 'about', id: made.id });
    }));
  };
  const undo = (id: string, amount: string): void => ask({
    title: `Undo ${amount}?`,
    body: 'The money goes back to where it was.',
    icon: 'arrow-undo',
    stay: 'Keep it',
    answers: [{ label: 'Undo', onPress: () => run(undoMove(id), 'Undone', 'undone') }],
  });

  const title =
    panel?.ask === 'add' ? 'What do you want to add?'
    : !current ? undefined
    : panel?.ask === 'day' ? `Which day is the ${current.method.label} bill due?`
    : panel?.ask === 'about' ? current.method.label
    : isCredit(current.method) ? `How much do you owe on ${current.method.label}?`
    : `How much is in ${current.method.label}?`;

  return (
    <Screen header={<Header title="Wallet" />} onRefresh={refresh}>
      <Pouch all={pockets} width={width - GUTTER * 2} onCard={open} />
      {problem && <View style={s.gap}><Notice text={problem} /></View>}
      <View style={s.pair}>
        <Button label="Move money" icon="swap-horizontal" onPress={() => router.push('/move')} style={s.half} testID="wallet-move" />
        <Button label="Add" look="soft" icon="add" onPress={() => setPanel({ ask: 'add' })} style={s.half} testID="wallet-add" />
      </View>

      {bills.length > 0 && (
        <>
          <SectionTitle title="Card bills" />
          <Card style={s.list}>
            {bills.map((p, i) => (
              <Row
                key={p.method.id}
                lead={<View style={[s.icon, s.warm]}><Ionicons name="card" size={22} color={color.ember} /></View>}
                title={money(p.now!)}
                detail={`${p.method.label}, ${p.due ? `by ${shortDay(p.due)}` : 'no date yet'}`}
                right={(
                  <Press onPress={() => router.push({ pathname: '/move', params: { to: p.method.label } })} style={s.pay} label={`Pay ${p.method.label}`} testID={`pay-${p.method.label}`}>
                    <Text kind="label" style={s.payText}>Pay</Text>
                  </Press>
                )}
                last={i === bills.length - 1}
              />
            ))}
          </Card>
        </>
      )}

      {ways.length > 0 && (
        <>
          <SectionTitle title="Ways you pay" />
          <Card style={s.list}>
            {ways.map((p, i) => (
              <Row
                key={p.method.id}
                lead={<View style={s.icon}><Ionicons name={methodIcon(p.method.label, methods)} size={22} color={color.accent} /></View>}
                title={p.method.label}
                detail={p.bank ? `Comes out of ${p.bank.label}` : 'Say which bank it comes out of'}
                right={<Ionicons name="chevron-forward" size={20} color={color.faint} />}
                onPress={() => open(p)}
                last={i === ways.length - 1}
                testID={`way-${p.method.label}`}
              />
            ))}
          </Card>
        </>
      )}

      {transfers.length > 0 && (
        <>
          <SectionTitle title="Moved lately" />
          <Card style={s.list}>
            {transfers.slice(0, SHOWN_TRANSFERS).map((t, i, list) => {
              const amount = money(convert(t.amount, t.currency));
              return (
                <Row
                  key={t.id}
                  title={amount}
                  detail={`${t.from_method} to ${t.to_method}, ${dayLabel(t.moved_on, today)}`}
                  right={<Press onPress={() => undo(t.id, amount)} hitSlop={14}><Text kind="label" tone="accent">Undo</Text></Press>}
                  last={i === list.length - 1}
                />
              );
            })}
          </Card>
        </>
      )}

      <Sheet open={panel !== null} onClose={() => setPanel(null)} title={title}>
        {panel?.ask === 'add' && <NewMethod taken={methods.map((m) => m.label.toLowerCase())} rupees={currency === 'INR'} onAdd={add} />}
        {current && panel?.ask === 'amount' && (
          <AmountEntry
            key={current.method.id}
            value={Math.max(0, current.now ?? 0)}
            currency={currency}
            saveLabel="Save"
            zero
            onSave={(amount) => saveAmount(current, amount)}
          />
        )}
        {current && panel?.ask === 'day' && (
          <DayGrid
            value={current.method.due_day}
            onPick={(day) => {
              setPanel(null);
              run(changeMethod(current.method.id, { due_day: day }), day ? 'We will remind you' : 'Saved');
            }}
          />
        )}
        {current && panel?.ask === 'about' && (
          <About
            pocket={current}
            banks={banks}
            onAsk={(next) => setPanel({ ask: next, id: current.method.id })}
            onChange={(patch) => run(changeMethod(current.method.id, patch))}
            onMove={() => {
              setPanel(null);
              router.push({ pathname: '/move', params: { [isCredit(current.method) ? 'to' : 'from']: current.method.label } });
            }}
            onRemove={methods.length > 1 ? () => remove(current.method) : undefined}
          />
        )}
      </Sheet>
    </Screen>
  );
}

/** One place or card, and everything that can be changed about it. */
function About({ pocket, banks, onAsk, onChange, onMove, onRemove }: {
  pocket: Pocket;
  banks: readonly PaymentMethod[];
  onAsk: (next: 'amount' | 'day') => void;
  onChange: (patch: { bank_id: string | null }) => void;
  onMove: () => void;
  onRemove?: () => void;
}) {
  const s = useStyles();
  const { money, today } = useLedger();
  const { method, now, bank, due } = pocket;
  const credit = isCredit(method);
  const holds = credit || holdsMoney(method);
  const since = setOn(method);

  return (
    <>
      {holds && now !== null && (
        <View>
          <Text kind="hero" center numberOfLines={1} adjustsFontSizeToFit>{now < 0 ? '−' : ''}{money(Math.abs(now))}</Text>
          <Text tone="soft" center>
            {credit
              ? due ? `Pay by ${dayLabel(due, today)}` : now > 0 ? 'You owe this' : 'Nothing to pay'
              : since ? `Counted from what you set ${dayLabel(since, today).toLowerCase()}` : ''}
          </Text>
        </View>
      )}
      {(!credit || (now ?? 0) > 0) && holds && (
        <Button label={credit ? 'Pay this bill' : 'Move money out of it'} icon={credit ? 'checkmark' : 'swap-horizontal'} onPress={onMove} testID="about-move" />
      )}
      {method.kind === 'card' && (
        <Segmented
          options={[{ value: 'later', label: 'I pay later' }, { value: 'now', label: 'From my bank' }]}
          value={credit ? 'later' : 'now'}
          onChange={(v) => {
            if (v === 'later') onChange({ bank_id: null });
            else if (banks[0]) onChange({ bank_id: banks[0].id });
          }}
        />
      )}
      {!holds && (
        <>
          <Text kind="strong">Which bank does it come out of?</Text>
          {banks.length > 0 ? (
            <View style={s.chips}>
              {banks.map((b) => (
                <Chip key={b.id} label={b.label} icon="business" selected={b.id === bank?.id} onPress={() => onChange({ bank_id: b.id })} testID={`bank-${b.label}`} />
              ))}
            </View>
          ) : <Text tone="soft">Add your bank first, and what you pay with {method.label} is taken off it.</Text>}
        </>
      )}
      {holds && (
        <Card style={s.list}>
          <PickRow icon="create-outline" label={credit ? 'Change what I owe' : 'Change the amount'} onPress={() => onAsk('amount')} last={!credit} testID="about-amount" />
          {credit && (
            <PickRow
              icon="calendar-outline"
              label="Bill is due"
              value={method.due_day ? `on the ${dayName(method.due_day)}` : 'Not set'}
              onPress={() => onAsk('day')}
              last
              testID="about-day"
            />
          )}
        </Card>
      )}
      {onRemove && <Button label={`Remove ${method.label}`} look="danger" onPress={onRemove} testID="wallet-remove" />}
    </>
  );
}

/** "5th", from any month with 31 days. */
const dayName = (day: number): string => ordinal(`2026-01-${String(day).padStart(2, '0')}`);

function DayGrid({ value, onPick }: { value: number | null; onPick: (day: number | null) => void }) {
  const s = useStyles();
  return (
    <>
      <View style={s.days}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
          <Press key={day} onPress={() => onPick(day)} scale={0.88} selected={day === value} label={dayName(day)} style={s.cell} testID={`day-${day}`}>
            <View style={[s.day, day === value && s.dayOn]}>
              <Text kind="strong" tone={day === value ? 'onFill' : 'ink'} maxFontSizeMultiplier={1.1}>{day}</Text>
            </View>
          </Press>
        ))}
      </View>
      <Text tone="soft" center>It is on your card statement. We remind you 3 days before.</Text>
      <Button label="I will add it later" look="plain" onPress={() => onPick(value)} />
    </>
  );
}

const KINDS = [
  { id: 'bank', label: 'Bank', icon: 'business', kind: 'bank', names: ['SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak', 'PNB'] },
  { id: 'credit', label: 'Credit card', icon: 'card', kind: 'card', names: ['HDFC card', 'SBI card', 'ICICI card', 'Axis card', 'Amex'] },
  { id: 'upi', label: 'UPI app', icon: 'phone-portrait', kind: 'upi', names: ['GPay', 'PhonePe', 'Paytm', 'BHIM'] },
  { id: 'debit', label: 'Debit card', icon: 'card-outline', kind: 'card', names: ['SBI debit card', 'HDFC debit card', 'ICICI debit card'] },
  { id: 'cash', label: 'Cash', icon: 'cash', kind: 'cash', names: ['Cash at home', 'Savings box'] },
  { id: 'wallet', label: 'Wallet', icon: 'wallet', kind: 'wallet', names: ['Paytm Wallet', 'Amazon Pay'] },
] as const;

/** What it is first, then its name. A usual name takes one tap. */
function NewMethod({ taken, rupees, onAdd }: {
  taken: readonly string[];
  /** The suggested names are Indian ones. */
  rupees: boolean;
  onAdd: (label: string, kind: MethodKind, debit: boolean) => void;
}) {
  const s = useStyles();
  const [picked, setPicked] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const name = label.trim();
  const used = taken.includes(name.toLowerCase());
  const add = (as: string): void => {
    setBusy(true);
    onAdd(as, picked.kind, picked.id === 'debit');
  };

  return (
    <>
      <View style={s.chips}>
        {KINDS.map((k) => (
          <Chip key={k.id} label={k.label} icon={k.icon} selected={k.id === picked.id} onPress={() => setPicked(k)} testID={`kind-${k.id}`} />
        ))}
      </View>
      {rupees && (
        <>
          <Text kind="strong">Tap yours</Text>
          <View style={s.chips}>
            {picked.names.filter((n) => !taken.includes(n.toLowerCase())).map((n) => (
              <Chip key={n} label={n} role="button" onPress={() => !busy && add(n)} testID={`name-${n}`} />
            ))}
          </View>
        </>
      )}
      <Field
        label={rupees ? 'Or type its name' : 'Name'}
        value={label}
        onChangeText={setLabel}
        placeholder={picked.label}
        autoCapitalize="words"
        maxLength={40}
        returnKeyType="done"
        testID="method-name"
      />
      {used && <Text kind="small" tone="warn">You already have one called {name}.</Text>}
      <Button label="Add" onPress={() => add(name)} busy={busy} disabled={name === '' || used} testID="method-save" />
    </>
  );
}

const useStyles = themed((t) => ({
  gap: { marginTop: 14 },
  pair: { flexDirection: 'row', gap: 10, marginTop: 14 },
  half: { flex: 1 },
  list: { paddingVertical: 4 },
  icon: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  warm: { backgroundColor: t.color.emberTint },
  pay: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: radius.pill, backgroundColor: t.color.orange },
  payText: { color: t.color.onOrange },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  days: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', height: 50, alignItems: 'center', justifyContent: 'center' },
  day: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.card },
  dayOn: { backgroundColor: t.color.fill },
}));
