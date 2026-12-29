import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { isClose, isSure, type AheadDay } from '@/src/ahead';
import { AheadChart } from '@/src/ahead-chart';
import { Panel } from '@/src/glow';
import { dayLabel, onDay, shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { BigAmount } from '@/src/motion';
import { MoveRow } from '@/src/move-row';
import { Text } from '@/src/text';
import { GUTTER, themed, useTheme } from '@/src/theme';
import { Button, Card, Empty, Header, Notice, Screen, SectionTitle, Segmented } from '@/src/ui';
import { useAhead } from '@/src/use-ahead';

type Hope = 'sure' | 'hoped';

/** The next month, day by day: what goes, what comes, and what is left. */
export default function AheadScreen() {
  const s = useStyles();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { currency, money, about, today, refresh } = useLedger();
  const { moves, ahead, known } = useAhead();
  const [hope, setHope] = useState<Hope>('sure');

  const points = useMemo(() => ahead.line.map((d) => ({ on: d.on, left: d[hope] })), [ahead.line, hope]);
  /** Someone owes money, or some income is only a maybe. */
  const maybe = ahead.line.some((d) => d.hoped !== d.sure);
  const short = ahead.days.find((d) => d[hope] < 0);
  const lowest = points.reduce((low, p) => (p.left < low.left ? p : low), points[0]);

  if (!known) {
    return (
      <Screen header={<Header title="Days ahead" />}>
        <Empty
          icon="wallet"
          title="How much do you have today?"
          body="Type what is in your bank and pocket once. Then you see what is left after every bill, day by day."
          action="Fill my wallet"
          onAction={() => router.push('/wallet')}
        />
      </Screen>
    );
  }

  return (
    <Screen header={<Header title="Days ahead" />} onRefresh={refresh}>
      <Panel>
        <Text kind="strong" tone="onPanel" center>{ahead.free < 0 ? 'You will be short by' : 'Free to spend today'}</Text>
        <BigAmount value={ahead.free < 0 ? Math.ceil(-ahead.free) : Math.floor(ahead.free)} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
        <Text kind="small" tone="onPanel" center>
          {ahead.free < 0
            ? `By ${shortDay(ahead.tightest.on)}. Move some money in, or pay something later.`
            : 'Spend all of it and every bill in the next month still gets paid.'}
          {ahead.tightest.food > 0 ? ` ${about(ahead.tightest.food)} is kept for food.` : ''}
        </Text>
      </Panel>

      <Card style={s.chart}>
        <AheadChart
          points={points}
          summary={`${money(Math.floor(points[0].left))} left today, lowest ${onDay(lowest.on, today)} with ${money(Math.floor(lowest.left))}`}
        />
        {maybe && (
          <Segmented<Hope>
            options={[{ value: 'sure', label: 'What is sure' }, { value: 'hoped', label: 'If everyone pays' }]}
            value={hope}
            onChange={setHope}
          />
        )}
      </Card>

      {short && (
        <View style={s.gap}>
          <Notice tone="warn" text={`You are ${money(Math.ceil(-short[hope]))} short ${onDay(short.on, today)}${hope === 'sure' && short.hoped >= 0 ? ', unless everyone who owes you pays by then' : ''}.`} />
        </View>
      )}

      {ahead.days.length === 0 ? (
        <Text tone="soft" center style={s.none}>Nothing is due in the next month. Add your bills and salary to see them here.</Text>
      ) : ahead.days.map((day, i) => <Day key={day.on} day={day} left={day[hope]} hope={hope} order={i} />)}

      {moves.some((m) => m.kind === 'charge' && m.card) && (
        <Text kind="small" tone="muted" center style={s.none}>What goes on a credit card is counted on the day its bill is due.</Text>
      )}
      <Button label="Set a food budget" look="plain" onPress={() => router.push('/budgets')} testID="ahead-food" />
    </Screen>
  );
}

function Day({ day, left, hope, order }: { day: AheadDay; left: number; hope: Hope; order: number }) {
  const s = useStyles();
  const { color } = useTheme();
  const { money, today } = useLedger();
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(order, 6) * 40).duration(260)}>
      <SectionTitle title={dayLabel(day.on, today)} />
      <Card style={s.list}>
        {day.moves.map((m, i) => <MoveRow key={m.id} move={m} dated={false} counted={hope === 'hoped' || isSure(m)} last={i === day.moves.length - 1} />)}
        <View style={s.after}>
          <Ionicons name={left < 0 ? 'alert-circle' : 'wallet-outline'} size={18} color={left < 0 ? color.bad : color.muted} />
          <Text kind="label" tone={left < 0 ? 'bad' : 'soft'} style={s.fill}>{left < 0 ? 'Short by' : 'Left after this'}</Text>
          <Text kind="label" tone={left < 0 ? 'bad' : 'soft'} tabular>{money(left < 0 ? Math.ceil(-left) : Math.floor(left))}</Text>
        </View>
      </Card>
      {isClose(day) && <Text kind="small" tone="warn" style={s.close}>Enough only if the money comes in before the bill goes out.</Text>}
    </Animated.View>
  );
}

const useStyles = themed(() => ({
  fill: { flex: 1 },
  chart: { gap: 14, marginTop: 10 },
  gap: { marginTop: 10 },
  none: { marginVertical: 20 },
  list: { paddingVertical: 4 },
  after: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46 },
  close: { marginTop: 8, marginHorizontal: 4 },
}));
