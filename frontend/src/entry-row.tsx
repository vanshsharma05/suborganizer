/** One payment in a list, the same wherever payments are listed. */

import { useRouter } from 'expo-router';
import React from 'react';
import { categoryOf } from './categories';
import { dayLabel } from './labels';
import { useLedger } from './ledger';
import type { Entry } from './month';
import { NO_METHOD } from './payment-methods';
import { Text } from './text';
import { BrandIcon, CategoryIcon, Row } from './ui';

export function EntryRow({ entry, dated = false, last }: {
  entry: Entry;
  /** Shows the day, for a list that is not already grouped by day. */
  dated?: boolean;
  last?: boolean;
}) {
  const router = useRouter();
  const { money, today } = useLedger();
  const detail = [
    dated ? dayLabel(entry.on, today) : categoryOf(entry.category).label,
    entry.method === NO_METHOD ? null : entry.method,
    entry.forWork ? 'Work' : null,
  ].filter(Boolean).join(', ');

  return (
    <Row
      lead={entry.kind === 'subscription'
        ? <BrandIcon name={entry.name} domain={entry.domain} category={entry.category} />
        : <CategoryIcon category={entry.category} />}
      title={entry.name}
      detail={detail}
      right={<Text kind="strong" tabular>{money(entry.amount)}</Text>}
      onPress={() =>
        router.push(entry.kind === 'expense'
          ? { pathname: '/add', params: { id: entry.sourceId } }
          : { pathname: '/subscription/[id]', params: { id: entry.sourceId } })}
      last={last}
      testID={`entry-${entry.id}`}
    />
  );
}
