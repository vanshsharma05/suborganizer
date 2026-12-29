import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { nextMoves } from '@/src/cash-flow';
import { MonthBars } from '@/src/charts';
import { shiftISODate } from '@/src/dates';
import { arrivals } from '@/src/income';
import { Panel } from '@/src/glow';
import { dayLabel, monthName, shortMonth } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { firstDay, monthOf, monthsEnding, monthTotals, sum } from '@/src/month';
import { BigAmount } from '@/src/motion';
import { MoveRow } from '@/src/move-row';
import { Text } from '@/src/text';
import { GUTTER, themed } from '@/src/theme';
import { Avatar, Button, Card, Empty, Header, Row, Screen, SectionTitle } from '@/src/ui';

const MONTHS = 6;
const DAYS_AHEAD = 60;

/** What has come in, month by month, and what is on its way with its date. */
export default function MoneyIn() {
  const s = useStyles();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { incomes, earnings, loans, today, currency, money, convert, refresh } = useLedger();
  const [month, setMonth] = useState(() => monthOf(today));

  const came = useMemo(
    () => arrivals(incomes, firstDay(monthsEnding(monthOf(today), MONTHS)[0]), today, convert),
    [incomes, today, convert],
  );
  /** Everything is listed, but only their own money that surely came adds up. */
  const counted = useMemo(() => {
    const mine = new Set(earnings.map((i) => i.id));
    return came.filter((a) => mine.has(a.income.id));
  }, [came, earnings]);
  const coming = useMemo(
    () => nextMoves({ entries: [], subs: [], pockets: [], incomes, loans, today, until: shiftISODate(today, DAYS_AHEAD), convert })
      // What arrives today is already counted above.
      .filter((m) => m.amount > 0 && (m.kind === 'debt' || m.on > today)),
    [incomes, loans, today, convert],
  );
  const own = came.filter((a) => monthOf(a.on) === month).reverse();
  const add = () => router.push('/income');

  return (
    <Screen
      header={<Header title="Money coming in" />}
      footer={<Button label="I got money" icon="add" onPress={add} testID="money-add" />}
      onRefresh={refresh}
    >
      {incomes.length === 0 && coming.length === 0 ? (
        <Empty icon="arrow-down" title="Nothing coming in yet" body="Add your salary, pocket money or rent once. It repeats by itself, and Home shows what is left to spend." />
      ) : (
        <>
          <Panel>
            <Text kind="strong" tone="onPanel" center>Received in {monthName(month, today)}</Text>
            <BigAmount value={sum(counted.filter((a) => monthOf(a.on) === month))} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
            <View style={s.bars}>
              <MonthBars
                months={monthTotals(counted, monthsEnding(monthOf(today), MONTHS))}
                selected={month}
                onSelect={setMonth}
                money={money}
                label={shortMonth}
              />
            </View>
          </Panel>
          {coming.length > 0 && (
            <>
              <SectionTitle title="On its way" />
              <Card style={s.list}>
                {coming.map((m, i) => <MoveRow key={m.id} move={m} last={i === coming.length - 1} />)}
              </Card>
            </>
          )}
          {own.length > 0 && (
            <>
              <SectionTitle title={`Received in ${monthName(month, today)}`} />
              <Card style={s.list}>
                {own.map((a, i) => (
                  <Row
                    key={a.id}
                    lead={<Avatar name={a.income.name} />}
                    title={a.income.name}
                    detail={[dayLabel(a.on, today), a.income.payment_method, !a.income.sure ? 'not sure it came' : !counted.includes(a) && 'left out'].filter(Boolean).join(', ')}
                    right={<Text kind="strong" tone="good" tabular>+{money(a.amount)}</Text>}
                    onPress={() => router.push({ pathname: '/income', params: { id: a.income.id } })}
                    last={i === own.length - 1}
                  />
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const useStyles = themed(() => ({
  bars: { marginTop: 18 },
  list: { paddingVertical: 4 },
}));
