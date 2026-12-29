/** Moves between months, as far back as this person can see. */

import React from 'react';
import { View } from 'react-native';
import { FREE_MONTHS, PRO_MONTHS } from './entitlements';
import { monthName } from './labels';
import { useLedger } from './ledger';
import { monthOf, shiftMonth } from './month';
import { usePurchases } from './purchases';
import { Text } from './text';
import { radius, themed } from './theme';
import { IconButton } from './ui';

/** The oldest month open to this person. */
export function useOldestMonth(): string {
  const { today } = useLedger();
  const { unlocked } = usePurchases();
  return shiftMonth(monthOf(today), 1 - (unlocked ? PRO_MONTHS : FREE_MONTHS));
}

export function MonthSwitch({ month, onChange, onLocked }: {
  month: string;
  onChange: (next: string) => void;
  /** Runs when someone without Pro goes past their last free month. */
  onLocked: () => void;
}) {
  const s = useStyles();
  const { today } = useLedger();
  const { unlocked } = usePurchases();
  const oldest = useOldestMonth();
  const atEnd = month >= monthOf(today);
  const atStart = month <= oldest;

  return (
    <View style={s.row}>
      <IconButton
        quick
        icon="chevron-back"
        label="Month before"
        disabled={atStart && unlocked}
        onPress={() => (atStart ? onLocked() : onChange(shiftMonth(month, -1)))}
        testID="month-back"
      />
      <Text kind="strong" center style={s.name} accessibilityLiveRegion="polite">{monthName(month, today)}</Text>
      <IconButton
        quick
        icon="chevron-forward"
        label="Month after"
        disabled={atEnd}
        onPress={() => onChange(shiftMonth(month, 1))}
        testID="month-next"
      />
    </View>
  );
}

const useStyles = themed((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, backgroundColor: t.color.sunken },
  name: { flex: 1 },
}));
