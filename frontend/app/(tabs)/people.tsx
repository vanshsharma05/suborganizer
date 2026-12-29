import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Panel } from '@/src/glow';
import { shortDay } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { openDebts, peopleIn, personKey, type Debt } from '@/src/loans';
import { BigAmount, fitAmount, Press, Skeleton } from '@/src/motion';
import { Text, type Tone } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { Avatar, Button, Card, Row, Screen, SectionTitle } from '@/src/ui';
import { whenLabel } from '@/src/upcoming';

const total = (debts: readonly Debt[]): number => debts.reduce((n, d) => n + d.amount, 0);

/** "By 29 Jan", "3 days late" or "No date set". */
function dueText(debt: Debt): string {
  if (debt.due === null || debt.days === null) return 'No date set';
  if (debt.days <= 1) return whenLabel(debt.days);
  return `By ${shortDay(debt.due)}`;
}

export default function People() {
  const s = useStyles();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { loans, ready, today, currency, money, convert, refresh } = useLedger();

  const { lent, borrowed, settled } = useMemo(() => {
    const owing = openDebts(loans, 'lent', today, convert);
    const owed = openDebts(loans, 'borrowed', today, convert);
    const open = new Set([...owing, ...owed].map((d) => d.key));
    const settled = [...peopleIn(loans)].filter(([key]) => !open.has(key)).map(([key, name]) => (
      { key, name, writtenOff: loans.some((l) => l.closed_on && personKey(l.person) === key) }
    ));
    return { lent: owing, borrowed: owed, settled };
  }, [loans, today, convert]);

  const late = lent.filter((d) => (d.days ?? 0) < 0).sort((a, b) => a.days! - b.days!);
  const give = () => router.push('/lend');
  const take = () => router.push({ pathname: '/lend', params: { direction: 'borrowed' } });

  if (ready && loans.length === 0) return <Nobody onGive={give} onTake={take} onRefresh={refresh} />;

  return (
    <Screen
      tab
      onRefresh={refresh}
      hero={
        <>
          <Text kind="strong" tone="onPanel" center accessibilityRole="header">{lent.length > 0 || !ready ? 'They owe you' : 'Nobody owes you'}</Text>
          <BigAmount value={total(lent)} currency={currency} width={width - GUTTER * 2} most={76} center />
        </>
      }
    >
      {!ready ? <Skeleton height={300} round={radius.lg} style={s.wall} /> : (
        <>
          {late.length > 0 && <Late debt={late[0]} />}
          {lent.length > 0 && <Wall debts={lent} />}
          {borrowed.length > 0 && (
            <>
              <View style={s.owe}>
                <Text kind="heading" style={s.fill} accessibilityRole="header">You owe</Text>
                <Text kind="title">{money(total(borrowed))}</Text>
              </View>
              <Wall debts={borrowed} />
            </>
          )}
          <View style={s.buttons}>
            <Button label="I lent" icon="arrow-up" style={s.fill} onPress={give} testID="people-lend" />
            <Button label="I borrowed" icon="arrow-down" look="soft" style={s.fill} onPress={take} testID="people-borrow" />
          </View>
          {settled.length > 0 && (
            <>
              <SectionTitle title="Settled" />
              <Card style={s.list}>
                {settled.map(({ key, name, writtenOff }, i) => (
                  <Row
                    key={key}
                    lead={<Avatar name={name} />}
                    title={name}
                    detail={writtenOff ? 'Nothing left to settle' : 'All paid back'}
                    detailTone={writtenOff ? 'muted' : 'good'}
                    onPress={() => router.push({ pathname: '/person/[name]', params: { name: key } })}
                    last={i === settled.length - 1}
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

/** The one thing on this page that needs doing today. */
function Late({ debt }: { debt: Debt }) {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  return (
    <Press
      onPress={() => router.push({ pathname: '/person/[name]', params: { name: debt.key } })}
      scale={0.98}
      style={s.late}
      testID="people-late"
    >
      <Ionicons name="alert-circle" size={24} color={color.bad} />
      <Text kind="label" tone="bad" style={s.fill}>{debt.name} is {whenLabel(debt.days!)}. Send a reminder?</Text>
      <Ionicons name="chevron-forward" size={18} color={color.bad} />
    </Press>
  );
}

// ------------------------------------------------------------------- wall --

/**
 * Friends as tiles, the one who owes most as the largest. Past the first three
 * they sit two to a row, so ten people are still easy to look through.
 */
function Wall({ debts }: { debts: readonly Debt[] }) {
  const s = useStyles();
  const [first, second, third, ...rest] = debts;
  const pairs = Array.from({ length: Math.ceil(rest.length / 2) }, (_, i) => rest.slice(i * 2, i * 2 + 2));
  return (
    <View style={s.wall}>
      <View style={[s.row, { height: third ? 304 : second ? 176 : 156 }]}>
        <Tile debt={first} order={0} large flex={second ? 1.4 : 1} />
        {second && (
          <View style={s.stack}>
            <Tile debt={second} order={1} flex={1} />
            {third && <Tile debt={third} order={2} flex={1} />}
          </View>
        )}
      </View>
      {pairs.map((pair, i) => (
        <View key={pair[0].key} style={[s.row, s.short]}>
          {pair.map((d, n) => <Tile key={d.key} debt={d} order={3 + i * 2 + n} flex={1} />)}
        </View>
      ))}
    </View>
  );
}

function Tile({ debt, order, flex, large = false }: { debt: Debt; order: number; flex: number; large?: boolean }) {
  const s = useStyles();
  const { color } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { money } = useLedger();
  const late = (debt.days ?? 0) < 0;

  const [fill, ink]: [string, Tone] =
    late ? [color.nightRaised, 'onNight']
    : large ? (debt.direction === 'lent' ? [color.panel, 'onPanel'] : [color.violet, 'onNight'])
    : [color.card, 'ink'];
  // On violet, white is too faint to read and near-black is not.
  const dark = !late && large && debt.direction === 'borrowed' ? s.onViolet : undefined;
  const amount = money(debt.amount);
  const size = fitAmount(amount, (width - GUTTER * 2 - 8) * (flex > 1 ? 0.58 : large ? 1 : 0.41) - 36, large ? 50 : 30);

  return (
    <Animated.View entering={FadeInDown.delay(order * 45).duration(280)} style={{ flex }}>
      <Press
        onPress={() => router.push({ pathname: '/person/[name]', params: { name: debt.key } })}
        label={`${debt.name}, ${amount}, ${dueText(debt)}`}
        style={[s.tile, { backgroundColor: fill }]}
        testID={`person-${debt.key}`}
      >
        <View>
          <Text kind="heading" tone={ink} style={dark} fit>{debt.name}</Text>
          <Text kind="label" tone={ink} style={[s.when, dark]} fit>{dueText(debt)}</Text>
        </View>
        <Text
          tone={ink}
          style={[s.amount, { fontSize: size, lineHeight: size * 1.15, letterSpacing: size * -0.055 }, dark]}
          numberOfLines={1}
          maxFontSizeMultiplier={1}
        >
          {amount}
        </Text>
      </Press>
    </Animated.View>
  );
}

// ---------------------------------------------------------------- nobody --

function Nobody({ onGive, onTake, onRefresh }: { onGive: () => void; onTake: () => void; onRefresh: () => Promise<void> }) {
  const s = useStyles();
  return (
    <Screen tab onRefresh={onRefresh}>
      <Panel style={s.nobody}>
        <Text kind="title" tone="onPanel" accessibilityRole="header">Never ask “did you pay me back?” again</Text>
        <Text tone="onPanel">
          Write down who took money and when they return it. We remind you two days before, and you can nudge them on WhatsApp in one tap.
        </Text>
        <Button label="I lent money" icon="arrow-up" onPress={onGive} testID="people-lend" />
        <Button label="I borrowed money" icon="arrow-down" look="plain" onPress={onTake} testID="people-borrow" />
      </Panel>
    </Screen>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  late: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, marginTop: 6,
    borderRadius: radius.md, backgroundColor: t.color.badTint,
  },
  wall: { gap: 8, marginTop: 14 },
  row: { flexDirection: 'row', gap: 8 },
  short: { height: 132 },
  stack: { flex: 1, gap: 8 },
  tile: { flex: 1, height: '100%', justifyContent: 'space-between', padding: 18, borderRadius: radius.lg },
  when: { fontWeight: '500', marginTop: 2 },
  onViolet: { color: '#0F0E14' },
  amount: { fontWeight: '800' },
  owe: { flexDirection: 'row', alignItems: 'baseline', marginTop: 28 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 20 },
  list: { paddingVertical: 4 },
  nobody: { gap: 16, padding: 24, marginTop: 14 },
}));
