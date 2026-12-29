import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn, FadeInDown, SlideInLeft, SlideInRight, useAnimatedStyle, useSharedValue, withSpring, ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Income, IncomeInput, Subscription } from '@/src/api';
import { useAuth } from '@/src/auth-context';
import { nextOn } from '@/src/cards';
import { dayOf, shiftISODate } from '@/src/dates';
import { DayGrid } from '@/src/day-grid';
import { feel } from '@/src/feel';
import { markWelcomed } from '@/src/first-run';
import { Burst, Dawn } from '@/src/glow';
import { isRunning } from '@/src/instalments';
import { AmountEntry, amountText, Keypad, toTyped } from '@/src/keypad';
import { shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { openDebts, owedOn } from '@/src/loans';
import { firstDay, monthOf } from '@/src/month';
import { BigAmount, Press } from '@/src/motion';
import { getNotifPermission, requestNotifPermission, rescheduleReminders } from '@/src/notifications';
import { COMMON_BANKS, COMMON_CARDS, type MethodKind } from '@/src/payment-methods';
import { usePopup } from '@/src/popup';
import { Purse } from '@/src/purse';
import { SERVICES } from '@/src/services';
import { Text } from '@/src/text';
import { GUTTER, motion, radius, themed, useTheme } from '@/src/theme';
import { Avatar, BrandIcon, Button, Card, Chip, Field, IconButton, Notice, Segmented, Sheet, usePhoneBack } from '@/src/ui';
import { useAhead } from '@/src/use-ahead';
import { isCredit } from '@/src/wallet';

const STEPS = ['cash', 'banks', 'income', 'cards', 'bills', 'people'] as const;
type Step = (typeof STEPS)[number] | 'hello' | 'done';

const WORDS: Record<(typeof STEPS)[number], { title: string; body: string }> = {
  cash: { title: 'How much cash do you have?', body: 'In your pocket and at home. A rough number is fine.' },
  banks: { title: 'Which banks do you use?', body: 'Tap each one and type what is in it.' },
  income: { title: 'What comes in every month?', body: 'Tap one, type the amount, then pick the day.' },
  cards: { title: 'Any credit cards?', body: 'Tap each one and type what you owe on it.' },
  bills: { title: 'What do you pay for every month?', body: 'Tap each one, type the price, then pick the day.' },
  people: { title: 'Does anyone owe you money?', body: 'Or do you owe someone? We remind you both ways.' },
};

const INCOMES = ['Salary', 'Pocket money', 'Business', 'Rent', 'Pension', 'Stipend'] as const;
const PLANS = ['Rent', 'Mobile plan', 'Netflix', 'Wi-Fi', 'Electricity', 'JioHotstar', 'Loan EMI', 'Gym', 'Spotify', 'ChatGPT', 'House help', 'Insurance'] as const;

/** Something that was tapped and still needs an amount, and then perhaps a day. */
type Asking = { step: 'banks' | 'cards' | 'income' | 'bills'; name: string; amount: number | null };

const INTRO = 'Six short questions and you will know what is free to spend. Skip any of them, and change anything later.';

/**
 * Where someone stands today, one question at a time.
 *
 * Every answer is saved as it is given and shown from what was saved, so going
 * back, closing the app or losing signal halfway loses nothing.
 */
export default function Welcome() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { user } = useAuth();
  const { from } = useLocalSearchParams<{ from?: (typeof STEPS)[number] }>();
  const [step, setStep] = useState<Step>(from ?? 'hello');
  const [back, setBack] = useState(false);
  /** How far down the question starts, which the keyboard has to allow for. */
  const [above, setAbove] = useState(0);
  const { done } = usePopup();

  const at = STEPS.indexOf(step as (typeof STEPS)[number]);
  const go = (next: Step, backwards = false): void => {
    Keyboard.dismiss();
    setBack(backwards);
    setStep(next);
  };
  const leave = (): void => {
    void markWelcomed();
    if (router.canGoBack()) router.back();
    else router.replace('/home');
  };
  const forward = (): void => go(STEPS[at + 1] ?? 'done');
  const backward = (): void => (step === 'done' ? go('people', true) : at > 0 ? go(STEPS[at - 1], true) : from ? leave() : go('hello', true));

  // The phone's own back button goes to the question before.
  usePhoneBack(() => {
    if (step === 'hello') return false;
    backward();
    return true;
  });

  if (step === 'hello') {
    return (
      <View style={s.page}>
        <Dawn sparks={18} />
        <View style={[s.hello, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }]}>
          <Animated.View entering={FadeInDown.delay(120).springify().damping(18).stiffness(140)} style={s.middle}>
            <Purse width={Math.min(width - GUTTER * 2, 360)} />
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(240).duration(420)} style={s.words}>
            <Text tone="onPanel" style={s.headline} accessibilityRole="header">Hi {user?.name}, let us fill your wallet</Text>
            <Text tone="onPanel">{INTRO}</Text>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(360).duration(420)} style={s.words}>
            <Button label="Start" onPress={() => go('cash')} testID="welcome-start" />
            <Button label="Not now" look="plain" onPress={leave} testID="welcome-later" />
          </Animated.View>
        </View>
      </View>
    );
  }
  if (step === 'done') {
    return (
      <Done
        onLeave={() => {
          done('Your wallet is ready', 'paid');
          leave();
        }}
      />
    );
  }

  // Below this the keys and the wallet do not both fit.
  const short = height - insets.top - insets.bottom < 660;
  return (
    <View style={s.page}>
      <View style={[s.panel, { paddingTop: insets.top + 6 }]} onLayout={(e) => setAbove(e.nativeEvent.layout.height)}>
        <Dawn style={s.dawn} />
        <View style={s.top}>
          <IconButton icon="chevron-back" label="Question before" onPress={backward} testID="welcome-back" />
          <View style={s.progress} accessibilityLabel={`Question ${at + 1} of ${STEPS.length}`}>
            {STEPS.map((x, i) => <Dash key={x} full={i <= at} />)}
          </View>
          <Press onPress={forward} hitSlop={10} style={s.skip} testID="welcome-skip"><Text kind="strong" tone="onPanel">Skip</Text></Press>
        </View>
        {!short && <Purse width={width - GUTTER * 2} />}
      </View>
      <Animated.View key={step} entering={(back ? SlideInLeft : SlideInRight).springify().damping(26).stiffness(240)} style={s.fill}>
        {step === 'cash' ? <Cash onNext={forward} /> : <Question step={step} above={above} onNext={forward} />}
      </Animated.View>
    </View>
  );
}

