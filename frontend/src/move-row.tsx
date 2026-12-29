/** One thing about to go out or come in, the same wherever they are listed. */

import { useRouter } from 'expo-router';
import React from 'react';
import type { Move } from './cash-flow';
import { paymentsLeft } from './instalments';
import { dayLabel, shortDay } from './labels';
import { useLedger } from './ledger';
import { Text } from './text';
import { Avatar, BrandIcon, CategoryIcon, Row } from './ui';
import { whenLabel } from './upcoming';

/** "−₹649" or "+₹62,000". */
export const signed = (amount: number, money: (n: number) => string): string =>
  `${amount < 0 ? '−' : '+'}${money(Math.abs(amount))}`;

export function MoveRow({ move, dated = true, counted = true, last }: {
  move: Move;
  /** Shows the day, for a list that is not already grouped by day. */
  dated?: boolean;
  /** Off for money that may not come, where the balance beside it leaves it out. */
  counted?: boolean;
  last?: boolean;
}) {
  const router = useRouter();
  const { money, today } = useLedger();
  const day = dated ? dayLabel(move.on, today) : undefined;
  const waiting = !counted && 'not counted until it comes';
  const words = (...parts: (string | false | null | undefined)[]): string | undefined => parts.filter(Boolean).join(', ') || undefined;

  const { lead, title, detail, open } = (() => {
    switch (move.kind) {
      case 'charge': {
        const { sub } = move.charge;
        const left = paymentsLeft(sub, move.on);
        return {
          lead: <BrandIcon name={sub.name} domain={sub.domain} category={sub.category} />,
          title: sub.name, detail: words(day, move.card && `goes on ${move.card}`, left !== null && `${left} left to pay`),
          open: () => router.push({ pathname: '/subscription/[id]', params: { id: sub.id } }),
        };
      }
      case 'income': {
        const { income } = move.arrival;
        return {
          lead: <Avatar name={income.name} />,
          title: income.name, detail: words(day, waiting || (!income.sure && 'not sure yet')),
          open: () => router.push({ pathname: '/income', params: { id: income.id } }),
        };
      }
      case 'debt': {
        const { debt } = move;
        const late = (debt.days ?? 0) < 0;
        return {
          lead: <Avatar name={debt.name} />,
          title: debt.direction === 'lent' ? `${debt.name} gives back` : `Pay ${debt.name} back`,
          detail: words(late ? whenLabel(debt.days!) : day, waiting),
          open: () => router.push({ pathname: '/person/[name]', params: { name: debt.key } }),
        };
      }
      case 'bill':
        return {
          lead: <CategoryIcon category="Bills" icon="card" />,
          title: `${move.card} bill`,
          detail: move.bill.status === 'overdue' ? `Was due ${shortDay(move.bill.due!)}` : words(day, move.bill.status === 'part' && 'part paid'),
          open: () => router.push({ pathname: '/card/[id]', params: { id: move.cardId } }),
        };
    }
  })();

  const late = (move.kind === 'debt' && (move.debt.days ?? 0) < 0) || (move.kind === 'bill' && move.bill.status === 'overdue');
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
