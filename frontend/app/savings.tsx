import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import type { Subscription } from '@/src/api';
import { CancelSheet } from '@/src/cancel-sheet';
import { monthlyCostOf } from '@/src/cycles';
import { LOCKED_LABEL, type Reveal } from '@/src/entitlements';
import { Panel } from '@/src/glow';
import { useLedger } from '@/src/ledger';
import { BigAmount, Press } from '@/src/motion';
import { Paywall } from '@/src/paywall';
import { Text } from '@/src/text';
import { GUTTER, radius, themed, useTheme } from '@/src/theme';
import { BrandIcon, Button, Card, Empty, Header, Notice, Screen, SectionTitle } from '@/src/ui';
import { useSavings } from '@/src/use-savings';

export default function Savings() {
  const s = useStyles();
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const { currency, money, about, setSubStatus } = useLedger();
  const { total, tips, locked, kept, ask, answer, hide } = useSavings();
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState<Subscription | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <Screen header={<Header title="Save money" />}>
      {kept.count > 0 && (
        <View style={s.kept}>
          <Ionicons name="leaf" size={28} color={color.good} />
          <View style={s.fill}>
            <Text kind="heading" tone="good">You have kept {money(kept.amount)}</Text>
            <Text kind="small" tone="soft">
              Money that stayed with you after cancelling {kept.count} {kept.count === 1 ? 'thing' : 'things'}.
            </Text>
          </View>
        </View>
      )}

      {problem && <Notice text={problem} />}

      {tips.length > 0 && (
        <>
          <Panel style={s.total}>
            <Text kind="strong" tone="onPanel" center>You could save</Text>
            <BigAmount value={total} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
            <Text tone="onPanel" center>a year</Text>
          </Panel>
          {tips.map((tip) => (
            <Animated.View key={tip.saving.id} layout={LinearTransition.duration(220)} exiting={FadeOut.duration(160)}>
              {tip.locked
                ? <Locked tip={tip} onPress={() => setPaying(true)} />
                : <Tip tip={tip} onCancel={setCancelling} onHide={() => hide(tip.saving.id)} />}
            </Animated.View>
          ))}
          {locked > 0 && (
            <Button label={`See how to save ${about(locked)}`} icon="lock-open" onPress={() => setPaying(true)} testID="savings-unlock" />
          )}
        </>
      )}

      {ask.length > 0 && <StillUsing key={ask[0].id} sub={ask[0]} left={ask.length} onAnswer={answer} />}

      {tips.length === 0 && ask.length === 0 && (
        <Empty
          icon="checkmark-circle"
          title="Nothing to cut right now"
          body="We watch for price rises, trials about to charge and things you stopped using, and tell you here."
        />
      )}

      <Paywall want={paying ? 'tips' : null} worth={about(locked)} onClose={() => setPaying(false)} />
      <CancelSheet
        sub={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={(sub) => {
          setCancelling(null);
          setSubStatus(sub.id, 'cancelled').catch((e: unknown) =>
            setProblem(e instanceof Error ? e.message : 'Could not save that.'));
        }}
      />
    </Screen>
  );
}

function Tip({ tip: { saving }, onCancel, onHide }: {
  tip: Reveal;
  onCancel: (sub: Subscription) => void;
  onHide: () => void;
}) {
  const s = useStyles();
  const router = useRouter();
  const { sub } = saving;
  return (
    <Card style={s.tip}>
      <View style={s.head}>
        <BrandIcon name={sub.name} domain={sub.domain} category={sub.category} />
        <Text kind="strong" style={s.fill}>{saving.title}</Text>
      </View>
      <Text tone="soft">{saving.detail}</Text>
      <View style={s.actions}>
        {saving.kind === 'price-rise' ? (
          <Button label="Look at it" look="soft" style={s.fill} onPress={() => router.push({ pathname: '/subscription/[id]', params: { id: sub.id } })} />
        ) : (
          <Button label="Cancel it" look="soft" style={s.fill} onPress={() => onCancel(sub)} />
        )}
        <Button label="Not for me" look="plain" style={s.fill} onPress={onHide} />
      </View>
    </Card>
  );
}

/** Says what was found and what it is worth, but not which one. */
function Locked({ tip: { saving }, onPress }: { tip: Reveal; onPress: () => void }) {
  const s = useStyles();
  const { color } = useTheme();
  const { about } = useLedger();
  return (
    <Press onPress={onPress} scale={0.98} style={s.locked} testID="savings-locked">
      <View style={s.lock}><Ionicons name="lock-closed" size={20} color={color.accent} /></View>
      <View style={s.fill}>
        <Text kind="strong">{LOCKED_LABEL[saving.kind]}</Text>
        <Text kind="small" tone="good">{about(saving.annual)} a year</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={color.faint} />
    </Press>
  );
}

/** One at a time. A list of ten questions is a form; one is a tap. */
function StillUsing({ sub, left, onAnswer }: {
  sub: Subscription;
  left: number;
  onAnswer: (id: string, used: boolean) => void;
}) {
  const s = useStyles();
  const { about, convert } = useLedger();
  return (
    <>
      <SectionTitle title="Do you still use it?" />
      <Animated.View entering={FadeIn.duration(260)}>
        <Card style={s.tip}>
          <View style={s.head}>
            <BrandIcon name={sub.name} domain={sub.domain} category={sub.category} size={52} />
            <View style={s.fill}>
              <Text kind="strong">{sub.name}</Text>
              <Text kind="small" tone="muted">{about(convert(monthlyCostOf(sub), sub.currency) * 12)} a year</Text>
            </View>
            {left > 1 && <Text kind="small" tone="muted">{left} to go</Text>}
          </View>
          <View style={s.actions}>
            <Button label="Yes, I use it" look="soft" style={s.fill} onPress={() => onAnswer(sub.id, true)} testID="use-yes" />
            <Button label="Not lately" look="plain" style={s.fill} onPress={() => onAnswer(sub.id, false)} testID="use-no" />
          </View>
        </Card>
      </Animated.View>
    </>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  kept: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, marginBottom: 16,
    borderRadius: radius.lg, backgroundColor: t.color.goodTint,
  },
  total: { marginBottom: 14 },
  tip: { gap: 14, marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  actions: { flexDirection: 'row', gap: 8 },
  locked: {
    backgroundColor: t.color.card, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, marginBottom: 14,
  },
  lock: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
}));
