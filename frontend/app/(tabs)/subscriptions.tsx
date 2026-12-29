import { addMonths, format, isSameMonth, startOfMonth } from 'date-fns';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type { Subscription } from '@/src/api';
import { monthlyCostOf } from '@/src/cycles';
import { WEEKDAYS, weeksAround } from '@/src/date-sheet';
import { parseISODate, toISODate } from '@/src/dates';
import { isPaidOff, isRunning, paymentsLeft } from '@/src/instalments';
import { dayLabel, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { lastDay, monthOf } from '@/src/month';
import { BigAmount, Press, Skeleton } from '@/src/motion';
import { Text } from '@/src/text';
import { GUTTER, themed } from '@/src/theme';
import { isInTrial, trialDaysLeft } from '@/src/trials';
import { upcomingCharges, whenLabel, type Charge } from '@/src/upcoming';
import { BrandIcon, Card, Empty, IconButton, Row, Screen, SectionTitle, Segmented, TabTitle } from '@/src/ui';

const PER = { weekly: 'a week', monthly: 'a month', yearly: 'a year' } as const;

type Look = 'list' | 'calendar';

export default function Subscriptions() {
  const s = useStyles();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { subs, ready, currency, about, convert, today, refresh } = useLedger();
  const [look, setLook] = useState<Look>('list');

  const now = parseISODate(today) ?? new Date();
  const active = subs.filter((x) => isRunning(x, today));
  const paying = active.filter((x) => !isInTrial(x, now));
  const monthly = paying.reduce((n, x) => n + convert(monthlyCostOf(x), x.currency), 0);
  const add = () => router.push({ pathname: '/subscription/[id]', params: { id: 'new' } });

  return (
    <Screen
      tab
      onRefresh={refresh}
      hero={
        <>
          <TabTitle title="Subscriptions" right={<IconButton icon="add" label="Add a subscription" onPress={add} testID="subs-add" />} />
          {subs.length > 0 && (
            <>
              <BigAmount value={Math.round(monthly)} currency={currency} width={width - GUTTER * 2} most={76} />
              <Text tone="onPanel">a month, which is {about(monthly * 12)} a year</Text>
            </>
          )}
        </>
      }
    >
      {!ready ? (
        <View style={s.loading}>
          <Skeleton height={110} />
          <Skeleton height={280} />
        </View>
      ) : subs.length === 0 ? (
        <Empty
          icon="repeat"
          title="Nothing repeating yet"
          body="Add anything you pay for again and again: Netflix, rent, your phone plan, the gym."
          action="Add a subscription"
          onAction={add}
        />
      ) : (
        <>
          <Segmented<Look>
            options={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]}
            value={look}
            onChange={setLook}
          />
          {look === 'list' ? <List subs={subs} /> : <Calendar active={active} />}
        </>
      )}
    </Screen>
  );
}

function SubRow({ sub, detail, tone, last }: {
  sub: Subscription;
  detail: string;
  tone?: 'muted' | 'accent';
  last: boolean;
}) {
  const s = useStyles();
  const router = useRouter();
  const { money, convert } = useLedger();
  return (
    <Row
      lead={<BrandIcon name={sub.name} domain={sub.domain} category={sub.category} />}
      title={sub.name}
      detail={detail}
      detailTone={tone}
      right={
        <View style={s.right}>
          <Text kind="strong" tabular>{money(convert(sub.amount, sub.currency))}</Text>
          <Text kind="small" tone="muted">{PER[sub.billing_cycle]}</Text>
        </View>
      }
      onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: sub.id } })}
      last={last}
      testID={`sub-${sub.name}`}
    />
  );
}

