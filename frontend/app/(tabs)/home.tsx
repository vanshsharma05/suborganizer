import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation, FadeIn, interpolate, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle,
  useSharedValue, ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Subscription } from '@/src/api';
import { useAuth } from '@/src/auth-context';
import { budgetPosition, WHOLE_MONTH } from '@/src/budget';
import { CancelSheet } from '@/src/cancel-sheet';
import { monthFlow, nextMoves, type MonthFlow } from '@/src/cash-flow';
import { MiniBars } from '@/src/charts';
import { shiftISODate } from '@/src/dates';
import { EntryRow } from '@/src/entry-row';
import { arrivals } from '@/src/income';
import { monthName, ordinal } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { openDebts } from '@/src/loans';
import { firstDay, frequentSpends, lastDay, monthOf, monthsEnding, monthTotals, type Entry } from '@/src/month';
import { BigAmount, fitAmount, Press, Skeleton } from '@/src/motion';
import { MoveRow } from '@/src/move-row';
import { getNotifPermission, requestNotifPermission, rescheduleReminders } from '@/src/notifications';
import { SERVICES } from '@/src/services';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import {
  Avatar, BrandIcon, Button, Card, CategoryIcon, Notice, SectionTitle, Sheet, useNavSpace, usePull,
} from '@/src/ui';
import { needsAnswer, whenLabel, type Charge } from '@/src/upcoming';
import { useSavings } from '@/src/use-savings';
import { holdsMoney, pockets } from '@/src/wallet';

/** How far ahead "Next" looks. A month always includes the next salary. */
const DAYS_AHEAD = 31;
const SHOWN_MOVES = 4;

export default function Home() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const ledger = useLedger();
  const { entries, subs, budgets, loans, incomes, ready, error, today, convert, currency, refresh } = ledger;
  const pull = usePull(refresh);
  const navSpace = useNavSpace();
  const [explained, setExplained] = useState(false);

  const flow = useMemo(
    () => monthFlow({ entries, subs, incomes, loans, today, convert }),
    [entries, subs, incomes, loans, today, convert],
  );
  const budget = budgets.find((b) => b.category === WHOLE_MONTH);
  const main = headline(flow, budget ? convert(budget.amount, budget.currency) : 0, incomes.length > 0, today);

  const asking = useMemo(() => needsAnswer(subs, today), [subs, today]);
  const again = useMemo(() => frequentSpends(entries, 6), [entries]);
  const fresh = ready && [entries, subs, loans, incomes].every((list) => list.length === 0);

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
          <View style={s.top}>
            <Text tone="onPanel" style={s.hello} accessibilityRole="header">
              Hi {user?.name},{'\n'}{fresh ? 'let us set up your month' : 'here is your month'}
            </Text>
            <Press onPress={() => router.push('/profile')} scale={0.92} label="Your profile" testID="home-profile">
              <View style={s.avatar}>
                <Text kind="heading" tone="onFill" maxFontSizeMultiplier={1}>{(user?.name ?? '').charAt(0).toUpperCase()}</Text>
              </View>
            </Press>
          </View>
          <Animated.View style={sink}>
            <Press onPress={() => setExplained(true)} scale={0.985} label="How this is worked out" testID="home-left">
              <Text kind="strong" tone="onPanel" center>
                {main.basis === 'none' ? `Spent in ${monthName(monthOf(today), today)}` : 'Left to spend'}
              </Text>
              <BigAmount value={main.amount} currency={currency} width={width - GUTTER * 2} center style={s.big} />
            </Press>
          </Animated.View>
        </View>

        <View style={s.band}>
          {ready && <Pill main={main} onPress={() => (main.basis === 'none' ? router.push('/income') : setExplained(true))} />}
          <View style={s.pair}>
            <Button label="I spent" icon="arrow-up" look="night" style={s.fill} onPress={() => router.push('/add')} testID="home-spent" />
            <Button label="I got" icon="arrow-down" look="night" style={s.fill} onPress={() => router.push('/income')} testID="home-got" />
          </View>
        </View>

        <View style={[s.sheet, { paddingBottom: navSpace + 12 }]}>
          <View style={s.below} />
          {error && <Notice text={error} tone="warn" action="Try again" onAction={() => void refresh()} />}
          {!ready ? <Loading /> : fresh ? <FirstTime /> : (
            <>
              <Tiles />
              {asking.length > 0 && <Question charge={asking[0]} more={asking.length - 1} />}
              <Next skip={asking[0]?.sub.id} />
              {again.length > 0 && <SpendAgain spends={again} />}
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
      <Explained open={explained} onClose={() => setExplained(false)} flow={flow} main={main} />
    </View>
  );
}

