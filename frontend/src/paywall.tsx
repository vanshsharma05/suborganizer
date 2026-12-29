/**
 * Where someone decides whether Pro is worth it.
 *
 * It opens on what they were reaching for and what that is worth to them. Every
 * price and trial comes from the store, the terms are stated before the button
 * rather than after, and closing it takes one tap.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { PLANS, type PlanId } from './entitlements';
import { Dawn } from './glow';
import { Press } from './motion';
import { usePopup } from './popup';
import { usePurchases } from './purchases';
import { Text } from './text';
import { radius, themed, useTheme } from './theme';
import { Button, Notice, Sheet } from './ui';

/** What the person tapped to get here. */
export type Want = 'tips' | 'history' | 'report' | 'claim' | 'statement' | 'pro';

const PITCH: Record<Want, { title: string; body: string }> = {
  tips: { title: 'Keep more of your money', body: 'See every way to save, and what to do about each one.' },
  history: { title: 'See your whole year', body: 'Compare 12 months and spot what keeps creeping up.' },
  report: { title: 'Reports you can send', body: 'Your first one was free. Pro makes as many as you like.' },
  claim: { title: 'Get your work money back', body: 'Turn work spending into a claim your office can pay.' },
  statement: { title: 'Settle it without an argument', body: 'Send friends a clear account of what was given and what came back.' },
  pro: { title: 'SubOrganizer Pro', body: 'For people who want their money to go further.' },
};

const INCLUDED = [
  'Every way to save, not only the first',
  'PDFs: monthly reports, work claims and accounts to send friends',
  'A full year of history',
] as const;

const PLAN_TEXT: Record<PlanId, { title: string; per: string }> = {
  yearly: { title: 'Yearly', per: 'a year' },
  monthly: { title: 'Monthly', per: 'a month' },
};

export function Paywall({ want, worth, onClose, onBought }: {
  /** Null keeps it closed. */
  want: Want | null;
  /** The yearly saving still hidden, already written as money. */
  worth?: string;
  onClose: () => void;
  onBought?: () => void;
}) {
  return (
    <Sheet open={want !== null} onClose={onClose}>
      {want && <Offer want={want} worth={worth} onClose={onClose} onBought={onBought} />}
    </Sheet>
  );
}

function Offer({ want, worth, onClose, onBought }: {
  want: Want;
  worth?: string;
  onClose: () => void;
  onBought?: () => void;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const { plans, buy, refresh } = usePurchases();
  const { done } = usePopup();
  const [chosen, setChosen] = useState<PlanId>('yearly');
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const offered = [...PLANS].reverse().filter((id) => plans[id]);
  // One plan can be switched off in the store, and it might be the chosen one.
  const plan = plans[chosen] ?? (offered[0] && plans[offered[0]]);
  const store = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

  const purchase = async (): Promise<void> => {
    if (!plan) return;
    setProblem(null);
    setBusy('buy');
    const result = await buy(plan.id);
    setBusy(null);
    if (result.status === 'purchased') {
      onClose();
      done('You have Pro', 'star');
      onBought?.();
    } else if (result.status !== 'cancelled') {
      setProblem(result.reason);
    }
  };

  const restore = async (): Promise<void> => {
    setProblem(null);
    setBusy('restore');
    const { asked, active } = await refresh();
    setBusy(null);
    if (active) return onClose();
    setProblem(asked
      ? `There is no Pro subscription on this ${store === 'Google Play' ? 'Google' : 'Apple'} account.`
      : `Could not reach ${store}. Check your connection and try again.`);
  };

  const { title, body } = PITCH[want];
  return (
    <>
      <View style={s.top}>
        <Dawn sparks={12} style={s.dawn} />
        {want === 'tips' && worth ? (
          <>
            <Text tone="onPanel" center>You could keep</Text>
            <Text kind="hero" tone="onPanel" center numberOfLines={1} adjustsFontSizeToFit>{worth}</Text>
            <Text tone="onPanel" center>a year with the tips you cannot see yet</Text>
          </>
        ) : (
          <>
            <Text kind="title" tone="onPanel" center accessibilityRole="header">{title}</Text>
            <Text tone="onPanel" center>{body}</Text>
          </>
        )}
      </View>

      <View style={s.list}>
        {INCLUDED.map((line) => (
          <View key={line} style={s.line}>
            <Ionicons name="checkmark-circle" size={24} color={color.good} />
            <Text style={s.fill}>{line}</Text>
          </View>
        ))}
      </View>

      <View style={s.plans} accessibilityRole="radiogroup">
        {offered.map((id) => {
          const on = id === plan?.id;
          const { price, trialDays } = plans[id]!;
          return (
            <Press
              key={id}
              onPress={() => setChosen(id)}
              haptic="select"
              role="radio"
              selected={on}
              label={`${PLAN_TEXT[id].title}, ${price} ${PLAN_TEXT[id].per}`}
              style={[s.plan, on && s.planOn]}
              testID={`plan-${id}`}
            >
              <Ionicons
                name={on ? 'radio-button-on' : 'radio-button-off'}
                size={24}
                color={on ? color.ember : color.faint}
              />
              <View style={s.fill}>
                <Text kind="strong">{PLAN_TEXT[id].title}</Text>
                {trialDays > 0 && <Text kind="small" tone="good">{trialDays} days free first</Text>}
              </View>
              <View style={s.price}>
                <Text kind="strong" tabular>{price}</Text>
                <Text kind="small" tone="muted">{PLAN_TEXT[id].per}</Text>
              </View>
            </Press>
          );
        })}
      </View>

      {problem && <Notice text={problem} />}

      {plan ? (
        <>
          <Button
            label={plan.trialDays > 0 ? `Try ${plan.trialDays} days free` : 'Get Pro'}
            onPress={() => void purchase()}
            busy={busy === 'buy'}
            disabled={busy !== null}
            testID="paywall-buy"
          />
          <Text kind="small" tone="muted" center>
            {plan.trialDays > 0
              ? `Free for ${plan.trialDays} days, then ${plan.price} ${PLAN_TEXT[plan.id].per} until you cancel. Cancel in ${store} before then and you pay nothing.`
              : `${plan.price} ${PLAN_TEXT[plan.id].per}, renewing until you cancel. Cancel any time in ${store}.`}
          </Text>
        </>
      ) : (
        <ActivityIndicator color={color.accent} />
      )}

      <View style={s.bottom}>
        <Button
          label="Restore"
          look="plain"
          onPress={() => void restore()}
          busy={busy === 'restore'}
          disabled={busy !== null}
          style={s.fill}
        />
        <Button label="Not now" look="plain" onPress={onClose} style={s.fill} testID="paywall-close" />
      </View>
    </>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  top: { gap: 4, paddingHorizontal: 20, paddingVertical: 28 },
  dawn: { borderRadius: radius.lg },
  list: { gap: 12, paddingVertical: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  plans: { gap: 10 },
  plan: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 16,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: t.color.line, backgroundColor: t.color.card,
  },
  planOn: { borderColor: t.color.orange, backgroundColor: t.color.emberTint },
  price: { alignItems: 'flex-end' },
  bottom: { flexDirection: 'row' },
}));