function List({ subs }: { subs: readonly Subscription[] }) {
  const s = useStyles();
  const { today } = useLedger();
  const now = parseISODate(today) ?? new Date();

  // Each one's next payment, soonest first. A yearly one just paid, or a long trial, can be over a year off.
  const next = new Map<string, Charge>();
  for (const c of upcomingCharges(subs, today, `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`)) {
    if (!next.has(c.sub.id)) next.set(c.sub.id, c);
  }
  const active = [...next.values()];
  const trials = active.filter((c) => isInTrial(c.sub, now));
  const rest = active.filter((c) => !isInTrial(c.sub, now));
  const stopped = subs.filter((x) => !isRunning(x, today));
  const whenText = ({ sub, days, on }: Charge): string => {
    const left = paymentsLeft(sub, today);
    return `${days < 7 ? whenLabel(days) : dayLabel(on, today)}${left === null ? '' : `, ${left} left`}`;
  };

  return (
    <>
      {trials.length > 0 && (
        <>
          <SectionTitle title="Free trials" />
          <Card style={s.list}>
            {trials.map(({ sub }, i) => (
              <SubRow
                key={sub.id}
                sub={sub}
                detail={`Starts charging ${whenLabel(trialDaysLeft(sub, now) ?? 0).toLowerCase()}`}
                tone="accent"
                last={i === trials.length - 1}
              />
            ))}
          </Card>
        </>
      )}
      {rest.length > 0 && (
        <>
          <SectionTitle title={`Paying for ${rest.length}`} />
          <Card style={s.list}>
            {rest.map((c, i) => (
              <SubRow
                key={c.sub.id}
                sub={c.sub}
                detail={whenText(c)}
                tone={c.days <= 1 ? 'accent' : 'muted'}
                last={i === rest.length - 1}
              />
            ))}
          </Card>
        </>
      )}
      {stopped.length > 0 && (
        <>
          <SectionTitle title="Stopped" />
          <Card style={s.list}>
            {stopped.map((sub, i) => (
              <SubRow
                key={sub.id}
                sub={sub}
                detail={isPaidOff(sub, today) ? 'All paid' : `${sub.status === 'paused' ? 'Paused' : 'Cancelled'}${sub.ended_on ? ` on ${shortDay(sub.ended_on)}` : ''}`}
                last={i === stopped.length - 1}
              />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

// --------------------------------------------------------------- calendar --

const MONTHS_AHEAD = 12;

function Calendar({ active }: { active: readonly Subscription[] }) {
  const s = useStyles();
  const { today, money, convert } = useLedger();
  const thisMonth = useMemo(() => startOfMonth(parseISODate(today) ?? new Date()), [today]);
  const [ahead, setAhead] = useState(0);
  const [day, setDay] = useState<string | null>(null);

  const shown = addMonths(thisMonth, ahead);
  const month = monthOf(toISODate(shown));
  const byDay = useMemo(() => {
    const map = new Map<string, Charge[]>();
    for (const c of upcomingCharges(active, today, lastDay(month))) {
      if (monthOf(c.on) === month) map.set(c.on, [...(map.get(c.on) ?? []), c]);
    }
    return map;
  }, [active, today, month]);

  const go = (by: number): void => {
    setAhead(ahead + by);
    setDay(null);
  };

  // The one picked may have been cancelled or moved since.
  const picked = day !== null && byDay.has(day) ? day : null;
  const listed = picked ? byDay.get(picked)! : [...byDay.values()].flat();
  const total = listed.reduce((n, c) => n + convert(c.sub.amount, c.sub.currency), 0);

  return (
    <>
      <Card style={s.calendar}>
        <View style={s.months}>
          <IconButton quick icon="chevron-back" label="Month before" disabled={ahead === 0} onPress={() => go(-1)} />
          <Text kind="strong" center style={s.fill}>{format(shown, 'MMMM yyyy')}</Text>
          <IconButton quick icon="chevron-forward" label="Month after" disabled={ahead === MONTHS_AHEAD - 1} onPress={() => go(1)} />
        </View>
        <View style={s.grid}>
          {WEEKDAYS.map((d) => (
            <Text key={d} kind="small" tone="muted" center style={s.weekday} maxFontSizeMultiplier={1.1}>{d}</Text>
          ))}
          {weeksAround(shown).map((date) => {
            const iso = toISODate(date);
            if (!isSameMonth(date, shown)) return <View key={iso} style={s.cell} />;
            const charges = byDay.get(iso) ?? [];
            const on = iso === picked;
            const number = (
              <Text
                kind="small"
                tone={on || iso === today ? 'accent' : charges.length > 0 ? 'ink' : 'muted'}
                maxFontSizeMultiplier={1.1}
              >
                {date.getDate()}
              </Text>
            );
            if (charges.length === 0) {
              return (
                <View key={iso} style={s.cell}>
                  <View style={[s.day, iso === today && s.today]}>{number}<View style={s.noIcon} /></View>
                </View>
              );
            }
            return (
              <Press
                key={iso}
                onPress={() => setDay(on ? null : iso)}
                scale={0.9}
                selected={on}
                label={`${format(date, 'EEEE d MMMM')}, ${charges.map((c) => c.sub.name).join(', ')}`}
                style={s.cell}
              >
                <View style={[s.day, iso === today && s.today, on && s.dayOn]}>
                  {number}
                  {charges.length > 1 ? (
                    <View style={s.count}><Text kind="small" tone="onFill" style={s.countText} maxFontSizeMultiplier={1}>{charges.length}</Text></View>
                  ) : (
                    <BrandIcon name={charges[0].sub.name} domain={charges[0].sub.domain} category={charges[0].sub.category} size={24} />
                  )}
                </View>
              </Press>
            );
          })}
        </View>
      </Card>

      {listed.length === 0 ? (
        <Text tone="soft" center style={s.none}>{ahead === 0 ? 'No payments left in' : 'No payments in'} {format(shown, 'MMMM')}.</Text>
      ) : (
        <>
          <SectionTitle title={picked ? dayLabel(picked, today) : `${money(total)} ${ahead === 0 ? 'still to go' : 'going out'}`} />
          <Card style={s.list}>
            {listed.map((c, i) => (
              <SubRow key={`${c.sub.id}${c.on}`} sub={c.sub} detail={dayLabel(c.on, today)} last={i === listed.length - 1} />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  loading: { gap: 16, marginTop: 16 },
  right: { alignItems: 'flex-end' },
  list: { paddingVertical: 4 },
  calendar: { marginTop: 16, paddingHorizontal: 10, paddingVertical: 8 },
  months: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.2857%', paddingBottom: 4 },
  cell: { width: '14.2857%', height: 60, alignItems: 'center', justifyContent: 'center' },
  day: {
    width: 44, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2,
    borderWidth: 1.5, borderColor: 'transparent',
  },
  today: { backgroundColor: t.color.tint },
  dayOn: { borderColor: t.color.accent },
  noIcon: { height: 24 },
  count: {
    width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.fill,
  },
  countText: { fontWeight: '700' },
  none: { marginTop: 24 },
}));
