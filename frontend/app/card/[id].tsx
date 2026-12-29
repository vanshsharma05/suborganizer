import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { billDay, lastMade, nextBill, type Bill, type BillStatus } from '@/src/cards';
import { ShareLine } from '@/src/charts';
import { retreatRenewal } from '@/src/cycles';
import { DayGrid, dayName } from '@/src/day-grid';
import { EntryRow } from '@/src/entry-row';
import { Panel } from '@/src/glow';
import { AmountEntry } from '@/src/keypad';
import { shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { BigAmount } from '@/src/motion';
import type { MethodPatch } from '@/src/payment-methods';
import { PickRow } from '@/src/pickers';
import { usePopup } from '@/src/popup';
import { Text, type Tone } from '@/src/text';
import { GUTTER, themed, useTheme } from '@/src/theme';
import { Button, Card, Empty, Header, IconButton, Notice, Row, Screen, SectionTitle, Sheet, useClose } from '@/src/ui';
import { isCredit, type Pocket } from '@/src/wallet';

/** What the panel at the bottom is asking. */
type Asking = 'owed' | 'billed' | 'least' | 'limit' | 'made' | 'due' | 'fee' | 'refund';

const STATUS: Record<BillStatus, { label: string; tone: Tone }> = {
  overdue: { label: 'Late', tone: 'bad' },
  billed: { label: 'To pay', tone: 'warn' },
  part: { label: 'Part paid', tone: 'warn' },
  paid: { label: 'Paid', tone: 'good' },
  unbilled: { label: 'Filling up', tone: 'accent' },
  later: { label: 'Coming', tone: 'muted' },
};

export default function CardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { pockets, ready } = useLedger();
  const close = useClose();
  const pocket = pockets.find((p) => p.method.id === id);
  if (pocket && isCredit(pocket.method)) return <CreditCard pocket={pocket} />;
  return (
    <Screen header={<Header />}>
      {ready && <Empty icon="card" title="This card is gone" body="It may have been removed on another phone." action="Go back" onAction={close} />}
    </Screen>
  );
}