// ------------------------------------------------------------- main number --

type Headline = {
  /** Where the number comes from. A budget someone set beats one we worked out. */
  basis: 'budget' | 'income' | 'none';
  amount: number;
  perDay: number;
  limit: number;
};

function headline(flow: MonthFlow, limit: number, earns: boolean, today: string): Headline {
  if (limit > 0) {
    const { left, over, perDay } = budgetPosition({ budget: limit, spent: flow.spent, due: flow.due, today });
    return { basis: 'budget', amount: over > 0 ? -over : left, perDay, limit };
  }
  if (earns) return { basis: 'income', amount: flow.left, perDay: flow.perDay, limit };
  return { basis: 'none', amount: flow.spent, perDay: 0, limit };
}

/** Sits across the edge of the panel and says what the number means today. */
function Pill({ main, onPress }: { main: Headline; onPress: () => void }) {
  const s = useStyles();
  const { money, today } = useLedger();
  const short = main.basis !== 'none' && main.amount < 0;
  const text =
    main.basis === 'none' ? 'Add your income to see what is left'
    : short ? `${money(-main.amount)} ${main.basis === 'budget' ? 'over your budget' : 'more out than in'}`
    : `${money(main.perDay)} a day till the ${ordinal(lastDay(monthOf(today)))}`;
  return (
    <Animated.View entering={ZoomIn.springify().damping(18).stiffness(220).delay(260)} style={s.pillWrap}>
      <Press onPress={onPress} style={[s.pill, short && s.pillBad]} testID="home-pill">
        <Text kind="label" tone="onNight" numberOfLines={1}>{text}</Text>
      </Press>
    </Animated.View>
  );
}

/** The sum behind the main number, line by line, so it never has to be trusted. */
function Explained({ open, onClose, flow, main }: {
  open: boolean;
  onClose: () => void;
  flow: MonthFlow;
  main: Headline;
}) {
  const s = useStyles();
  const router = useRouter();
  const { money } = useLedger();
  const go = (href: '/budgets' | '/money-in'): void => {
    onClose();
    router.push(href);
  };

  const lines = ([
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
            <Text kind="strong" tabular>{amount < 0 ? '−' : ''}{money(Math.abs(amount))}</Text>
          </View>
        ))}
        {main.basis !== 'none' && (
          <View style={[s.lineRow, s.lineTotal]}>
            <Text kind="heading" style={s.fill}>{main.amount < 0 ? 'Short by' : 'Left to spend'}</Text>
            <Text kind="heading" tabular>{money(Math.abs(main.amount))}</Text>
          </View>
        )}
      </Card>
      {flow.expected > 0 && main.basis === 'income' && (
        <Text kind="small" tone="muted" center>{money(flow.expected)} of it has not arrived yet.</Text>
      )}
      <Button label={main.basis === 'budget' ? 'Change my budget' : 'Set a budget instead'} look="soft" onPress={() => go('/budgets')} testID="home-budget" />
      <Button label="See money coming in" look="plain" onPress={() => go('/money-in')} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ tiles --

function Tiles() {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { loans, incomes, methods, expenses, subs, changes, today, money, convert } = useLedger();

  const lent = useMemo(() => openDebts(loans, 'lent', today, convert), [loans, today, convert]);
  const borrowed = useMemo(() => openDebts(loans, 'borrowed', today, convert), [loans, today, convert]);
  // Someone who only owes sees what they owe, rather than an empty tile.
  const debts = lent.length > 0 ? lent : borrowed;
  const owed = debts.reduce((n, d) => n + d.amount, 0);

  const months = useMemo(() => {
    const wanted = monthsEnding(monthOf(today), 6);
    return monthTotals(arrivals(incomes, firstDay(wanted[0]), today, convert), wanted).map((m) => m.amount);
  }, [incomes, today, convert]);

  const came = money(months[months.length - 1]);
  // Two tiles share the width, each with its own padding.
  const room = (width - GUTTER * 2 - 10) / 2 - 32;
  const fit = (amount: string) => ({ fontSize: fitAmount(amount, room, 32) });

  const held = useMemo(
    () => pockets(methods, { expenses, subs, changes, loans, incomes, today, convert })
      .filter((p) => holdsMoney(p.method) && p.now !== null),
    [methods, expenses, subs, changes, loans, incomes, today, convert],
  );

  return (
    <View style={s.tiles}>
      <View style={s.pair}>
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
            ? <Text kind="title" numberOfLines={1} style={fit(money(owed))}>{money(owed)}</Text>
            : <Text kind="small" tone="muted">Write it down and we will remind you</Text>}
        </Press>
        <Press
          onPress={() => router.push(incomes.length > 0 ? '/money-in' : '/income')}
          style={s.tile}
          testID="home-income"
        >
          <Text kind="strong">{incomes.length > 0 ? 'Money came in' : 'Do you get a salary?'}</Text>
          {incomes.length > 0
            ? <MiniBars amounts={months} />
            : <View style={s.round}><Ionicons name="arrow-down" size={22} color={color.accent} /></View>}
          {incomes.length > 0
            ? <Text kind="title" numberOfLines={1} style={fit(came)}>{came}</Text>
            : <Text kind="small" tone="muted">Add it once and it repeats by itself</Text>}
        </Press>
      </View>
      <Press onPress={() => router.push('/wallet')} style={s.wallet} testID="home-wallet">
        <View style={s.round}><Ionicons name="wallet" size={22} color={color.accent} /></View>
        <View style={s.fill}>
          <Text kind="strong">In your wallet</Text>
          <Text kind="small" tone="muted" numberOfLines={1}>
            {held.length > 0 ? held.map((p) => p.method.label).join(', ') : 'Say how much you have in cash and bank'}
          </Text>
        </View>
        {held.length > 0
          ? <Text kind="heading" tabular>{money(held.reduce((n, p) => n + p.now!, 0))}</Text>
          : <Ionicons name="chevron-forward" size={20} color={color.faint} />}
      </Press>
    </View>
  );
}

