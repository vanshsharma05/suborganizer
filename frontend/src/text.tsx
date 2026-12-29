/**
 * All text in the app.
 *
 * One typeface and one scale. Phone text-size settings are respected up to a
 * limit, past which amounts would be cut off rather than easier to read.
 */

import React from 'react';
import { StyleSheet, Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { useTheme, type Palette } from './theme';

export const FONT = 'Inter Tight';
export const MAX_FONT_SCALE = 1.35;

const kinds = StyleSheet.create({
  hero: { fontSize: 58, lineHeight: 64, fontWeight: '800', letterSpacing: -2.8 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -1.2 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4 },
  strong: { fontSize: 17, lineHeight: 23, fontWeight: '600', letterSpacing: -0.1 },
  body: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
});

export type Tone = keyof Pick<
  Palette,
  | 'ink' | 'soft' | 'muted' | 'accent' | 'good' | 'warn' | 'bad'
  | 'onFill' | 'onPanel' | 'onNight' | 'nightMuted'
>;

export function Text({
  kind = 'body', tone = 'ink', center, tabular, style, ...rest
}: TextProps & {
  kind?: keyof typeof kinds;
  tone?: Tone;
  center?: boolean;
  /** Digits of equal width, so amounts in a column line up. */
  tabular?: boolean;
}) {
  const { color } = useTheme();
  const base: TextStyle = { fontFamily: FONT, color: color[tone] };
  if (center) base.textAlign = 'center';
  if (tabular) base.fontVariant = ['tabular-nums'];
  return (
    <RNText
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      {...rest}
      style={[kinds[kind], base, style]}
    />
  );
}
