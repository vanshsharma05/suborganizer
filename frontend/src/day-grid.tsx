/** The 31 days of any month, for something that comes round on the same one. */

import React from 'react';
import { View } from 'react-native';
import { ordinal } from './labels';
import { Press } from './motion';
import { Text } from './text';
import { themed } from './theme';

/** "5th", from any month with 31 days. */
export const dayName = (day: number): string => ordinal(`2026-01-${String(day).padStart(2, '0')}`);

export function DayGrid({ value, onPick }: { value: number | null; onPick: (day: number) => void }) {
  const s = useStyles();
  return (
    <View style={s.days} accessibilityRole="radiogroup">
      {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
        <Press key={day} onPress={() => onPick(day)} scale={0.88} role="radio" selected={day === value} label={dayName(day)} style={s.cell} testID={`day-${day}`}>
          <View style={[s.day, day === value && s.on]}>
            <Text kind="strong" tone={day === value ? 'onFill' : 'ink'} maxFontSizeMultiplier={1.1}>{day}</Text>
          </View>
        </Press>
      ))}
    </View>
  );
}

const useStyles = themed((t) => ({
  days: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', height: 50, alignItems: 'center', justifyContent: 'center' },
  day: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.color.card },
  on: { backgroundColor: t.color.fill },
}));