// ------------------------------------------------------------------- next --

/** Money going out and coming in, in the order it happens. */
function Next({ skip }: {
  /** Already being asked about above. */
  skip?: string;
}) {
  const { subs, incomes, loans, today, convert } = useLedger();
  const [all, setAll] = useState(false);
  const moves = useMemo(
    () => nextMoves({ subs, incomes, loans, today, until: shiftISODate(today, DAYS_AHEAD), convert })
      .filter((m) => m.kind !== 'charge' || m.charge.sub.id !== skip),
    [subs, incomes, loans, today, convert, skip],
  );
  if (moves.length === 0) return null;

  const shown = all ? moves : moves.slice(0, SHOWN_MOVES);
  return (
    <Animated.View layout={LinearTransition.duration(240)}>
      <SectionTitle
        title="Next"
        action={moves.length > SHOWN_MOVES ? (all ? 'Show less' : 'See all') : undefined}
        onAction={() => setAll(!all)}
      />
      {shown.map((m, i) => (
        <Animated.View key={m.id} entering={i < SHOWN_MOVES ? undefined : FadeIn.duration(220)}>
          <MoveRow move={m} last={i === shown.length - 1} />
        </Animated.View>
      ))}
    </Animated.View>
  );
}

// --------------------------------------------------------------- question --

/** A charge that is close enough to decide about. */
function Question({ charge, more }: { charge: Charge; more: number }) {
  const s = useStyles();
  const { keepSub, snoozeSub, setSubStatus, money, convert } = useLedger();
  const [busy, setBusy] = useState<'keep' | 'later' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Subscription | null>(null);
  const { sub, days } = charge;

  const run = async (what: typeof busy, work: () => Promise<void>): Promise<void> => {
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
        <Button label="Keep" look="soft" onPress={() => void run('keep', () => keepSub(sub))} busy={busy === 'keep'} style={s.fill} testID="ask-keep" />
        <Button label="Cancel" look="danger" onPress={() => setCancelling(sub)} style={s.fill} testID="ask-cancel" />
        <Button label="Later" look="plain" onPress={() => void run('later', () => snoozeSub(sub.id, 1))} busy={busy === 'later'} style={s.later} testID="ask-later" />
      </View>
      <CancelSheet
        sub={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={(gone) => {
          setCancelling(null);
          void run(null, () => setSubStatus(gone.id, 'cancelled'));
        }}
      />
    </Card>
  );
}

// ------------------------------------------------------------ spend again --

/** One tap opens a repeat of something bought often, ready to save. */
function SpendAgain({ spends }: { spends: Entry[] }) {
  const s = useStyles();
  const router = useRouter();
  const { money } = useLedger();
  return (
    <>
      <SectionTitle title="Add again" />
      <View style={s.again}>
        {spends.map((e) => (
          <Press
            key={e.id}
            onPress={() => router.push({ pathname: '/add', params: { like: e.sourceId } })}
            haptic="select"
            style={s.repeat}
            testID={`again-${e.name}`}
          >
            <CategoryIcon category={e.category} size={36} />
            <View style={s.shrink}>
              <Text kind="label" numberOfLines={1}>{e.name}</Text>
              <Text kind="small" tone="muted" tabular>{money(e.amount)}</Text>
            </View>
          </Press>
        ))}
      </View>
    </>
  );
}

// ---------------------------------------------------------------- savings --

function SavingsCard() {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { money } = useLedger();
  const { total, tips, kept, ask } = useSavings();
  if (tips.length === 0 && kept.amount === 0 && ask.length === 0) return null;

  const [title, detail] =
    tips.length > 0
      ? [`You could save ${money(total)} a year`, `${tips.length} ${tips.length === 1 ? 'idea' : 'ideas'} from your own subscriptions`]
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
  const { subs, loans } = useLedger();
  const [offered, setOffered] = useState(false);

  useEffect(() => {
    void getNotifPermission().then((p) => setOffered(p === 'askable'));
  }, []);

  if (!offered || !(loans.some((l) => l.due_on) || subs.some((x) => x.status === 'active'))) return null;
  return (
    <Card style={s.question}>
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
          if (p === 'granted') void rescheduleReminders({ subs, loans });
        })}
        testID="home-reminders"
      />
    </Card>
  );
}

