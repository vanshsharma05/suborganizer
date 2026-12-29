/** One thing about to go out or come in, the same wherever they are listed. */

import { useRouter } from 'expo-router';
import React from 'react';
import type { Move } from './cash-flow';
import { dayLabel } from './labels';
import { useLedger } from './ledger';
import { Text } from './text';
import { Avatar, BrandIcon, CategoryIcon, Row } from './ui';
import { whenLabel } from './upcoming';

/** "−₹649" or "+₹62,000". */
export const signed = (amount: number, money: (n: number) => string): string =>
  `${amount < 0 ? '−' : '+'}${money(Math.abs(amount))}`;

export function MoveRow({ move, last }: { move: Move; last?: boolean }) {
  const router = useRouter();
  const { money, today } = useLedger();
  const day = dayLabel(move.on, today);

  const { lead, title, detail, open } = (() => {
    switch (move.kind) {
      case 'charge': {
        const { sub } = move.charge;
        return {
          lead: <BrandIcon name={sub.name} domain={sub.domain} category={sub.category} />,
          title: sub.name, detail: day,
          open: () => router.push({ pathname: '/subscription/[id]', params: { id: sub.id } }),
        };
      }
      case 'income': {
        const { income } = move.arrival;
        return {
          lead: <Avatar name={income.name} />,
          title: income.name, detail: day,
          open: () => router.push({ pathname: '/income', params: { id: income.id } }),
        };
      }
      case 'debt': {
        const { debt } = move;
        const late = (debt.days ?? 0) < 0;
        return {
          lead: <Avatar name={debt.name} />,
          title: debt.direction === 'lent' ? `${debt.name} gives back` : `Pay ${debt.name} back`,
          detail: late ? whenLabel(debt.days!) : day,
          open: () => router.push({ pathname: '/person/[name]', params: { name: debt.key } }),
        };
      }
      case 'bill':
        return {
          lead: <CategoryIcon category="Bills" icon="card" />,
          title: `${move.card} bill`, detail: day,
          open: () => router.push({ pathname: '/move', params: { to: move.card } }),
        };
    }
  })();

  const late = move.kind === 'debt' && (move.debt.days ?? 0) < 0;
  return (
    <Row
      lead={lead}
      title={title}
      detail={detail}
      detailTone={late ? 'bad' : 'muted'}
      right={<Text kind="strong" tone={move.amount > 0 ? 'good' : 'ink'} tabular>{signed(move.amount, money)}</Text>}
      onPress={open}
      last={last}
      testID={`move-${move.id}`}
    />
  );
}