/** One credit card: every bill, what is on the next one, and its dates. */
function CreditCard({ pocket: { method, now, bills } }: { pocket: Pocket }) {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const close = useClose();
  const { entries, expenses, methods, currency, money, today, changeMethod, removeMethod, saveExpense, saveIncome } = useLedger();
  const { ask, done } = usePopup();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const owed = now ?? 0;
  const pay = nextBill(bills);
  const made = lastMade(bills, today);
  const filling = bills.find((b) => b.status === 'unbilled');
  const bank = methods.find((m) => m.kind === 'bank');

  /** What is on the bill that is filling up, or everything when bills have no day. */
  const onIt = useMemo(() => {
    const until = filling?.closes ?? null;
    const since = until && retreatRenewal(until, 'monthly', billDay(method));
    const posted = new Map(expenses.map((e) => [e.id, e.posted_on]));
    return entries.filter((e) => {
      if (e.method !== method.label) return false;
      const day = posted.get(e.sourceId) ?? e.on;
      return until === null || since === null || (day > since && day <= until);
    });
  }, [entries, expenses, method, filling?.closes]);

  const run = (work: Promise<unknown>, said: string, after?: () => void): void => {
    setProblem(null);
    setAsking(null);
    work.then(() => {
      done(said);
      after?.();
    }, (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not save that.'));
  };
  const change = (patch: MethodPatch): void => run(changeMethod(method.id, patch), 'Saved');

  const remove = (): void => ask({
    title: `Remove ${method.label}?`,
    body: 'What you owe on it leaves your wallet. Past payments keep the name.',
    icon: 'trash',
    danger: true,
    stay: 'Keep it',
    answers: [{ label: 'Remove', onPress: () => {
      removeMethod(method.id).then(() => {
        done('Removed', 'deleted');
        close();
      }, (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not remove that.'));
    } }],
  });

  /** On the last bill made, and the least the bank accepts for it. */
  const { left: billed, min: least } = made ?? (billDay(method) === null ? { left: method.billed, min: method.min_due } : { left: 0, min: null });

  const amounts: Record<Exclude<Asking, 'made' | 'due'>, { title: string; value: number; save: (n: number) => void }> = {
    // The old split belonged to the old amount.
    owed: { title: 'How much do you owe in all?', value: Math.max(0, owed), save: (balance) => change({ balance, billed: null, min_due: null }) },
    // Both belong to the bill made last as of today, so what is owed is said again with them.
    billed: { title: 'How much of it is on your last bill?', value: billed ?? 0, save: (n) => change({ balance: owed, billed: n, min_due: least }) },
    least: { title: 'What is the minimum due?', value: least ?? 0, save: (n) => change({ balance: owed, billed, min_due: n }) },
    limit: { title: 'What is the card limit?', value: method.credit_limit ?? 0, save: (n) => change({ credit_limit: n || null }) },
    fee: {
      title: 'How much did the bank add?', value: 0,
      save: (amount) => run(saveExpense(null, {
        merchant: `${method.label} fee`, amount, currency, spent_on: today, category: 'Bills', payment_method: method.label,
        for_work: false, excluded: false, posted_on: null, message_id: null, notes: null,
      }), 'Fee added'),
    },
    refund: {
      title: 'How much came back?', value: 0,
      save: (amount) => run(saveIncome(null, {
        name: 'Refund', amount, currency, starts_on: today, repeats: 'once', ended_on: null, sure: true, excluded: false, payment_method: method.label,
      }), 'Refund added'),
    },
  };
  const amount = asking && asking !== 'made' && asking !== 'due' ? amounts[asking] : null;
  const day = asking === 'made' ? 'statement_day' : asking === 'due' ? 'due_day' : null;
  const limit = method.credit_limit;

  return (
    <Screen header={<Header title={method.label} right={<IconButton icon="trash-outline" label="Remove" tone="bad" onPress={remove} testID="card-remove" />} />}>
      <Panel>
        <Text kind="strong" tone="onPanel" center>{owed < 0 ? 'You paid too much by' : 'You owe in all'}</Text>
        <BigAmount value={Math.abs(owed)} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
        {limit !== null && limit > 0 && (
          <View style={s.limit}>
            <ShareLine share={owed / limit} fill={owed > limit ? color.badFill : color.orange} />
            <Text kind="small" tone="onPanel" center>
              {owed > limit ? `${money(owed - limit)} over your ${money(limit)} limit` : `${money(limit - Math.max(0, owed))} of ${money(limit)} still free to use`}
            </Text>
          </View>
        )}
        {pay && (
          <>
            <Button
              label={`Pay ${money(pay.left)}`}
              icon="checkmark"
              onPress={() => router.push({ pathname: '/move', params: { to: method.label } })}
              testID="card-pay"
            />
            <Text kind="small" tone="onPanel" center>
              {[
                pay.due && `${pay.due < today ? 'It was due' : 'Due'} ${shortDay(pay.due)}`,
                pay.min !== null && pay.min > 0 && pay.min < pay.left && `the least you can pay is ${money(pay.min)}`,
              ].filter(Boolean).join(', ')}
            </Text>
          </>
        )}
      </Panel>
      {problem && <View style={s.gap}><Notice text={problem} /></View>}

      {bills.length > 0 && (
        <>
          <SectionTitle title="Bills" />
          <Card style={s.list}>
            {bills.map((b, i) => <BillRow key={b.closes ?? 'only'} bill={b} last={i === bills.length - 1} />)}
          </Card>
        </>
      )}

      <SectionTitle title={filling?.closes ? `On the bill of ${shortDay(filling.closes)}` : 'Bought on it'} action="Add" onAction={() => router.push({ pathname: '/add', params: { method: method.label } })} />
      <Card style={s.list}>
        {onIt.length === 0
          ? <Text tone="muted" style={s.none}>Nothing yet. What you pay for with {method.label} shows up here.</Text>
          : onIt.map((e, i) => <EntryRow key={e.id} entry={e} dated last={i === onIt.length - 1} />)}
      </Card>

      <SectionTitle title="The bank added or gave back" />
      <Card style={s.list}>
        <PickRow icon="add-circle-outline" label="A late fee or interest" onPress={() => setAsking('fee')} testID="card-fee" />
        <PickRow icon="arrow-undo-outline" label="A refund" onPress={() => setAsking('refund')} last testID="card-refund" />
      </Card>

      <SectionTitle title="About this card" />
      <Card style={s.list}>
        <PickRow icon="create-outline" label="What I owe in all" value={money(Math.max(0, owed))} onPress={() => setAsking('owed')} testID="card-owed" />
        <PickRow icon="receipt-outline" label="Of that, on the last bill" value={billed === null ? 'Not set' : money(billed)} onPress={() => setAsking('billed')} testID="card-billed" />
        <PickRow icon="remove-circle-outline" label="Minimum due" value={least === null ? 'Not set' : money(least)} onPress={() => setAsking('least')} testID="card-least" />
        <PickRow icon="calendar-outline" label="Bill is due" value={method.due_day ? `on the ${dayName(method.due_day)}` : 'Not set'} onPress={() => setAsking('due')} testID="card-due" />
        <PickRow icon="document-text-outline" label="Bill is made" value={billDayText(method)} onPress={() => setAsking('made')} testID="card-made" />
        <PickRow icon="speedometer-outline" label="Card limit" value={limit === null ? 'Not set' : money(limit)} onPress={() => setAsking('limit')} last={!bank} testID="card-limit" />
        {bank && <PickRow icon="swap-horizontal-outline" label="It is a debit card" onPress={() => run(changeMethod(method.id, { bank_id: bank.id }), 'Now a debit card', close)} last testID="card-debit" />}
      </Card>

      <Sheet
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={amount?.title ?? (asking === 'made' ? 'Which day is the bill made?' : 'Which day is it due?')}
      >
        {amount && <AmountEntry key={asking} value={amount.value} currency={currency} saveLabel="Save" zero={asking !== 'fee' && asking !== 'refund'} onSave={amount.save} />}
        {day && <DayGrid value={method[day]} onPick={(picked) => change({ [day]: picked })} />}
      </Sheet>
    </Screen>
  );
}

function billDayText(method: Pocket['method']): string {
  const day = billDay(method);
  if (day === null) return 'Not set';
  return method.statement_day === null ? `about the ${dayName(day)}` : `on the ${dayName(day)}`;
}

function BillRow({ bill, last }: { bill: Bill; last: boolean }) {
  const s = useStyles();
  const { money, today } = useLedger();
  const { label, tone } = STATUS[bill.status];
  const open = bill.status === 'unbilled' || bill.status === 'later';
  const detail = [
    bill.due && `${bill.due < today && bill.left > 0 ? 'Was due' : 'Due'} ${shortDay(bill.due)}`,
    bill.paid > 0 && bill.left > 0 && `${money(bill.paid)} paid`,
    bill.coming > 0 && `${money(bill.coming)} more will join it`,
  ].filter(Boolean).join(', ');
  return (
    <Row
      title={bill.closes ? `${open ? 'Bill of' : 'Made'} ${shortDay(bill.closes)}` : 'What you owe'}
      detail={detail || undefined}
      right={(
        <View style={s.end}>
          <Text kind="strong" tabular>{money(bill.status === 'paid' ? bill.total : bill.left)}</Text>
          <Text kind="small" tone={tone}>{label}</Text>
        </View>
      )}
      last={last}
      testID={`bill-${bill.closes}`}
    />
  );
}

const useStyles = themed(() => ({
  limit: { gap: 8, marginBottom: 8 },
  gap: { marginTop: 12 },
  list: { paddingVertical: 4 },
  none: { paddingVertical: 14 },
  end: { alignItems: 'flex-end' },
}));
