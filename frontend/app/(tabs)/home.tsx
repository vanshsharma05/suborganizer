import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle,
  useSharedValue, ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isSure, type Ahead } from '@/src/ahead';
import type { Subscription } from '@/src/api';
import { useAuth } from '@/src/auth-context';
import { budgetPosition, WHOLE_MONTH } from '@/src/budget';
import { CancelSheet } from '@/src/cancel-sheet';
import { monthFlow, type Move, type MonthFlow } from '@/src/cash-flow';
import { MiniBars } from '@/src/charts';
import { walletDoubts, type Doubt } from '@/src/checks';
import { shiftISODate } from '@/src/dates';
import { EntryRow } from '@/src/entry-row';
import { isWelcomed, markWelcomed } from '@/src/first-run';
import { Dawn } from '@/src/glow';
import { arrivals } from '@/src/income';
import { dayWords, monthName, onDay, ordinal, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { openDebts } from '@/src/loans';
import { firstDay, lastDay, monthOf, monthsEnding, monthTotals } from '@/src/month';
import { BigAmount, fitAmount, Press, Skeleton } from '@/src/motion';
import { MoveRow } from '@/src/move-row';
import { getNotifPermission, requestNotifPermission, rescheduleReminders } from '@/src/notifications';
import { Pouch } from '@/src/pouch';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Avatar, BrandIcon, Button, Card, Notice, SectionTitle, Sheet, useNavSpace, usePull, type Icon } from '@/src/ui';
import { needsAnswer, whenLabel, type Charge } from '@/src/upcoming';
import { DAYS_AHEAD, useAhead } from '@/src/use-ahead';
import { useSavings } from '@/src/use-savings';
import { ownOnly, worth } from '@/src/wallet';

const SHOWN_MOVES = 4;
const SHOWN_CARDS = 4;

