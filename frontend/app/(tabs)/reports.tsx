import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/src/auth-context';
import { categoryOf, type CategoryId } from '@/src/categories';
import { MonthBars, Ring, ShareLine } from '@/src/charts';
import { EntryRow } from '@/src/entry-row';
import { FREE_MONTHS, PRO_MONTHS } from '@/src/entitlements';
import { arrivals } from '@/src/income';
import { monthName, shortMonth } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import {
  biggestMove, compareMonth, firstDay, groupBy, lastDay, monthOf, monthsEnding, monthTotals, sum,
  type Entry, type Slice,
} from '@/src/month';
import { BigAmount, Press, Skeleton } from '@/src/motion';
import { methodIcon } from '@/src/payment-methods';
import { Paywall, type Want } from '@/src/paywall';
import { PickRow } from '@/src/pickers';
import { usePurchases } from '@/src/purchases';
import { monthReportHtml, workClaimHtml } from '@/src/report-pdf';
import { plainName } from '@/src/services';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Card, CategoryIcon, Empty, Notice, Screen, SectionTitle, TabTitle, useNavSpace, usePull } from '@/src/ui';
import { usePdf } from '@/src/use-pdf';

export default function Reports() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const navSpace = useNavSpace();
  const { width } = useWindowDimensions();
  const { color } = useTheme();
  const { entries, ready, today, currency, money, refresh } = useLedger();
  const { unlocked } = usePurchases();
  const pull = usePull(refresh);
  const pdf = usePdf();
  const [month, setMonth] = useState(() => monthOf(today));
  const [year, setYear] = useState(false);
  const [want, setWant] = useState<Want | null>(null);
  const shown = monthsEnding(monthOf(today), year ? PRO_MONTHS : FREE_MONTHS);

  const report = useMemo(() => {
    const own = entries.filter((e) => monthOf(e.on) === month);
    const versus = compareMonth(entries, month, today);
    return {
      own,
      versus: versus && {
        ...versus,
        text: versusText(versus.difference, monthName(versus.previousMonth, today), versus.soFar, money),
      },
      move: biggestMove(entries, month, today),
      categories: groupBy(own, (e) => e.category),
      methods: groupBy(own, (e) => e.method),
    };
  }, [entries, month, today, money]);

  if (ready && entries.length === 0) {
    return (
      <Screen tab onRefresh={refresh}>
        <TabTitle title="Reports" />
        <Empty
          icon="pie-chart"
          title="Your reports start with one payment"
          body="Add what you spend and this page shows where it goes, month by month."
          action="Add a spend"
          onAction={() => router.push('/add')}
        />
      </Screen>
    );
  }

  return (
    <View style={s.page}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl {...pull} progressViewOffset={insets.top} />}
      >
        <View style={[s.top, { paddingTop: insets.top + 18 }]}>
          <Text kind="strong" center accessibilityRole="header">Spent in {monthName(month, today)}</Text>
          <BigAmount value={sum(report.own)} currency={currency} width={width - GUTTER * 2} most={76} center />
          <Versus text={report.versus?.text ?? null} better={(report.versus?.difference ?? 0) <= 0} move={report.move} />
          <View style={s.bars}>
            <MonthBars
              key={shown.length}
              months={monthTotals(entries, shown)}
              selected={month}
              onSelect={setMonth}
              money={money}
              label={shortMonth}
            />
          </View>
          <Press
            onPress={() => {
              if (!unlocked) return setWant('history');
              // A month that is about to leave the chart cannot stay chosen.
              if (year && !monthsEnding(monthOf(today), FREE_MONTHS).includes(month)) setMonth(monthOf(today));
              setYear(!year);
            }}
            style={s.year}
            testID="reports-year"
          >
            {!unlocked && <Ionicons name="lock-closed" size={16} color={color.accent} />}
            <Text kind="label" tone="accent">{year ? 'Show 6 months' : 'Show 12 months'}</Text>
          </Press>
        </View>

        <View style={[s.sheet, { paddingBottom: navSpace + 12 }]}>
          {!ready ? <Skeleton height={420} round={radius.lg} /> : (
            <>
              <WhereItWent key={month} slices={report.categories} name={monthName(month, today)} />
              <InAndOut month={month} spent={sum(report.own)} />
              {report.methods.length > 0 && <HowYouPaid slices={report.methods} />}
              {report.own.length > 2 && <GoodToKnow entries={report.own} month={month} />}
              <Send entries={report.own} month={month} versus={report.versus?.text ?? null} pdf={pdf} />
            </>
          )}
        </View>
      </ScrollView>
      <Paywall want={want ?? pdf.locked} onClose={() => (want ? setWant(null) : pdf.unlock())} />
    </View>
  );
}

