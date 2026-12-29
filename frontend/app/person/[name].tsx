import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Linking, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, ZoomIn } from 'react-native-reanimated';
import type { Loan } from '@/src/api';
import { FALLBACK_NAME } from '@/src/apple';
import { useAuth } from '@/src/auth-context';
import { fmtMoney } from '@/src/currency';
import { AmountSheet } from '@/src/keypad';
import { dayLabel, dayWords, fullDay, onDay, shortDay } from '@/src/labels';
import { Panel } from '@/src/glow';
import { useLedger } from '@/src/ledger';
import { openDebts, owedOn, personKey, reminderText, type Debt } from '@/src/loans';
import { BigAmount, Press } from '@/src/motion';
import { Paywall } from '@/src/paywall';
import { methodLabel, NO_METHOD } from '@/src/payment-methods';
import { MethodPicker, PickRow } from '@/src/pickers';
import { usePopup, type Outcome } from '@/src/popup';
import { statementHtml } from '@/src/report-pdf';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Avatar, Button, Card, Empty, Header, Notice, Screen, SectionTitle } from '@/src/ui';
import { whenLabel } from '@/src/upcoming';
import { usePdf } from '@/src/use-pdf';

export default function Person() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const router = useRouter();
  const { loans, ready, today, convert } = useLedger();

  const own = useMemo(() => loans.filter((l) => personKey(l.person) === name), [loans, name]);
  const debts = useMemo(
    () => (['lent', 'borrowed'] as const).flatMap((d) => openDebts(own, d, today, convert)),
    [own, today, convert],
  );

  if (own.length === 0) {
    return (
      <Screen header={<Header />}>
        {ready && (
          <Empty icon="people" title="Nothing here any more" body="It was deleted, or the name was changed." action="See everyone" onAction={() => router.dismissTo('/people')} />
        )}
      </Screen>
    );
  }
  return <Account loans={own} debts={debts} />;
}

