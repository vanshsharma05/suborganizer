import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { DayGrid } from '@/src/day-grid';
import { AmountEntry } from '@/src/keypad';
import { dayWords, onDay, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { Press } from '@/src/motion';
import { COMMON_BANKS, COMMON_CARDS, methodIcon, type MethodKind, type MethodPatch, type PaymentMethod } from '@/src/payment-methods';
import { PickRow } from '@/src/pickers';
import { usePopup, type Outcome } from '@/src/popup';
import { Pouch } from '@/src/pouch';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Button, Card, Chip, Field, Header, Notice, Row, Screen, SectionTitle, Segmented, Sheet } from '@/src/ui';
import { holdsMoney, isCredit, keptApart, setOn, worth, type Pocket } from '@/src/wallet';

/** What the panel at the bottom is asking. */
type Panel = { ask: 'add' } | { ask: 'about' | 'amount' | 'day' | 'cost'; id: string };

const SHOWN_TRANSFERS = 4;

/** Every place someone keeps money or pays from, and what is in each. */
export default function Wallet() {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { open: asked } = useLocalSearchParams<{ open?: string }>();
  const { ask, done } = usePopup();
  const {
    methods, pockets, transfers, today, currency, money, convert, refresh, changeMethod, addMethod, removeMethod, undoMove, saveExpense, saveIncome,
  } = useLedger();
  const [panel, setPanel] = useState<Panel | null>(asked ? { ask: 'amount', id: asked } : null);
  const [problem, setProblem] = useState<string | null>(null);

  const bills = pockets.filter((p) => isCredit(p.method) && (p.now ?? 0) > 0);
  const apart = pockets.filter((p) => keptApart(p.method));
  const { saved, invested, held } = worth(pockets);
  const ways = pockets.filter((p) => p.method.kind === 'upi' || (p.method.kind === 'card' && !isCredit(p.method)));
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
  const open = ({ method, now }: Pocket): void => {
    if (isCredit(method) && now !== null) return router.push({ pathname: '/card/[id]', params: { id: method.id } });
    setPanel({ ask: now === null && method.kind !== 'upi' && !(method.kind === 'card' && !isCredit(method)) ? 'amount' : 'about', id: method.id });
  };

  const saveAmount = (pocket: Pocket, amount: number): void => {
    const { method, now } = pocket;
    const next = isCredit(method) && method.due_day === null ? 'day'
      : method.kind === 'invested' && method.cost === null ? 'cost'
      : method.kind === 'held' && now === null ? 'about' : null;
    // An amount is counted from now on, so what was put in has to be today's as well.
    const set = (): void => run(changeMethod(method.id, pocket.put === null ? { balance: amount } : { balance: amount, cost: pocket.put }), next ? undefined : 'Saved');
    setPanel(next && { ask: next, id: method.id });
    const missing = Math.round(((now ?? amount) - amount) * 100) / 100;
    if (!holdsMoney(method) || missing === 0) return set();
    explain(method, missing, set);
  };
  /** A gap means something was not written down. It is asked about, not hidden. */
  const explain = (method: PaymentMethod, missing: number, set: () => void): void => {
    const gap = Math.abs(missing);
    const entry = { amount: gap, currency, excluded: false, payment_method: method.label };
    ask({
      title: `${money(gap)} ${missing > 0 ? 'less' : 'more'} than we counted`,
      body: missing > 0 ? 'Something you paid for was probably not written down.' : 'Something that came in was probably not written down.',
      icon: 'help',
      stay: 'Cancel',
      answers: [
        { label: 'Only correct the amount', onPress: set },
        missing > 0
          ? { label: 'Add it as an unknown spend', onPress: () => run(saveExpense(null, {
            ...entry, merchant: 'Unknown', spent_on: today, category: 'Other', for_work: false, posted_on: null, message_id: null, notes: null,
          }), 'Added to your spends') }
          : { label: 'Add it as money in', onPress: () => run(saveIncome(null, {
            ...entry, name: 'Unknown', starts_on: today, repeats: 'once', ended_on: null, sure: true,
          }), 'Added as money in') },
      ],
    });
  };
  const remove = (method: PaymentMethod): void => {
    setPanel(null);
    ask({
      title: `Remove ${method.label}?`,
      body: method.balance !== null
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
      setPanel({ ask: kind === 'upi' || debit ? 'about' : 'amount', id: made.id });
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
    : panel?.ask === 'cost' ? `How much did you put into ${current.method.label}?`
    : isCredit(current.method) ? `How much do you owe on ${current.method.label}?`
    : current.method.kind === 'invested' ? `What is ${current.method.label} worth now?`
    : current.now === null ? `How much is in ${current.method.label}?`
    : `How much does ${current.method.label} have now?`;

  return (
    <Screen header={<Header title="Wallet" />} onRefresh={refresh}>
      <Pouch all={pockets} width={width - GUTTER * 2} onCard={open} />
      {problem && <View style={s.gap}><Notice text={problem} /></View>}
      <View style={s.pair}>
        <Button label="Move money" icon="swap-horizontal" onPress={() => router.push('/move')} style={s.wide} testID="wallet-move" />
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
                title={money(p.due ? p.bills.find((b) => b.due === p.due)!.left : p.now!)}
                detail={`${p.method.label}, ${p.due ? `${p.due < today ? 'was due' : 'by'} ${shortDay(p.due)}` : 'no date yet'}`}
                detailTone={p.due && p.due < today ? 'bad' : 'muted'}
                onPress={() => open(p)}
                testID={`bill-${p.method.label}`}
                action={(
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

      {apart.length > 0 && (
        <>
          <SectionTitle title="Kept apart" />
          <Card style={s.list}>
            {apart.map((p, i) => (
              <Row
                key={p.method.id}
                lead={<View style={[s.icon, p.method.kind !== 'held' && s.green]}><Ionicons name={methodIcon(p.method.label, methods)} size={22} color={p.method.kind === 'held' ? color.accent : color.good} /></View>}
                title={p.method.label}
                detail={apartDetail(p, money)}
                detailTone={p.put !== null && p.now !== null && p.now < p.put ? 'bad' : 'muted'}
                right={p.now === null ? <Text kind="label" tone="accent">Add amount</Text> : <Text kind="strong" tabular>{money(p.now)}</Text>}
                onPress={() => open(p)}
                last={i === apart.length - 1}
                testID={`apart-${p.method.label}`}
              />
            ))}
          </Card>
          <Text kind="small" tone="muted" style={s.under}>
            {[
              ...[
                saved > 0 && `${money(saved)} saved`,
                invested > 0 && `${money(invested)} invested`,
                held > 0 && `${money(held)} that belongs to others`,
              ].filter(Boolean),
            ].join(', ')}{saved + invested + held > 0 ? '. ' : ''}None of it is counted in what you can spend.
          </Text>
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
                  detail={`${t.from_method} to ${t.to_method}, ${dayWords(t.moved_on, today)}`}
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
        {current && panel?.ask === 'cost' && (
          <AmountEntry
            key={`cost-${current.method.id}`}
            value={current.put ?? 0}
            currency={currency}
            saveLabel="Save"
            zero
            onSave={(cost) => {
              setPanel(null);
              // The first time, the amount was saved a moment ago and counts from there.
              const { id, cost: had } = current.method;
              run(changeMethod(id, had === null || current.now === null ? { cost } : { balance: current.now, cost }), 'Saved');
            }}
          />
        )}
        {current && panel?.ask === 'day' && (
          <DayGrid
            value={current.method.due_day}
            onPick={(day) => {
              setPanel(null);
              run(changeMethod(current.method.id, { due_day: day }), 'We will remind you');
            }}
          />
        )}
        {current && panel?.ask === 'about' && (
          <About
            pocket={current}
            banks={banks}
            onAsk={(next) => setPanel({ ask: next, id: current.method.id })}
            onChange={(patch) => {
              // From here on it is a credit card, so what is owed comes next.
              if (current.method.kind === 'card' && patch.bank_id === null) setPanel({ ask: 'amount', id: current.method.id });
              run(changeMethod(current.method.id, patch));
            }}
            onMove={() => {
              setPanel(null);
              router.push({ pathname: '/move', params: { from: current.method.label } });
            }}
            onRemove={methods.length > 1 ? () => remove(current.method) : undefined}
          />
        )}
      </Sheet>
    </Screen>
  );
}

/** What the amount of something kept apart means. */
function apartDetail({ method, now, put, bank }: Pocket, money: (n: number) => string): string {
  if (method.kind === 'held') return bank ? `Not yours, kept in ${bank.label}` : 'Not yours';
  if (method.kind === 'savings') return 'Savings';
  if (now === null || put === null || put === now) return 'Investment';
  return `${money(Math.abs(now - put))} ${now > put ? 'up' : 'down'} on what you put in`;
}

/** One place, and everything that can be changed about it. A credit card has its own screen. */
function About({ pocket, banks, onAsk, onChange, onMove, onRemove }: {
  pocket: Pocket;
  banks: readonly PaymentMethod[];
  onAsk: (next: 'amount' | 'cost') => void;
  onChange: (patch: MethodPatch) => void;
  onMove: () => void;
  onRemove?: () => void;
}) {
  const s = useStyles();
  const { money, today } = useLedger();
  const { method, now, bank, put } = pocket;
  const held = method.kind === 'held';
  const debit = method.kind === 'card';
  const holds = holdsMoney(method) || keptApart(method);
  const since = setOn(method);

  return (
    <>
      {holds && now !== null && (
        <View>
          <Text kind="hero" center numberOfLines={1} adjustsFontSizeToFit>{money(now)}</Text>
          {since && <Text tone="soft" center>Counted from what you set {onDay(since, today)}</Text>}
        </View>
      )}
      {holds && <Button label="Move money out of it" icon="swap-horizontal" onPress={onMove} testID="about-move" />}
      {debit && (
        <Segmented
          options={[{ value: 'later', label: 'I pay later' }, { value: 'now', label: 'From my bank' }]}
          value="now"
          onChange={(v) => v === 'later' && onChange({ bank_id: null })}
        />
      )}
      {(!holds || held) && (
        <>
          <Text kind="strong">{held ? 'Which bank is it kept in?' : 'Which bank does it come out of?'}</Text>
          {banks.length > 0 ? (
            <View style={s.chips}>
              {banks.map((b) => (
                <Chip key={b.id} label={b.label} icon="business" selected={b.id === bank?.id} onPress={() => onChange({ bank_id: b.id })} testID={`bank-${b.label}`} />
              ))}
              {held && <Chip label="None of them" selected={bank === null} onPress={() => onChange({ bank_id: null })} testID="bank-none" />}
            </View>
          ) : <Text tone="soft">{held ? 'Add your bank first, and this is taken off what is yours in it.' : `Add your bank first, and what you pay with ${method.label} is taken off it.`}</Text>}
        </>
      )}
      {holds && (
        <Card style={s.list}>
          <PickRow
            icon="create-outline"
            label={method.kind === 'bank' ? 'Check it against my bank' : 'Change the amount'}
            onPress={() => onAsk('amount')}
            last={method.kind !== 'invested'}
            testID="about-amount"
          />
          {method.kind === 'invested' && (
            <PickRow icon="download-outline" label="What I put in" value={put === null ? 'Not set' : money(put)} onPress={() => onAsk('cost')} last testID="about-cost" />
          )}
        </Card>
      )}
      {onRemove && <Button label={`Remove ${method.label}`} look="danger" onPress={onRemove} testID="wallet-remove" />}
    </>
  );
}

const KINDS = [
  { id: 'bank', label: 'Bank', icon: 'business', kind: 'bank', names: COMMON_BANKS },
  { id: 'credit', label: 'Credit card', icon: 'card', kind: 'card', names: COMMON_CARDS },
  { id: 'upi', label: 'UPI app', icon: 'phone-portrait', kind: 'upi', names: ['GPay', 'PhonePe', 'Paytm', 'BHIM'] },
  { id: 'debit', label: 'Debit card', icon: 'card-outline', kind: 'card', names: ['SBI debit card', 'HDFC debit card', 'ICICI debit card'] },
  { id: 'cash', label: 'Cash', icon: 'cash', kind: 'cash', names: ['Cash at home', 'Coin box'] },
  { id: 'savings', label: 'Savings', icon: 'leaf', kind: 'savings', names: ['Fixed deposit', 'Emergency fund', 'Savings account'] },
  { id: 'invested', label: 'Investment', icon: 'trending-up', kind: 'invested', names: ['Mutual funds', 'Stocks', 'Gold', 'PPF'] },
  { id: 'held', label: 'Not mine', icon: 'people', kind: 'held', names: ['Business pool', 'Office money', 'Family money'] },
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
  half: { flex: 2 },
  wide: { flex: 3 },
  list: { paddingVertical: 4 },
  icon: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  green: { backgroundColor: t.color.goodTint },
  under: { marginTop: 8, marginHorizontal: 4 },
  warm: { backgroundColor: t.color.emberTint },
  pay: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: radius.pill, backgroundColor: t.color.orange },
  payText: { color: t.color.onOrange },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
}));