export default function Home() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const {
    entries, subs, budgets, loans, earnings, methods, pockets, ready, error, today, convert, money, currency, refresh,
  } = useLedger();
  const { moves, ahead, known } = useAhead();
  const pull = usePull(refresh);
  const navSpace = useNavSpace();
  const [explained, setExplained] = useState(false);

  const flow = useMemo(
    () => monthFlow({ entries, subs: ownOnly(subs, methods), incomes: earnings, loans, today, convert }),
    [entries, subs, methods, earnings, loans, today, convert],
  );
  const budget = budgets.find((b) => b.category === WHOLE_MONTH);
  const main = headline({
    flow, ahead: known ? ahead : null, limit: budget ? convert(budget.amount, budget.currency) : 0, earns: earnings.length > 0, today,
  });

  const heading =
    main.basis === 'none' ? `Spent in ${monthName(monthOf(today), today)}`
    : main.amount < 0 ? 'You are short by'
    : main.basis === 'free' ? 'Free to spend today'
    : 'Left to spend';
  const shown = main.basis === 'none' ? main.amount : main.amount < 0 ? Math.ceil(-main.amount) : Math.floor(main.amount);

  const [doubt] = useMemo(() => walletDoubts(pockets), [pockets]);
  const asking = useMemo(() => needsAnswer(subs, today), [subs, today]);

  // The number sinks behind the sheet as the page is pushed up.
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  const sink = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [40, 210], [1, 0], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(y.value, [0, 240], [0, 90], Extrapolation.CLAMP) },
      { scale: interpolate(y.value, [0, 240], [1, 0.9], Extrapolation.CLAMP) },
    ],
  }));

  return (
    <View style={s.night}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl {...pull} progressViewOffset={insets.top} />}
      >
        <View style={[s.panel, { paddingTop: insets.top + 14 }]}>
          <View style={s.above} />
          <Dawn sparks={14} style={s.dawn} />
          <View style={s.top}>
            <Text tone="onPanel" style={s.hello} accessibilityRole="header">
              Hi {user?.name},{'\n'}here is your money
            </Text>
            <Press onPress={() => router.push('/profile')} scale={0.92} label="Your profile" testID="home-profile">
              <View style={s.avatar}>
                <Text kind="heading" tone="onFill" maxFontSizeMultiplier={1}>{(user?.name ?? '').charAt(0).toUpperCase()}</Text>
              </View>
            </Press>
          </View>
          <Animated.View style={sink}>
            <Press onPress={() => setExplained(true)} scale={0.985} label={`${heading} ${money(shown)}. How this is worked out`} testID="home-left">
              <Text kind="strong" tone="onPanel" center>{heading}</Text>
              <BigAmount value={shown} currency={currency} width={width - GUTTER * 2} center style={s.big} />
            </Press>
          </Animated.View>
        </View>

        <View style={s.band}>
          {ready && <Pill main={main} onPress={() => (main.basis === 'none' ? router.push({ pathname: '/welcome', params: { from: 'cash' } }) : main.basis === 'free' ? router.push('/ahead') : setExplained(true))} />}
          <View style={s.pair}>
            <Button label="I spent" icon="arrow-up" look="night" style={s.fill} onPress={() => router.push('/add')} testID="home-spent" />
            <Button label="I got" icon="arrow-down" look="night" style={s.fill} onPress={() => router.push('/income')} testID="home-got" />
          </View>
        </View>

        <View style={[s.sheet, { paddingBottom: navSpace + 12 }]}>
          <View style={s.below} />
          {error && <Notice text={error} tone="warn" action="Try again" onAction={() => void refresh()} />}
          {!ready ? <Loading /> : (
            <>
              <SetUp known={known} />
              {doubt ? <DoubtCard doubt={doubt} /> : asking.length > 0 && <Question charge={asking[0]} more={asking.length - 1} />}
              <WalletCard />
              <Next moves={moves} ahead={known ? ahead : null} />
              <Tiles />
              <SavingsCard />
              <ReminderOffer />
              {entries.length > 0 && (
                <View>
                  <SectionTitle title="Latest" action="See all" onAction={() => router.push('/spends')} />
                  {entries.slice(0, 5).map((e, i, all) => (
                    <EntryRow key={e.id} entry={e} dated last={i === all.length - 1} />
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      </Animated.ScrollView>
      <Explained open={explained} onClose={() => setExplained(false)} flow={flow} ahead={ahead} main={main} />
    </View>
  );
}

// ------------------------------------------------------------- main number --

type Headline = {
  /**
   * Where the number comes from. What is really in the wallet comes first. A
   * budget someone set wins when it leaves them less.
   */
  basis: 'free' | 'budget' | 'income' | 'none';
  amount: number;
  perDay: number;
  /** The day `perDay` lasts until. */
  until: string;
  limit: number;
};

function headline({ flow, ahead, limit, earns, today }: {
  flow: MonthFlow;
  /** Null until they say what they have. */
  ahead: Ahead | null;
  limit: number;
  earns: boolean;
  today: string;
}): Headline {
  const end = lastDay(monthOf(today));
  const free: Headline | null = ahead && {
    basis: 'free', amount: ahead.free, perDay: ahead.perDay, limit,
    until: ahead.free < 0 ? ahead.tightest.on : ahead.payday ?? shiftISODate(today, DAYS_AHEAD),
  };
  if (limit > 0) {
    const { left, over, perDay } = budgetPosition({ budget: limit, spent: flow.spent, due: flow.due, today });
    const amount = over > 0 ? -over : left;
    if (!free || amount < free.amount) return { basis: 'budget', amount, perDay, limit, until: end };
  }
  if (free) return free;
  if (earns) return { basis: 'income', amount: flow.left, perDay: flow.perDay, limit, until: end };
  return { basis: 'none', amount: flow.spent, perDay: 0, limit, until: end };
}

/** Sits across the edge of the panel and says what the number means today. */
function Pill({ main, onPress }: { main: Headline; onPress: () => void }) {
  const s = useStyles();
  const { money, about, today } = useLedger();
  const short = main.basis !== 'none' && main.amount < 0;
  const text =
    main.basis === 'none' ? 'See what is free to spend'
    : short && main.basis === 'free' ? `By ${dayWords(main.until, today)}. See why`
    : short ? `${money(-main.amount)} ${main.basis === 'budget' ? 'over your budget' : 'more out than in'}`
    : main.basis === 'free' ? `${about(main.perDay)} a day till ${shortDay(main.until)}`
    : `${about(main.perDay)} a day till the ${ordinal(main.until)}`;
  return (
    <Animated.View entering={ZoomIn.springify().damping(18).stiffness(220).delay(260)} style={s.pillWrap}>
      <Press onPress={onPress} style={[s.pill, short && s.pillBad]} testID="home-pill">
        <Text kind="label" tone="onNight" fit>{text}</Text>
      </Press>
    </Animated.View>
  );
}

/** The sum behind the main number, line by line, so it never has to be trusted. */
function Explained({ open, onClose, flow, ahead, main }: {
  open: boolean;
  onClose: () => void;
  flow: MonthFlow;
  ahead: Ahead;
  main: Headline;
}) {
  const s = useStyles();
  const router = useRouter();
  const { money } = useLedger();
  const go = (href: '/budgets' | '/money-in' | '/ahead'): void => {
    onClose();
    router.push(href);
  };

  const by = shortDay(ahead.tightest.on);
  const counted = ahead.days.filter((d) => d.on <= ahead.tightest.on).flatMap((d) => d.moves).filter(isSure).map((m) => m.amount);
  const add = (sign: 1 | -1): number => counted.filter((n) => n * sign > 0).reduce((n, x) => n + x, 0);

  const lines: [string, number][] = (main.basis === 'free' ? [
    ['You have now', ahead.start],
    [`Coming in by ${by}`, add(1)],
    [`Bills by ${by}`, add(-1)],
    [`Food until ${by}`, -ahead.tightest.food],
  ] as [string, number][] : [
    ...(main.basis === 'budget' ? [['Your budget', main.limit]] : [
      ['Money coming in this month', flow.income],
      ['Friends gave back', flow.gotBack],
      ['You borrowed', flow.borrowed],
    ]),
    ['Spent so far', -flow.spent],
    ['Bills still to come', -flow.due],
    ...(main.basis === 'budget' ? [] : [
      ['You lent', -flow.lent],
      ['You gave back', -flow.paidBack],
    ]),
  ] as [string, number][]).filter(([, amount]) => Math.abs(amount) >= 1);

  return (
    <Sheet open={open} onClose={onClose} title="How this is worked out">
      <Card style={s.lines}>
        {lines.map(([label, amount]) => (
          <View key={label} style={s.lineRow}>
            <Text style={s.fill}>{label}</Text>
            <Text kind="strong" tabular>{money(amount)}</Text>
          </View>
        ))}
        {main.basis !== 'none' && (
          <View style={[s.lineRow, s.lineTotal]}>
            <Text kind="heading" style={s.fill}>{main.amount < 0 ? 'Short by' : main.basis === 'free' ? 'Free to spend' : 'Left to spend'}</Text>
            <Text kind="heading" tabular>{money(Math.abs(main.amount))}</Text>
          </View>
        )}
      </Card>
      {flow.expected > 0 && main.basis === 'income' && (
        <Text kind="small" tone="muted" center>{money(flow.expected)} of it has not arrived yet.</Text>
      )}
      {main.basis === 'free' && (
        <Text kind="small" tone="muted" center>{by} is the day with the least left. Money friends owe you is not counted until it is back.</Text>
      )}
      <Button label={main.basis === 'free' ? 'See every day ahead' : 'See money coming in'} look="soft" onPress={() => go(main.basis === 'free' ? '/ahead' : '/money-in')} testID="home-ahead" />
      <Button label={main.limit > 0 ? 'Change my budget' : 'Set a budget'} look="plain" onPress={() => go('/budgets')} testID="home-budget" />
    </Sheet>
  );
}

// ------------------------------------------------------------------ tiles --

function WalletCard() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { pockets, money } = useLedger();
  const { have, owe } = worth(pockets);
  const label = `Your wallet. You have ${money(have)}${owe > 0 ? `, and ${money(owe)} to pay on cards` : ''}`;
  return (
    <Press onPress={() => router.push('/wallet')} scale={0.985} label={label} testID="home-wallet">
      <Pouch all={pockets} width={width - GUTTER * 2} most={SHOWN_CARDS} />
    </Press>
  );
}

function Tiles() {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { loans, earnings, today, money, convert } = useLedger();

  const lent = useMemo(() => openDebts(loans, 'lent', today, convert), [loans, today, convert]);
  const borrowed = useMemo(() => openDebts(loans, 'borrowed', today, convert), [loans, today, convert]);
  // Someone who only owes sees what they owe, rather than an empty tile.
  const debts = lent.length > 0 ? lent : borrowed;
  const owed = debts.reduce((n, d) => n + d.amount, 0);

  const months = useMemo(() => {
    const wanted = monthsEnding(monthOf(today), 6);
    return monthTotals(arrivals(earnings, firstDay(wanted[0]), today, convert), wanted).map((m) => m.amount);
  }, [earnings, today, convert]);

  const came = money(months[months.length - 1]);
  // Two tiles share the width, each with its own padding.
  const room = (width - GUTTER * 2 - 10) / 2 - 32;
  const fit = (amount: string) => ({ fontSize: fitAmount(amount, room, 32) });

  return (
    <View style={[s.pair, s.tiles]}>
      <Press
        onPress={() => (debts.length > 0 ? router.navigate('/people') : router.push('/lend'))}
        style={s.tile}
        testID="home-friends"
      >
        <Text kind="strong">{debts.length === 0 ? 'Lent to a friend?' : lent.length > 0 ? 'They owe you' : 'You owe friends'}</Text>
        {debts.length > 0 ? (
          <View style={s.faces}>
            {debts.slice(0, 3).map((d, i) => (
              <View key={d.key} style={[s.face, i > 0 && s.faceOver]}><Avatar name={d.name} size={42} /></View>
            ))}
          </View>
        ) : <View style={s.round}><Ionicons name="people" size={22} color={color.accent} /></View>}
        {debts.length > 0
          ? <Text kind="title" numberOfLines={1} maxFontSizeMultiplier={1} style={fit(money(owed))}>{money(owed)}</Text>
          : <Text kind="small" tone="muted">Write it down and we will remind you</Text>}
      </Press>
      <Press
        onPress={() => router.push(earnings.length > 0 ? '/money-in' : '/income')}
        style={s.tile}
        testID="home-income"
      >
        <Text kind="strong">{earnings.length > 0 ? 'Money came in' : 'Get a salary?'}</Text>
        {earnings.length > 0
          ? <MiniBars amounts={months} />
          : <View style={s.round}><Ionicons name="arrow-down" size={22} color={color.accent} /></View>}
        {earnings.length > 0
          ? <Text kind="title" numberOfLines={1} maxFontSizeMultiplier={1} style={fit(came)}>{came}</Text>
          : <Text kind="small" tone="muted">Add it once and it repeats by itself</Text>}
      </Press>
    </View>
  );
}

// ------------------------------------------------------------------- next --

/** Money going out and coming in, in the order it happens, and the first day it runs out. */
function Next({ moves, ahead }: { moves: readonly Move[]; ahead: Ahead | null }) {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { money, today } = useLedger();
  if (moves.length === 0) return null;

  const shown = moves.slice(0, SHOWN_MOVES);
  const short = ahead?.short;
  return (
    <View>
      <SectionTitle title="Coming up" action="See all" onAction={() => router.push('/ahead')} />
      {short && (
        <Press onPress={() => router.push('/ahead')} scale={0.98} style={s.short} testID="home-short">
          <Ionicons name="alert-circle" size={22} color={color.bad} />
          <Text kind="label" tone="bad" style={s.fill}>{money(Math.ceil(-short.sure))} short {onDay(short.on, today)}</Text>
          <Ionicons name="chevron-forward" size={18} color={color.bad} />
        </Press>
      )}
      {shown.map((m, i) => <MoveRow key={m.id} move={m} last={i === shown.length - 1} />)}
    </View>
  );
}

// --------------------------------------------------------------- question --

/** Something in the wallet that does not add up. */
function DoubtCard({ doubt }: { doubt: Doubt }) {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { money } = useLedger();
  const { method, now } = doubt.pocket;
  const card = (): void => router.push({ pathname: '/card/[id]', params: { id: method.id } });
  const wallet = (): void => router.push({ pathname: '/wallet', params: { open: method.id } });

  const { title, body, action, go } = (() => {
    switch (doubt.kind) {
      case 'overdue':
        return {
          title: `${method.label} bill was due ${shortDay(doubt.bill.due!)}`,
          body: `${money(doubt.bill.left)} is still to pay. Banks add a fee and interest for every late day.`,
          action: 'Paid it?', go: card,
        };
      case 'minus':
        return {
          title: `${method.label} is ${money(-(now ?? 0))} below zero`,
          body: 'Something that came in was probably not written down.',
          action: 'Check it', go: wallet,
        };
      case 'limit':
        return {
          title: `${method.label} is ${money(doubt.over)} over its limit`,
          body: 'Banks charge a fee for this. Pay a part of it early.',
          action: 'See the card', go: card,
        };
    }
  })();
  return (
    <Card style={s.question}>
      <View style={s.ask}>
        <View style={s.alarm}><Ionicons name="alert" size={24} color={color.bad} /></View>
        <View style={s.fill}>
          <Text kind="strong">{title}</Text>
          <Text kind="small" tone="muted">{body}</Text>
        </View>
      </View>
      <Button label={action} look="soft" onPress={go} testID="home-doubt" />
    </Card>
  );
}

/** A charge that is close enough to decide about. */
function Question({ charge, more }: { charge: Charge; more: number }) {
  const s = useStyles();
  const { keepSub, snoozeSub, setSubStatus, money, convert } = useLedger();
  const [busy, setBusy] = useState<'keep' | 'later' | 'cancel' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Subscription | null>(null);
  const { sub, days } = charge;

  const run = async (what: NonNullable<typeof busy>, work: () => Promise<void>): Promise<void> => {
    setBusy(what);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save that.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card style={s.question}>
      <View style={s.ask}>
        <BrandIcon name={sub.name} domain={sub.domain} category={sub.category} size={48} />
        <View style={s.fill}>
          <Text kind="strong">{sub.name} takes {money(convert(sub.amount, sub.currency))} {whenLabel(days).toLowerCase()}</Text>
          <Text kind="small" tone="muted">
            {more > 0 ? `Still worth it? ${more} more to check after this.` : 'Still worth it?'}
          </Text>
        </View>
      </View>
      {problem && <Notice text={problem} />}
      <View style={s.answers}>
        <Button label="Keep" look="soft" onPress={() => void run('keep', () => keepSub(sub))} busy={busy === 'keep'} disabled={busy !== null} style={s.fill} testID="ask-keep" />
        <Button label="Cancel" look="danger" onPress={() => setCancelling(sub)} busy={busy === 'cancel'} disabled={busy !== null} style={s.fill} testID="ask-cancel" />
        <Button label="Later" look="plain" onPress={() => void run('later', () => snoozeSub(sub.id, 1))} busy={busy === 'later'} disabled={busy !== null} testID="ask-later" />
      </View>
      <CancelSheet
        sub={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={(gone) => {
          setCancelling(null);
          void run('cancel', () => setSubStatus(gone.id, 'cancelled'));
        }}
      />
    </Card>
  );
}

// ---------------------------------------------------------------- savings --

function SavingsCard() {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { money, about } = useLedger();
  const { total, tips, kept, ask } = useSavings();
  if (tips.length === 0 && kept.amount === 0 && ask.length === 0) return null;

  const [title, detail] =
    tips.length > 0
      ? [`You could save ${about(total)} a year`, `${tips.length} ${tips.length === 1 ? 'idea' : 'ideas'} from your own subscriptions`]
      : kept.amount > 0
        ? [`You have kept ${money(kept.amount)}`, `by cancelling ${kept.count} ${kept.count === 1 ? 'thing' : 'things'}`]
        : ['Are you using all of them?', 'Answer for each one and see what you could save'];

  return (
    <Press onPress={() => router.push('/savings')} scale={0.98} style={s.savings} testID="home-savings">
      <View style={s.savingsIcon}><Ionicons name="leaf" size={24} color={color.good} /></View>
      <View style={s.fill}>
        <Text kind="strong" tone="good">{title}</Text>
        <Text kind="small" tone="soft">
          {tips.length > 0 && kept.amount > 0 ? `${money(kept.amount)} kept so far by cancelling` : detail}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={color.good} />
    </Press>
  );
}

/** Asked once there is something to be reminded about, never at launch. */
function ReminderOffer() {
  const s = useStyles();
  const { subs, loans, pockets, currency } = useLedger();
  const [offered, setOffered] = useState(false);

  // It may have been answered on another screen.
  useFocusEffect(useCallback(() => {
    void getNotifPermission().then((p) => setOffered(p === 'askable'));
  }, []));

  if (!offered || !(loans.some((l) => l.due_on) || subs.some((x) => x.status === 'active') || pockets.some((p) => p.due))) return null;
  return (
    <Card style={[s.question, s.offer]}>
      <View>
        <Text kind="strong">Never miss a date</Text>
        <Text kind="small" tone="muted">A reminder a few days before each bill, and before a friend is due to pay you back.</Text>
      </View>
      <Button
        label="Turn on reminders"
        look="soft"
        icon="notifications"
        onPress={() => void requestNotifPermission().then((p) => {
          setOffered(p === 'askable');
          if (p === 'granted') void rescheduleReminders({ subs, loans, pockets, currency });
        })}
        testID="home-reminders"
      />
    </Card>
  );
}

// ----------------------------------------------------------------- set up --

/** What is still missing before the main number means anything. */
function SetUp({ known }: { known: boolean }) {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { incomes, subs } = useLedger();
  const [hidden, setHidden] = useState(true);
  const steps: { from: 'cash' | 'income' | 'bills'; label: string; icon: Icon; ready: boolean }[] = [
    { from: 'cash', label: 'What you have today', icon: 'wallet', ready: known },
    { from: 'income', label: 'What comes in every month', icon: 'arrow-down', ready: incomes.length > 0 },
    { from: 'bills', label: 'What goes out every month', icon: 'repeat', ready: subs.length > 0 },
  ];
  const missing = steps.filter((x) => !x.ready).length;
  const nothing = missing === steps.length;

  // Read again on return: the questions may have been skipped meanwhile.
  useFocusEffect(useCallback(() => {
    void isWelcomed().then(setHidden);
  }, []));

  if (missing === 0 || (hidden && !nothing)) return null;
  return (
    <Card style={s.start}>
      <Text kind="heading">{nothing ? 'Start here' : 'Finish setting up'}</Text>
      <Text tone="soft">Answer these once and you always know what is free to spend.</Text>
      {steps.map((x) => (
        <Press key={x.from} onPress={() => router.push({ pathname: '/welcome', params: { from: x.from } })} style={s.step} scale={0.98} testID={`setup-${x.from}`}>
          <View style={[s.round, x.ready && s.roundDone]}><Ionicons name={x.ready ? 'checkmark' : x.icon} size={22} color={x.ready ? color.good : color.accent} /></View>
          <Text kind="strong" tone={x.ready ? 'muted' : 'ink'} style={s.fill}>{x.label}</Text>
          {!x.ready && <Ionicons name="chevron-forward" size={18} color={color.faint} />}
        </Press>
      ))}
      {!nothing && (
        <Button
          label="Not now"
          look="plain"
          onPress={() => {
            setHidden(true);
            void markWelcomed();
          }}
          testID="setup-hide"
        />
      )}
    </Card>
  );
}

function Loading() {
  const s = useStyles();
  return (
    <View style={s.loading} accessibilityLabel="Loading">
      <Skeleton height={310} round={radius.xl} />
      <View style={s.pair}>
        <Skeleton height={158} round={radius.lg} style={s.fill} />
        <Skeleton height={158} round={radius.lg} style={s.fill} />
      </View>
      <Skeleton height={220} round={radius.lg} />
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  night: { flex: 1, backgroundColor: t.color.night },
  scroll: { flexGrow: 1 },

  panel: {
    paddingHorizontal: GUTTER, paddingBottom: 44, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl,
  },
  dawn: { borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  // An iPhone lets a page be pulled past its ends. These carry the colours on.
  above: { position: 'absolute', left: 0, right: 0, bottom: '90%', height: 1000, backgroundColor: t.color.panel },
  below: { position: 'absolute', left: 0, right: 0, top: '90%', height: 1000, backgroundColor: t.color.page },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 22 },
  hello: { flex: 1, fontSize: 18, fontWeight: '500' },
  avatar: {
    width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.fill,
  },
  big: { color: t.color.onPanel },

  band: { paddingHorizontal: GUTTER - 4, paddingBottom: 16, gap: 14, minHeight: 100 },
  pillWrap: { alignItems: 'center', marginTop: -23 },
  pill: {
    height: 46, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 23, borderWidth: 4,
    borderColor: t.color.night, backgroundColor: t.color.goodFill,
  },
  pillBad: { backgroundColor: t.color.badFill },
  pair: { flexDirection: 'row', gap: 10 },

  sheet: {
    flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: 20, backgroundColor: t.color.page,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
  },
  loading: { gap: 10 },
  tiles: { marginTop: 24 },
  short: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, marginBottom: 4,
    borderRadius: radius.md, backgroundColor: t.color.badTint,
  },
  tile: {
    flex: 1, minHeight: 162, gap: 10, justifyContent: 'space-between', padding: 16, borderRadius: radius.lg,
    backgroundColor: t.color.card,
  },
  faces: { flexDirection: 'row' },
  face: { borderRadius: 25, borderWidth: 3, borderColor: t.color.card, marginLeft: -3 },
  faceOver: { marginLeft: -13 },
  round: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  lines: { paddingVertical: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46 },
  lineTotal: { borderTopWidth: 1.5, borderTopColor: t.color.line, marginTop: 4, paddingTop: 6, minHeight: 56 },

  question: { marginBottom: 14, gap: 14 },
  offer: { marginTop: 14, marginBottom: 0 },
  alarm: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.badTint },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  answers: { flexDirection: 'row', gap: 8 },

  savings: {
    flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 24, padding: 16,
    borderRadius: radius.lg, backgroundColor: t.color.goodTint,
  },
  savingsIcon: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.card,
  },

  start: { gap: 6, marginBottom: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62 },
  roundDone: { backgroundColor: t.color.goodTint },
}));