function Account({ loans, debts }: { loans: readonly Loan[]; debts: readonly Debt[] }) {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { user } = useAuth();
  const { today, currency, money, convert, settle, undoRepayment, giveUpOn } = useLedger();
  const { ask, done } = usePopup();
  const { make, busy, problem: pdfProblem, locked, unlock } = usePdf();
  const [settling, setSettling] = useState<Debt | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const name = loans[0].person.trim();
  const run = (work: Promise<void>, said: string, what: Outcome, undo?: () => Promise<void>): void => {
    setProblem(null);
    work.then(() => done(said, what, undo), (e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not save that.'));
  };

  /** Paid back in the currency it was lent in, or in their own when there are two. */
  const units = new Set(settling?.loans.map((l) => l.currency));
  const [unit] = units.size === 1 ? [...units] : [currency];
  const owed = !settling ? 0 : units.size === 1 ? settling.loans.reduce((n, l) => n + owedOn(l), 0) : settling.amount;

  const remind = (debt: Debt): void => {
    const text = reminderText(debt, money, shortDay);
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`)
      .catch(() => setProblem('Could not open WhatsApp on this phone.'));
  };

  const undo = (id: string, amount: string): void => {
    ask({
      title: `Undo ${amount}?`,
      body: 'It counts as still owed again.',
      icon: 'arrow-undo',
      stay: 'Keep it',
      answers: [{ label: 'Undo', onPress: () => run(undoRepayment(id), 'Undone', 'undone') }],
    });
  };

  const giveUp = (debt: Debt): void => ask({
    title: `Stop waiting for ${money(debt.amount)}?`,
    body: `It no longer counts as money ${name} owes you. You can bring it back any time.`,
    icon: 'close-circle',
    stay: 'Keep waiting',
    answers: [{
      label: 'Stop waiting',
      onPress: () => run(giveUpOn(debt.loans, today), 'Written off', 'deleted', () => giveUpOn(debt.loans, null)),
    }],
  });

  const again = (direction: Loan['direction']): void =>
    router.push({ pathname: '/lend', params: { direction, person: name } });

  return (
    <Screen header={<Header />}>
      <View style={s.who}>
        <Avatar name={name} size={64} />
        <Text kind="title" center numberOfLines={1} accessibilityRole="header">{name}</Text>
      </View>

      {debts.length === 0 && (
        <Animated.View entering={ZoomIn.springify().damping(16).stiffness(180)} style={s.settled}>
          <Ionicons name="checkmark-circle" size={52} color={color.good} />
          <Text kind="heading" tone="good">{loans.some((l) => l.closed_on) ? 'Nothing left to settle' : 'All paid back'}</Text>
        </Animated.View>
      )}

      {debts.map((debt) => {
        const lent = debt.direction === 'lent';
        const late = (debt.days ?? 0) < 0;
        return (
          <Animated.View key={debt.direction} layout={LinearTransition.duration(240)} style={s.debt}>
            <Panel>
              <Text kind="strong" tone="onPanel" center>{lent ? 'Has to give you' : 'You have to give'}</Text>
              <BigAmount value={debt.amount} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
              <View style={[s.when, late && s.whenLate]}>
                <Text kind="label" tone={late ? 'onNight' : 'onPanel'}>
                  {debt.due === null ? 'No date set' : late ? whenLabel(debt.days!) : `By ${dayWords(debt.due, today)}`}
                </Text>
              </View>
              <Button
                label={lent ? 'I got it back' : 'I gave it back'}
                icon="checkmark"
                onPress={() => {
                  const used = methodLabel(debt.loans[0].payment_method);
                  setMethod(used === NO_METHOD ? null : used);
                  setSettling(debt);
                }}
                testID={`settle-${debt.direction}`}
              />
              {lent && <Button label="Remind on WhatsApp" icon="logo-whatsapp" look="plain" onPress={() => remind(debt)} testID="person-remind" />}
              {lent && (late || debt.due === null) && <Button label="They will not pay" look="plain" onPress={() => giveUp(debt)} testID="person-give-up" />}
            </Panel>
          </Animated.View>
        );
      })}

      {(problem ?? pdfProblem) && <View style={s.notice}><Notice text={(problem ?? pdfProblem)!} /></View>}

      <SectionTitle title="History" />
      <View style={s.history}>
        {loans.map((loan) => (
          <Card key={loan.id} style={s.loan}>
            <Press
              onPress={() => router.push({ pathname: '/lend', params: { id: loan.id } })}
              scale={0.985}
              label={`${fmtMoney(loan.amount, loan.currency)} on ${fullDay(loan.given_on)}. Change`}
              testID={`loan-${loan.id}`}
            >
              <View style={s.line}>
                <View style={s.fill}>
                  <Text kind="strong">{loan.direction === 'lent' ? 'You gave' : 'You took'} {fmtMoney(loan.amount, loan.currency)}</Text>
                  <Text kind="small" tone="muted">
                    {[loan.note, dayLabel(loan.given_on, today), loan.payment_method].filter(Boolean).join(', ')}
                  </Text>
                </View>
                {owedOn(loan) === 0 && !loan.closed_on
                  ? <Ionicons name="checkmark-circle" size={24} color={color.good} />
                  : <Ionicons name="pencil" size={18} color={color.accent} />}
              </View>
            </Press>
            {loan.closed_on && (
              <View style={[s.line, s.back]}>
                <Text kind="label" tone="muted" style={s.fill}>Written off {onDay(loan.closed_on, today)}</Text>
                <Press onPress={() => run(giveUpOn([loan], null), 'Expecting it again', 'undone')} hitSlop={14} testID="loan-reopen">
                  <Text kind="label" tone="accent">Expect it again</Text>
                </Press>
              </View>
            )}
            {loan.repayments.map((r) => {
              const amount = fmtMoney(r.amount, loan.currency);
              return (
                <Animated.View key={r.id} entering={FadeIn.duration(240)} style={[s.line, s.back]}>
                  <View style={s.fill}>
                    <Text kind="label" tone="good">{amount} {loan.direction === 'lent' ? 'came back' : 'given back'}</Text>
                    <Text kind="small" tone="muted">{[dayLabel(r.paid_on, today), r.payment_method].filter(Boolean).join(', ')}</Text>
                  </View>
                  <Press onPress={() => undo(r.id, amount)} hitSlop={14}>
                    <Text kind="label" tone="accent">Undo</Text>
                  </Press>
                </Animated.View>
              );
            })}
          </Card>
        ))}
      </View>

      <Card style={s.more}>
        <PickRow icon="arrow-up-outline" label={`Lend ${name} more`} onPress={() => again('lent')} />
        <PickRow icon="arrow-down-outline" label={`Borrow from ${name}`} onPress={() => again('borrowed')} />
        <PickRow
          icon="document-text-outline"
          label="Send the full account"
          value={busy ? 'Making it' : 'PDF'}
          last
          onPress={() => {
            const owner = user?.name && user.name !== FALLBACK_NAME ? user.name : 'The sender';
            void make('statement', `Account of ${name}`, () => statementHtml({ loans, person: name, owner, money, convert, today }));
          }}
          testID="person-pdf"
        />
      </Card>

      <AmountSheet
        open={settling !== null}
        title={settling?.direction === 'lent' ? 'How much came back?' : 'How much did you give back?'}
        value={owed}
        currency={unit}
        most={owed}
        saveLabel="Save"
        onSave={(amount) => {
          const debt = settling!;
          setSettling(null);
          run(settle(debt, { amount, paid_on: today, payment_method: method }, unit), 'Marked as paid', 'paid');
        }}
        onClose={() => setSettling(null)}
      >
        <MethodPicker value={method} onChange={setMethod} onLeave={() => setSettling(null)} />
      </AmountSheet>
      <Paywall want={locked} onClose={unlock} />
    </Screen>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  who: { alignItems: 'center', gap: 10, marginBottom: 18 },
  settled: { alignItems: 'center', gap: 6, padding: 24, borderRadius: radius.xl, backgroundColor: t.color.goodTint },
  debt: { marginBottom: 10 },
  when: { alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 7, borderRadius: radius.pill, marginBottom: 14, backgroundColor: t.color.panelChip },
  whenLate: { backgroundColor: t.color.badFill },
  notice: { marginTop: 10 },
  history: { gap: 10 },
  loan: { paddingVertical: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  back: { borderTopWidth: 1, borderTopColor: t.color.line, marginTop: 10, paddingTop: 10 },
  more: { marginTop: 10, paddingVertical: 4 },
}));
