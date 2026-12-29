/** A month to tap a day in. */

import {
  addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek,
} from 'date-fns';
import React, { useState } from 'react';
import { View } from 'react-native';
import { parseISODate, toISODate, todayISO } from './dates';
import { Press } from './motion';
import { Text } from './text';
import { themed } from './theme';
import { IconButton, Sheet } from './ui';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONDAY = { weekStartsOn: 1 } as const;

/** Whole weeks covering a month, so every column sits under its weekday. */
export function weeksAround(day: Date): Date[] {
  return eachDayOfInterval({
    start: startOfWeek(startOfMonth(day), MONDAY),
    end: endOfWeek(endOfMonth(day), MONDAY),
  });
}

export function DateSheet({ open, value, onClose, onPick, title, earliest, latest }: {
  open: boolean;
  /** `YYYY-MM-DD`. */
  value: string;
  onClose: () => void;
  onPick: (iso: string) => void;
  title: string;
  /** Days outside these cannot be picked. */
  earliest?: string;
  latest?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && (
        <Month
          value={value}
          earliest={earliest}
          latest={latest}
          onPick={(iso) => {
            onPick(iso);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

/** Mounted fresh each time the sheet opens, so it opens on the chosen month. */
function Month({ value, earliest = '', latest = '9999', onPick }: {
  value: string;
  earliest?: string;
  latest?: string;
  onPick: (iso: string) => void;
}) {
  const s = useStyles();
  const [month, setMonth] = useState(() => startOfMonth(parseISODate(value) ?? new Date()));
  const today = todayISO();

  return (
    <View>
      <View style={s.head}>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => setMonth((m) => addMonths(m, -1))} />
        <Text kind="strong" center style={s.fill}>{format(month, 'MMMM yyyy')}</Text>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => setMonth((m) => addMonths(m, 1))} />
      </View>
      <View style={s.grid}>
        {WEEKDAYS.map((d) => (
          <Text key={d} kind="small" tone="muted" center style={s.weekday} maxFontSizeMultiplier={1.1}>{d}</Text>
        ))}
        {weeksAround(month).map((day) => {
          const iso = toISODate(day);
          if (!isSameMonth(day, month)) return <View key={iso} style={s.cell} />;
          const on = iso === value;
          return (
            <Press
              key={iso}
              onPress={() => onPick(iso)}
              haptic="select"
              scale={0.88}
              selected={on}
              disabled={iso < earliest || iso > latest}
              label={format(day, 'EEEE d MMMM')}
              style={s.cell}
              testID={`date-${iso}`}
            >
              <View style={[s.day, iso === today && s.today, on && s.dayOn]}>
                <Text kind="strong" tone={on ? 'onFill' : 'ink'} maxFontSizeMultiplier={1.1}>{day.getDate()}</Text>
              </View>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: '14.2857%', paddingBottom: 6 },
  cell: { width: '14.2857%', height: 48, alignItems: 'center', justifyContent: 'center' },
  day: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: t.color.faint },
  dayOn: { backgroundColor: t.color.fill, borderColor: t.color.fill },
}));