/** This month against the last one, in a sentence. */
function Versus({ text, better, move }: {
  text: string | null;
  better: boolean;
  move: { category: CategoryId; difference: number } | null;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const { money } = useLedger();
  if (!text) return null;
  return (
    <View style={s.versus}>
      <View style={s.versusLine}>
        <Ionicons name={better ? 'trending-down' : 'trending-up'} size={22} color={better ? color.good : color.warn} />
        <Text kind="strong" tone={better ? 'good' : 'warn'} style={s.shrink}>{text}</Text>
      </View>
      {move && (
        <Text kind="label" tone="muted" center>
          {categoryOf(move.category).label} moved most, {move.difference < 0 ? 'down' : 'up'} {money(Math.abs(move.difference))}
        </Text>
      )}
    </View>
  );
}

function versusText(difference: number, before: string, soFar: boolean, money: (n: number) => string): string {
  const than = soFar ? `than this point in ${before}` : `than ${before}`;
  if (Math.abs(difference) < 1) return `The same as ${soFar ? 'this point in ' : ''}${before}`;
  return `${money(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'} ${than}`;
}

// ---------------------------------------------------------- where it went --

const SHOWN_PAYMENTS = 6;

function WhereItWent({ slices, name }: { slices: Slice<CategoryId>[]; name: string }) {
  const s = useStyles();
  const { color, dark } = useTheme();
  const { width } = useWindowDimensions();
  const { money } = useLedger();
  const [chosen, setChosen] = useState<CategoryId | null>(null);
  const [all, setAll] = useState(false);

  const total = sum(slices);
  const size = Math.min(290, width - GUTTER * 2 - 36);
  const slice = slices.find((x) => x.key === chosen);
  const choose = (id: CategoryId | null): void => {
    setChosen(id);
    setAll(false);
  };

  if (slices.length === 0) {
    return (
      <Card>
        <Empty icon="pie-chart" title={`Nothing in ${name}`} body="Pick another month, or add a payment for this one." />
      </Card>
    );
  }

  const share = (amount: number): string => {
    const percent = (amount / total) * 100;
    return percent < 1 ? 'under 1%' : `${Math.round(percent)}%`;
  };

  return (
    <Card>
      <Text kind="heading" accessibilityRole="header">Where it went</Text>
      <View style={s.ring}>
        <Ring
          slices={slices}
          size={size}
          selected={chosen}
          onSelect={choose}
          summary={`${money(total)} in ${name}. ${slices.map((x) => `${categoryOf(x.key).label} ${share(x.amount)}`).join(', ')}`}
        >
          <Text kind="label" tone="soft" center numberOfLines={1}>
            {slice ? categoryOf(slice.key).label : 'Total'}
          </Text>
          <Text kind="title" center numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
            {money(slice ? slice.amount : total)}
          </Text>
          <Text kind="small" tone="muted" center>{slice ? share(slice.amount) : 'Tap a colour'}</Text>
        </Ring>
      </View>

      {slices.map((x, i) => {
        const c = categoryOf(x.key);
        const on = x.key === chosen;
        const listed = all ? x.entries : x.entries.slice(0, SHOWN_PAYMENTS);
        return (
          <Animated.View key={x.key} layout={LinearTransition.duration(220)}>
            <Press
              onPress={() => choose(on ? null : x.key)}
              haptic="select"
              scale={0.985}
              expanded={on}
              label={`${c.label}, ${money(x.amount)}, ${share(x.amount)}`}
              testID={`slice-${x.key}`}
            >
              <View style={[s.slice, (i < slices.length - 1 || on) && s.line]}>
                <CategoryIcon category={x.key} size={42} />
                <View style={s.fill}>
                  <View style={s.sliceTop}>
                    <Text kind="strong" style={s.fill}>{c.label}</Text>
                    <Text kind="strong" tabular>{money(x.amount)}</Text>
                  </View>
                  <View style={s.sliceTop}>
                    <View style={s.fill}><ShareLine share={x.amount / total} fill={dark ? c.dark : c.light} /></View>
                    <Text kind="small" tone="muted" tabular style={s.percent}>{share(x.amount)}</Text>
                  </View>
                </View>
                <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={18} color={color.faint} />
              </View>
            </Press>
            {on && (
              <Animated.View entering={FadeIn.duration(220)} style={s.inside}>
                {listed.map((e, n) => (
                  <EntryRow key={e.id} entry={e} dated last={n === listed.length - 1} />
                ))}
                {listed.length < x.entries.length && (
                  <Press onPress={() => setAll(true)} style={s.more}>
                    <Text kind="label" tone="accent">Show all {x.entries.length}</Text>
                  </Press>
                )}
              </Animated.View>
            )}
          </Animated.View>
        );
      })}
    </Card>
  );
}

// ------------------------------------------------------------- in and out --

/** What came in beside what went out, for anyone who writes down both. */
function InAndOut({ month, spent }: { month: string; spent: number }) {
  const s = useStyles();
  const { color } = useTheme();
  const { incomes, today, money, convert } = useLedger();
  const end = month === monthOf(today) ? today : lastDay(month);
  const came = useMemo(
    () => sum(arrivals(incomes, firstDay(month), end, convert)),
    [incomes, month, end, convert],
  );
  if (came === 0) return null;

  const most = Math.max(came, spent);
  const kept = came - spent;
  return (
    <>
      <SectionTitle title="In and out" />
      <Card style={s.paid}>
        {([['Came in', came, color.good], ['Went out', spent, color.violet]] as const).map(([label, amount, fill]) => (
          <View key={label} style={s.method} accessible accessibilityLabel={`${label}, ${money(amount)}`}>
            <View style={s.sliceTop}>
              <Text kind="strong" style={s.fill}>{label}</Text>
              <Text kind="strong" tabular>{money(amount)}</Text>
            </View>
            <ShareLine share={amount / most} fill={fill} />
          </View>
        ))}
        <Text kind="label" tone={kept >= 0 ? 'good' : 'warn'}>
          {kept >= 0 ? `You kept ${money(kept)}` : `${money(-kept)} more went out than came in`}
        </Text>
      </Card>
    </>
  );
}

// ----------------------------------------------------------- how you paid --

function HowYouPaid({ slices }: { slices: Slice[] }) {
  const s = useStyles();
  const { color } = useTheme();
  const { methods, money } = useLedger();
  const total = sum(slices);
  return (
    <>
      <SectionTitle title="How you paid" />
      <Card style={s.paid}>
        {slices.map((x) => (
          <View key={x.key} style={s.method} accessible accessibilityLabel={`${x.key}, ${money(x.amount)}`}>
            <View style={s.sliceTop}>
              <Ionicons name={methodIcon(x.key, methods)} size={20} color={color.accent} />
              <Text kind="strong" style={s.fill} numberOfLines={1}>{x.key}</Text>
              <Text kind="strong" tabular>{money(x.amount)}</Text>
            </View>
            <ShareLine share={x.amount / total} fill={color.violet} />
          </View>
        ))}
      </Card>
    </>
  );
}

// ----------------------------------------------------------- good to know --

function GoodToKnow({ entries, month }: { entries: Entry[]; month: string }) {
  const s = useStyles();
  const { money, today } = useLedger();
  const days = Number((month === monthOf(today) ? today : lastDay(month)).slice(8));
  const largest = entries.reduce((a, b) => (b.amount > a.amount ? b : a));
  const [often] = groupBy(entries, (e) => plainName(e.name)).sort((a, b) => b.entries.length - a.entries.length);

  const facts = [
    { label: 'Each day, on average', value: money(sum(entries) / days) },
    { label: 'Largest', value: `${largest.name}, ${money(largest.amount)}` },
    ...(often.entries.length > 1
      ? [{ label: 'Most often', value: `${often.entries[0].name}, ${often.entries.length} times` }]
      : []),
  ];

  return (
    <>
      <SectionTitle title="Good to know" />
      <Card style={s.facts}>
        {facts.map((f) => (
          <View key={f.label}>
            <Text kind="small" tone="muted">{f.label}</Text>
            <Text kind="strong">{f.value}</Text>
          </View>
        ))}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------- send --

function Send({ entries, month, versus, pdf: { make, busy, problem } }: {
  entries: Entry[];
  month: string;
  versus: string | null;
  pdf: ReturnType<typeof usePdf>;
}) {
  const s = useStyles();
  const { user } = useAuth();
  const { money, today } = useLedger();
  const work = entries.filter((e) => e.forWork);
  const period = monthName(month, '');
  const person = user?.name ?? '';

  if (entries.length === 0) return null;
  return (
    <>
      <SectionTitle title="Send it to someone" />
      {problem && <Notice text={problem} />}
      <Card style={s.list}>
        <PickRow
          icon="document-text-outline"
          label={`${monthName(month, today)} report`}
          value={busy ? 'Making it' : 'PDF'}
          onPress={() => void make('report', `Spending ${period}`, () => monthReportHtml({ entries, period, person, money, versus }))}
          testID="reports-pdf"
        />
        {work.length > 0 ? (
          <PickRow
            icon="briefcase-outline"
            label="Work claim"
            value={money(sum(work))}
            onPress={() => void make('claim', `Work claim ${period}`, () => workClaimHtml({ entries: work, period, person, money }))}
            last
            testID="reports-claim"
          />
        ) : (
          <View style={s.hint}>
            <Text kind="small" tone="muted">
              Paid for something at work? Turn on “For work” when you add it, and get a claim to send here.
            </Text>
          </View>
        )}
      </Card>
    </>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  page: { flex: 1, backgroundColor: t.color.page },
  scroll: { flexGrow: 1, backgroundColor: t.color.card },
  top: { paddingHorizontal: GUTTER, paddingBottom: 12 },
  bars: { marginTop: 22 },
  sheet: {
    flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: 18, backgroundColor: t.color.page,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
  },
  ring: { alignItems: 'center', marginVertical: 16 },
  slice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10 },
  line: { borderBottomWidth: 1, borderBottomColor: t.color.line },
  sliceTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  percent: { minWidth: 38, textAlign: 'right' },
  inside: { marginLeft: 8, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: t.color.line },
  more: { minHeight: 48, justifyContent: 'center' },
  versus: { alignItems: 'center', gap: 4, marginTop: 6 },
  versusLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  year: { flexDirection: 'row', gap: 8, minHeight: 48, marginTop: 6, alignItems: 'center', justifyContent: 'center' },
  paid: { gap: 18 },
  method: { gap: 10 },
  facts: { gap: 16 },
  list: { paddingVertical: 4 },
  hint: { paddingVertical: 14 },
}));