// ------------------------------------------------------------- first time --

/** The quickest route to a number worth seeing: pick one, type its price. */
function FirstTime() {
  const s = useStyles();
  const router = useRouter();
  return (
    <>
      <Card style={s.start}>
        <Text kind="heading">What do you pay for every month?</Text>
        <Text tone="soft">Pick one, type the price, and see what it costs you in a year.</Text>
        <View style={s.services}>
          {SERVICES.slice(0, 8).map((x) => (
            <Press
              key={x.name}
              onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: 'new', service: x.name } })}
              haptic="select"
              label={x.name}
              style={s.service}
              testID={`start-${x.name}`}
            >
              <BrandIcon name={x.name} domain={x.domain} category={x.category} size={52} />
              <Text kind="small" center numberOfLines={2} maxFontSizeMultiplier={1.1}>{x.name}</Text>
            </Press>
          ))}
        </View>
        <Button label="Something else" look="soft" onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: 'new' } })} />
      </Card>
      <Card style={s.start}>
        <Text kind="heading">What comes in every month?</Text>
        <Text tone="soft">Add your salary or pocket money once. From then on you see what is left to spend, every day.</Text>
        <Button label="Add my income" onPress={() => router.push('/income')} testID="start-income" />
      </Card>
    </>
  );
}

function Loading() {
  const s = useStyles();
  return (
    <View style={s.tiles} accessibilityLabel="Loading">
      <View style={s.pair}>
        <Skeleton height={158} round={radius.lg} style={s.fill} />
        <Skeleton height={158} round={radius.lg} style={s.fill} />
      </View>
      <Skeleton height={78} round={radius.lg} />
      <Skeleton height={220} round={radius.lg} />
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  night: { flex: 1, backgroundColor: t.color.night },
  scroll: { flexGrow: 1 },

  panel: {
    paddingHorizontal: GUTTER, paddingBottom: 44, backgroundColor: t.color.panel,
    borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl,
  },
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
    height: 46, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 23, borderWidth: 4,
    borderColor: t.color.night, backgroundColor: t.color.goodFill,
  },
  pillBad: { backgroundColor: t.color.badFill },
  pair: { flexDirection: 'row', gap: 10 },

  sheet: {
    flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: 20, backgroundColor: t.color.page,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
  },
  tiles: { gap: 10 },
  tile: {
    flex: 1, height: 162, justifyContent: 'space-between', padding: 16, borderRadius: radius.lg,
    backgroundColor: t.color.card,
  },
  faces: { flexDirection: 'row' },
  face: { borderRadius: 25, borderWidth: 3, borderColor: t.color.card, marginLeft: -3 },
  faceOver: { marginLeft: -13 },
  round: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  wallet: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg,
    backgroundColor: t.color.card,
  },
  lines: { paddingVertical: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46 },
  lineTotal: { borderTopWidth: 1.5, borderTopColor: t.color.line, marginTop: 4, paddingTop: 6, minHeight: 56 },

  question: { marginTop: 14, gap: 14 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  answers: { flexDirection: 'row', gap: 8 },
  later: { minWidth: 84 },

  again: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  repeat: {
    flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.pill, padding: 8,
    paddingRight: 18, maxWidth: 220, backgroundColor: t.color.card,
  },

  savings: {
    flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 24, padding: 16,
    borderRadius: radius.lg, backgroundColor: t.color.goodTint,
  },
  savingsIcon: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.card,
  },

  start: { gap: 10, marginBottom: 14 },
  services: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16, marginVertical: 10 },
  service: { width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
}));
