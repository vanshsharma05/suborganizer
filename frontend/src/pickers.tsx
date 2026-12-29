/** The questions every payment is asked, with the same controls everywhere. */

import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { CATEGORIES, type CategoryId } from './categories';
import { DateSheet } from './date-sheet';
import { shiftISODate } from './dates';
import { dayLabel } from './labels';
import { useLedger } from './ledger';
import { Press } from './motion';
import { methodIcon, type PaymentMethod } from './payment-methods';
import { Text } from './text';
import { radius, themed, useTheme } from './theme';
import { CategoryIcon, Chip, type Icon } from './ui';

/** All ten at once. A list that scrolls sideways hides half the answers. */
export function CategoryPicker({ value, onChange }: {
  value: CategoryId;
  onChange: (next: CategoryId) => void;
}) {
  const s = useStyles();
  return (
    <View style={s.grid} accessibilityRole="radiogroup">
      {CATEGORIES.map((c) => (
        <Press
          key={c.id}
          onPress={() => onChange(c.id)}
          scale={0.93}
          role="radio"
          selected={c.id === value}
          label={c.label}
          style={[s.cell, c.id === value && s.cellOn]}
          testID={`category-${c.id}`}
        >
          <CategoryIcon category={c.id} size={42} />
          <Text kind="small" tone={c.id === value ? 'onPanel' : 'soft'} center fit maxFontSizeMultiplier={1.1}>
            {c.label}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** Money put away is moved out first, never spent straight from there. */
const canPay = ({ kind }: PaymentMethod): boolean => kind !== 'savings' && kind !== 'invested';

/** The person's own ways of paying, and a way to add another. */
export function MethodPicker({ value, onChange, onLeave, any = false }: {
  value: string | null;
  onChange: (next: string) => void;
  /** Closes the panel it is on, before the wallet opens to add another. */
  onLeave?: () => void;
  /** Offers savings and investments too, for money coming in. */
  any?: boolean;
}) {
  const s = useStyles();
  const router = useRouter();
  const { methods } = useLedger();
  // A payment made with a method that was later removed still shows it.
  const gone = value !== null && !methods.some((m) => m.label === value);

  return (
    <View style={s.chips}>
      {gone && <Chip label={value} icon={methodIcon(value, methods)} selected onPress={() => {}} />}
      {methods.filter((m) => any || canPay(m) || m.label === value).map((m) => (
        <Chip
          key={m.id}
          label={m.label}
          icon={methodIcon(m.label, methods)}
          selected={m.label === value}
          onPress={() => onChange(m.label)}
          testID={`method-${m.label}`}
        />
      ))}
      <Chip
        label="Add"
        icon="add"
        role="button"
        onPress={() => {
          onLeave?.();
          router.push('/wallet');
        }}
        testID="method-add"
      />
    </View>
  );
}

/** Today, yesterday, or any other day. */
export function DayPicker({ value, onChange, title, latest, testID }: {
  value: string;
  onChange: (day: string) => void;
  /** Over the calendar. */
  title: string;
  latest?: string;
  testID?: string;
}) {
  const s = useStyles();
  const { today } = useLedger();
  const [choosing, setChoosing] = useState(false);
  const yesterday = shiftISODate(today, -1);
  const other = value !== today && value !== yesterday;
  return (
    <>
      <View style={s.chips}>
        <Chip label="Today" selected={value === today} onPress={() => onChange(today)} />
        <Chip label="Yesterday" selected={value === yesterday} onPress={() => onChange(yesterday)} />
        <Chip label={other ? dayLabel(value, today) : 'Another day'} icon="calendar-outline" selected={other} onPress={() => setChoosing(true)} testID={testID} />
      </View>
      <DateSheet open={choosing} value={value} latest={latest} title={title} onClose={() => setChoosing(false)} onPick={onChange} />
    </>
  );
}

/** A question whose answer opens something. */
export function PickRow({ icon, label, value, onPress, right, last, testID }: {
  icon: Icon;
  label: string;
  value?: string;
  onPress?: () => void;
  /** Replaces the chevron, for a row that holds a switch. */
  right?: React.ReactNode;
  last?: boolean;
  testID?: string;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const body = (
    <View style={[s.pick, !last && s.pickLine]}>
      <Ionicons name={icon} size={22} color={color.soft} />
      <Text kind="strong" style={s.fill} numberOfLines={2}>{label}</Text>
      {value !== undefined && <Text kind="label" tone="soft" numberOfLines={2} style={s.value}>{value}</Text>}
      {right ?? <Ionicons name="chevron-forward" size={18} color={color.faint} />}
    </View>
  );
  if (!onPress) return body;
  return (
    <Press onPress={onPress} scale={0.985} label={value ? `${label}, ${value}` : label} testID={testID}>
      {body}
    </Press>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  cell: {
    width: '20%', alignItems: 'center', gap: 6, paddingVertical: 9, borderRadius: radius.md,
  },
  cellOn: { backgroundColor: t.color.panel },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 10 },
  pickLine: { borderBottomWidth: 1, borderBottomColor: t.color.line },
  value: { maxWidth: '52%', textAlign: 'right' },
}));
