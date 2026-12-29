/**
 * Entering an amount with large keys, always in the same place.
 *
 * The keys only produce digits and one decimal point, so what comes out is
 * always a number and there is no typed text to misread.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { View } from 'react-native';
import { symbolFor } from './currency';
import { groupDigits, Press } from './motion';
import { Text } from './text';
import { radius, themed, useTheme } from './theme';
import { Button, Sheet } from './ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;

/** Nine digits is ten crore short of the column's limit, and enough for anyone. */
const MAX_DIGITS = 9;

/** The amount after a key press. Exported for its tests. */
export function pressKey(amount: string, key: (typeof KEYS)[number]): string {
  if (key === 'back') return amount.slice(0, -1);
  const [whole, fraction] = amount.split('.');
  if (key === '.') return fraction === undefined ? `${whole || '0'}.` : amount;
  if (fraction !== undefined) return fraction.length < 2 ? amount + key : amount;
  if (whole.length >= MAX_DIGITS) return amount;
  return whole === '0' ? key : amount + key;
}

/** What has been typed, with commas, keeping a decimal point still in progress. */
export function amountText(amount: string, currency: string): string {
  const [whole, fraction] = amount.split('.');
  const grouped = groupDigits(Number(whole || 0), currency === 'INR');
  return `${symbolFor(currency)}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
}

/** A stored amount as the keypad would have typed it. */
export const toTyped = (amount: number): string => (amount > 0 ? String(Number(amount.toFixed(2))) : '');

export function Keypad({ value, onChange, night = false }: {
  value: string;
  onChange: (next: string) => void;
  /** On a dark panel. */
  night?: boolean;
}) {
  const s = useStyles();
  const { color } = useTheme();
  const ink = night ? color.onNight : color.ink;
  return (
    <View style={s.pad}>
      {KEYS.map((key) => (
        <Press
          key={key}
          onPress={() => onChange(pressKey(value, key))}
          haptic="select"
          scale={0.92}
          label={key === 'back' ? 'Delete' : key === '.' ? 'Decimal point' : key}
          style={s.key}
          testID={`key-${key}`}
        >
          {key === 'back' ? (
            <Ionicons name="backspace-outline" size={26} color={ink} />
          ) : (
            <Text kind="title" style={[s.digit, { color: ink }]} maxFontSizeMultiplier={1.1}>{key}</Text>
          )}
        </Press>
      ))}
    </View>
  );
}

/** The keypad on its own panel, for forms where the amount is one of many answers. */
export function AmountSheet({ open, title, value, currency, saveLabel, most, zero, onSave, onClose, onRemove, children }: {
  open: boolean;
  title: string;
  /** What to start from. */
  value: number;
  currency: string;
  saveLabel: string;
  onSave: (amount: number) => void;
  onClose: () => void;
  onRemove?: () => void;
  /** The largest amount that makes sense. */
  most?: number;
  /** Allows nothing at all, for an empty wallet. */
  zero?: boolean;
  /** Another question, between the amount and the keys. */
  children?: React.ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && (
        <Entry value={value} currency={currency} saveLabel={saveLabel} most={most} zero={zero} onSave={onSave} onRemove={onRemove}>
          {children}
        </Entry>
      )}
    </Sheet>
  );
}

/** Mounted fresh each time the sheet opens, so it always starts from `value`. */
function Entry({ value, currency, saveLabel, most = Infinity, zero = false, onSave, onRemove, children }: {
  value: number;
  currency: string;
  saveLabel: string;
  most?: number;
  zero?: boolean;
  onSave: (amount: number) => void;
  onRemove?: () => void;
  children?: React.ReactNode;
}) {
  const [typed, setTyped] = useState(() => toTyped(value));
  const amount = Number(typed);
  return (
    <>
      <Text kind="hero" center numberOfLines={1} adjustsFontSizeToFit tone={typed ? 'ink' : 'muted'}>
        {amountText(typed, currency)}
      </Text>
      {amount > most && <Text kind="label" tone="bad" center>Only {amountText(toTyped(most), currency)} is left</Text>}
      {children}
      <Keypad value={typed} onChange={setTyped} />
      <Button label={saveLabel} onPress={() => onSave(amount)} disabled={amount > most || !(zero || amount > 0)} testID="amount-save" />
      {onRemove && <Button label="Remove" look="plain" onPress={onRemove} />}
    </>
  );
}

const useStyles = themed(() => ({
  pad: { flexDirection: 'row', flexWrap: 'wrap' },
  key: {
    width: '33.333%', height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md,
  },
  digit: { fontSize: 27, fontWeight: '600', letterSpacing: 0 },
}));