function Dash({ full }: { full: boolean }) {
  const s = useStyles();
  const filled = useSharedValue(full ? 1 : 0);
  useEffect(() => {
    filled.value = withSpring(full ? 1 : 0, motion.settle);
  }, [full, filled]);
  const grow = useAnimatedStyle(() => ({ width: `${filled.value * 100}%` }));
  return <View style={s.dash}><Animated.View style={[s.dashFull, grow]} /></View>;
}

/** What went wrong, and a flag while something is being saved. One thing at a time. */
function useSaving() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (work: () => Promise<unknown>, then: () => void): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      feel('saved');
      then();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, save };
}

// ------------------------------------------------------------------- cash --

function Cash({ onNext }: { onNext: () => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { pockets, currency, addMethod, changeMethod } = useLedger();
  const pocket = pockets.find((p) => p.method.kind === 'cash');
  const [typed, setTyped] = useState(() => toTyped(pocket?.now ?? 0));
  const { busy, problem, save } = useSaving();
  const amount = Number(typed);

  const next = (): void => {
    if (typed === toTyped(pocket?.now ?? 0)) return onNext();
    void save(async () => {
      const cash = pocket?.method ?? await addMethod('Cash', 'cash');
      await changeMethod(cash.id, { balance: amount });
    }, onNext);
  };

  return (
    <>
      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        <Heading step="cash" />
        {problem && <Notice text={problem} />}
        <Text kind="hero" center tone={typed ? 'ink' : 'muted'} numberOfLines={1} adjustsFontSizeToFit testID="cash-amount">
          {amountText(typed, currency)}
        </Text>
      </ScrollView>
      <View style={[s.foot, { paddingBottom: insets.bottom + 12 }]}>
        <Keypad onType={setTyped} />
        <Button label="Next" onPress={next} busy={busy} testID="welcome-next" />
      </View>
    </>
  );
}

function Heading({ step }: { step: (typeof STEPS)[number] }) {
  const s = useStyles();
  return (
    <View style={s.heading}>
      <Text kind="title" accessibilityRole="header">{WORDS[step].title}</Text>
      <Text tone="soft">{WORDS[step].body}</Text>
    </View>
  );
}

// -------------------------------------------------------- everything else --

function Question({ step, above, onNext }: { step: Exclude<(typeof STEPS)[number], 'cash'>; above: number; onNext: () => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const ledger = useLedger();
  const {
    currency, money, today, methods, pockets, addMethod, changeMethod, saveIncome, changeIncomeFrom, saveSub, removeMethod,
  } = ledger;
  const [asking, setAsking] = useState<Asking | null>(null);
  const [other, setOther] = useState('');
  const { busy, problem, save } = useSaving();

  const answered = useAnswers(step);
  const bank = methods.find((m) => m.kind === 'bank')?.label ?? null;
  const finish = (): void => {
    setAsking(null);
    setOther('');
  };
  /** Another one may have been opened while this was being saved. */
  const saved = (name: string) => (): void => {
    setAsking((now) => (now?.name === name ? null : now));
    setOther((now) => (now.trim() === name ? '' : now));
  };

  /** Adds the place if it is new, then says what is in it. */
  const place = async (name: string, kind: MethodKind, patch: { balance: number; due_day?: number }): Promise<void> => {
    const made = pockets.find((p) => p.method.label === name)?.method ?? await addMethod(name, kind);
    await changeMethod(made.id, patch);
  };

  const onAmount = (amount: number): void => {
    if (!asking) return;
    if (asking.step === 'banks') return void save(() => place(asking.name, 'bank', { balance: amount }), saved(asking.name));
    // Nothing owed today still needs no date.
    if (asking.step === 'cards' && amount === 0) return void save(() => place(asking.name, 'card', { balance: 0 }), saved(asking.name));
    setAsking({ ...asking, amount });
  };

  const onDay = (day: number): void => {
    if (!asking || asking.amount === null) return;
    const { name, amount } = asking;
    if (asking.step === 'cards') return void save(() => place(name, 'card', { balance: amount, due_day: day }), saved(name));
    if (asking.step === 'income') {
      const before = ledger.incomes.find((i) => i.name === name && isMonthly(i));
      const input: IncomeInput = {
        name, amount, currency, starts_on: nextOn(day, firstDay(monthOf(today))), anchor_day: day, repeats: 'monthly', ended_on: null,
        sure: before?.sure ?? true, excluded: before?.excluded ?? false, payment_method: before?.payment_method ?? bank,
      };
      // One from an earlier day has a past, which a new amount must not rewrite.
      return void save(() => (before && dayOf(before.created_at) !== today
        ? changeIncomeFrom(before.id, nextOn(day, shiftISODate(today, 1)), input)
        : saveIncome(before?.id ?? null, input)), saved(name));
    }
    const service = SERVICES.find((x) => x.name === name);
    const before = ledger.subs.find((x) => x.name === name && isMonthlyBill(x, today));
    const { id = null, created_at: _, ended_on: __, ...kept } = before ?? {};
    void save(() => saveSub(id, {
      last_on: null, domain: service?.domain ?? null, brand_color: null, notes: null, reminder_days_before: 3, snoozed_until: null,
      is_trial: false, trial_ends: null, payment_method: bank, for_work: false, category: service?.category ?? 'Bills',
      ...kept,
      name, amount, currency, billing_cycle: 'monthly', status: 'active', next_renewal: nextOn(day, today), anchor_day: day,
    }), saved(name));
  };

  const ask = (name: string): void => {
    if (step !== 'people') setAsking({ step, name, amount: null });
  };
  /** A real answer replaces the plain card nobody picked. */
  const next = (): void => {
    const spare = step === 'cards' && answered.length > 0 && pockets.find((p) => p.method.label === 'Card' && p.now === null);
    if (!spare) return onNext();
    void save(() => removeMethod(spare.method.id), onNext);
  };

  const amountTitle = asking && {
    banks: `How much is in ${asking.name}?`,
    cards: `How much do you owe on ${asking.name}?`,
    income: `${asking.name}: how much is it?`,
    bills: `What does ${asking.name} cost a month?`,
  }[asking.step];
  const dayTitle = asking && {
    banks: '',
    cards: `Which day is the ${asking.name} bill due?`,
    income: 'Which day does it come?',
    bills: 'Which day does it go out?',
  }[asking.step];
  const names: readonly string[] = { banks: COMMON_BANKS, cards: COMMON_CARDS, income: INCOMES, bills: PLANS, people: [] }[step];
  const extra = answered.filter((a) => !names.includes(a.name));

  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={above} style={s.fill}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Heading step={step} />
        {problem && <Notice text={problem} />}
        {step === 'people' ? <People /> : (
          <>
            {step === 'bills' ? (
              <View style={s.grid}>
                {names.map((name) => <Plan key={name} name={name} amount={answered.find((a) => a.name === name)?.amount} onPress={() => ask(name)} />)}
              </View>
            ) : (
              <View style={s.chips}>
                {names.map((name) => {
                  const known = answered.find((a) => a.name === name);
                  return <Chip key={name} label={known ? `${name}, ${known.amount}` : name} icon={known ? 'checkmark' : undefined} selected={known !== undefined} role="button" onPress={() => ask(name)} testID={`pick-${name}`} />;
                })}
              </View>
            )}
            {extra.length > 0 && (
              <View style={s.chips}>
                {extra.map((a) => <Chip key={a.name} label={`${a.name}, ${a.amount}`} icon="checkmark" selected role="button" onPress={() => ask(a.name)} />)}
              </View>
            )}
            <View style={s.other}>
              <View style={s.fill}>
                <Field
                  label="Something else"
                  value={other}
                  onChangeText={setOther}
                  onSubmitEditing={() => other.trim() && ask(other.trim())}
                  placeholder={{ banks: 'Bank name', cards: 'Card name', income: 'Where it comes from', bills: 'What it is' }[step]}
                  autoCapitalize="words"
                  returnKeyType="next"
                  maxLength={40}
                  testID="welcome-other"
                />
              </View>
              {other.trim() !== '' && (
                <Animated.View entering={ZoomIn.duration(160)}>
                  <IconButton icon="arrow-forward" label="Add it" onPress={() => ask(other.trim())} testID="welcome-other-add" />
                </Animated.View>
              )}
            </View>
          </>
        )}
      </ScrollView>
      <View style={[s.foot, { paddingBottom: insets.bottom + 12 }]}>
        <Button label={answered.length > 0 ? 'Next' : step === 'people' ? 'Nobody, finish' : 'None of these'} look={answered.length > 0 ? 'filled' : 'soft'} onPress={next} busy={busy && !asking} testID="welcome-next" />
      </View>

      <Sheet open={asking !== null} onClose={finish} title={(asking?.amount === null ? amountTitle : dayTitle) ?? undefined}>
        {asking && (asking.amount === null ? (
          <AmountEntry
            key={asking.name}
            value={answered.find((a) => a.name === asking.name)?.value ?? 0}
            currency={currency}
            saveLabel={asking.step === 'banks' ? 'Save' : 'Next'}
            zero={asking.step === 'banks' || asking.step === 'cards'}
            busy={busy}
            onSave={onAmount}
          />
        ) : (
          <Animated.View entering={FadeIn.duration(200)} style={[s.day, busy && s.saving]} pointerEvents={busy ? 'none' : 'auto'}>
            <Text tone="soft" center>{money(asking.amount)}, every month on the</Text>
            <DayGrid value={answered.find((a) => a.name === asking.name)?.day ?? null} onPick={onDay} />
          </Animated.View>
        ))}
        {problem && <Notice text={problem} />}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

/** The questions here are about a usual month, so anything else is left alone. */
const isMonthly = (income: Income): boolean => income.repeats === 'monthly' && !income.ended_on;
const isMonthlyBill = (sub: Subscription, today: string): boolean => sub.billing_cycle === 'monthly' && isRunning(sub, today);

type Answer = { name: string; value: number; amount: string; day: number | null };

/** What was already said for a question, read from what was saved. */
function useAnswers(step: (typeof STEPS)[number]): Answer[] {
  const { pockets, incomes, subs, loans, today, money, convert } = useLedger();
  return useMemo(() => {
    const answer = (name: string, value: number, day: number | null): Answer => ({ name, value, amount: money(value), day });
    switch (step) {
      case 'cash':
        return [];
      case 'banks':
        return pockets.flatMap((p) => (p.method.kind === 'bank' && p.now !== null ? [answer(p.method.label, p.now, null)] : []));
      case 'cards':
        return pockets.flatMap((p) => (isCredit(p.method) && p.now !== null ? [answer(p.method.label, p.now, p.method.due_day)] : []));
      case 'income':
        return incomes.filter(isMonthly).map((i) => answer(i.name, convert(i.amount, i.currency), i.anchor_day ?? Number(i.starts_on.slice(8))));
      case 'bills':
        return subs.filter((x) => isMonthlyBill(x, today)).map((x) => answer(x.name, convert(x.amount, x.currency), x.anchor_day ?? Number(x.next_renewal.slice(8))));
      case 'people':
        return loans.map((l) => answer(l.person, convert(owedOn(l), l.currency), null));
    }
  }, [step, pockets, incomes, subs, loans, today, money, convert]);
}

function Plan({ name, amount, onPress }: { name: string; amount?: string; onPress: () => void }) {
  const s = useStyles();
  const { color } = useTheme();
  const service = SERVICES.find((x) => x.name === name);
  return (
    <Press onPress={onPress} label={amount ? `${name}, ${amount}` : name} style={s.plan} testID={`pick-${name}`}>
      <View>
        <BrandIcon name={name} domain={service?.domain} category={service?.category ?? 'Bills'} size={54} />
        {amount && (
          <Animated.View entering={ZoomIn.springify().damping(14).stiffness(260)} style={s.tick}>
            <Ionicons name="checkmark" size={14} color={color.onOrange} />
          </Animated.View>
        )}
      </View>
      <Text kind="small" center fit maxFontSizeMultiplier={1.1}>{name}</Text>
      <Text kind="small" tone={amount ? 'accent' : 'muted'} center fit maxFontSizeMultiplier={1.1}>{amount ?? 'Add'}</Text>
    </Press>
  );
}

// ----------------------------------------------------------------- people --

function People() {
  const s = useStyles();
  const { loans, today, currency, money, convert, saveLoan } = useLedger();
  const [direction, setDirection] = useState<'lent' | 'borrowed'>('lent');
  const [name, setName] = useState('');
  const [asking, setAsking] = useState(false);
  const { busy, problem, save } = useSaving();
  const debts = openDebts(loans, direction, today, convert);

  const add = (amount: number): void => void save(() => saveLoan(null, {
    // What is in the wallet today already allows for it, so it names no place.
    person: name.trim(), direction, amount, currency, given_on: today, due_on: null, note: null, closed_on: null, payment_method: null,
  }), () => {
    setAsking(false);
    setName('');
  });
  const ask = (): void => {
    if (name.trim() === '') return;
    Keyboard.dismiss();
    setAsking(true);
  };

  return (
    <>
      <Segmented
        options={[{ value: 'lent', label: 'They owe me' }, { value: 'borrowed', label: 'I owe them' }]}
        value={direction}
        onChange={setDirection}
      />
      <Field
        label={direction === 'lent' ? 'Who owes you?' : 'Who do you owe?'}
        value={name}
        onChangeText={setName}
        onSubmitEditing={ask}
        placeholder="Type a name"
        autoCapitalize="words"
        returnKeyType="next"
        maxLength={60}
        testID="people-name"
      />
      {name.trim() !== '' && <Button label="How much?" look="soft" icon="add" onPress={ask} testID="people-ask" />}
      {debts.length > 0 && (
        <Card style={s.list}>
          {debts.map((d) => (
            <Animated.View key={d.key} entering={FadeInDown.duration(240)} style={s.person}>
              <Avatar name={d.name} />
              <Text kind="strong" style={s.fill} numberOfLines={2}>{d.name}</Text>
              <Text kind="strong" tabular>{money(d.amount)}</Text>
            </Animated.View>
          ))}
        </Card>
      )}
      <Sheet open={asking} onClose={() => setAsking(false)} title={direction === 'lent' ? `How much does ${name.trim()} owe you?` : `How much do you owe ${name.trim()}?`}>
        {asking && <AmountEntry value={0} currency={currency} saveLabel="Save" busy={busy} onSave={add} />}
        {problem && <Notice text={problem} />}
      </Sheet>
    </>
  );
}

// ------------------------------------------------------------------- done --

/** The number all the questions were for. */
function Done({ onLeave }: { onLeave: () => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { currency, money, about, subs, loans, pockets } = useLedger();
  const { ahead, known } = useAhead();
  const [canRemind, setCanRemind] = useState(false);

  useEffect(() => {
    feel('paid');
    void getNotifPermission().then((p) => setCanRemind(p === 'askable'));
  }, []);

  const short = Math.ceil(-ahead.free);
  const remind = async (): Promise<void> => {
    const answer = await requestNotifPermission();
    setCanRemind(answer === 'askable');
    if (answer === 'granted') await rescheduleReminders({ subs, loans, pockets, currency });
  };
  const line = !known ? 'Add what is in your bank or pocket any time, and this shows what is free to spend.'
    : short > 0 ? `Your bills come to ${money(short)} more than you have by ${shortDay(ahead.tightest.on)}. We will keep an eye on it with you.`
    : ahead.payday ? `That is ${about(ahead.perDay)} a day until ${shortDay(ahead.payday)}, with every bill before then already kept aside.`
    : 'Every bill of the next month is already kept aside.';

  return (
    <View style={s.page}>
      <Dawn sparks={18} />
      <View style={[s.hello, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }]}>
        <View style={s.middle}>
          <View>
            <Burst reach={170} delay={420} />
            <Animated.View entering={ZoomIn.springify().damping(17).stiffness(150)}>
              <Text kind="heading" tone="onPanel" center>{!known ? 'You are all set' : short > 0 ? 'You are short by' : 'You can spend'}</Text>
              {known && <BigAmount value={short > 0 ? short : Math.floor(ahead.free)} currency={currency} width={width - GUTTER * 2} center style={s.result} />}
            </Animated.View>
          </View>
          <Animated.View entering={FadeInDown.delay(620).duration(360)}>
            <Text tone="onPanel" center>{line}</Text>
          </Animated.View>
        </View>
        <Animated.View entering={FadeInDown.delay(760).duration(360)} style={s.words}>
          {canRemind && (
            <Button
              label="Remind me before each bill"
              icon="notifications"
              look="plain"
              onPress={() => void remind()}
              testID="welcome-remind"
            />
          )}
          <Button label="Open my wallet" onPress={onLeave} testID="welcome-done" />
        </Animated.View>
      </View>
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: t.color.page },
  hello: { flex: 1, paddingHorizontal: GUTTER, gap: 24 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  words: { gap: 10 },
  headline: { fontSize: 38, lineHeight: 42, fontWeight: '800', letterSpacing: -1.6 },
  result: { color: t.color.onPanel },

  panel: { paddingHorizontal: GUTTER, paddingBottom: 18, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  dawn: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10, marginLeft: -12 },
  progress: { flex: 1, flexDirection: 'row', gap: 5 },
  dash: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: t.dark ? 'rgba(255,255,255,0.2)' : 'rgba(15,14,20,0.14)' },
  dashFull: { height: 6, borderRadius: 3, backgroundColor: t.color.onPanel },
  skip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },

  body: { flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: 22, paddingBottom: 20, gap: 16 },
  heading: { gap: 4 },
  foot: { paddingHorizontal: GUTTER, paddingTop: 4, gap: 4, backgroundColor: t.color.page },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  plan: { width: '25%', alignItems: 'center', gap: 4, paddingHorizontal: 2 },
  tick: {
    position: 'absolute', right: -4, bottom: -2, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: t.color.page, backgroundColor: t.color.orange,
  },
  other: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  day: { gap: 14 },
  saving: { opacity: 0.45 },
  list: { paddingVertical: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
}));
