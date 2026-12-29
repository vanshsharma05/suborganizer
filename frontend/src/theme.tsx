/**
 * Colours, spacing and shape, in light and dark.
 *
 * Lilac warming to orange, like early morning, for the panels that hold the
 * main number. Orange for the one thing to press. Near-black for the bar at the
 * bottom, white cards on a pale page. Text sizes start at 14 and
 * body text at 17, because the people using this are 15 to 60 and beyond.
 *
 * Styles are built per theme: `const useStyles = themed((t) => ({ ... }))`.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from 'react';
import {
  StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle,
} from 'react-native';

const light = {
  page: '#F4F3F8',
  card: '#FFFFFF',
  sunken: '#E9E7F1',
  line: '#E4E1EE',
  ink: '#0F0E14',
  soft: '#494656',
  muted: '#605D6B',
  /** Decoration only. Too light to read. */
  faint: '#ADA8BC',
  /** The large panels, and what is written on them. */
  panel: '#CFC8F6',
  onPanel: '#0F0E14',
  /** Something to tap on a panel. */
  panelChip: '#FFFFFF',
  /** Bars of a chart on a panel that are not the chosen one. */
  panelBar: 'rgba(255,255,255,0.6)',
  /** Bars, marks and switches. Never small text. */
  violet: '#8B7CEB',
  /** Violet as text or an icon, on a page, card or tint. */
  accent: '#4A3BB0',
  tint: '#E9E6FB',
  /** Main buttons and whatever is picked out in a chart. Dark text goes on it. */
  orange: '#FF7A3D',
  onOrange: '#0F0E14',
  /** Orange as an icon, on a page, card or its own tint. */
  ember: '#C2410C',
  emberTint: '#FFE8DB',
  /** Chosen chips, and avatars. */
  fill: '#0F0E14',
  onFill: '#FFFFFF',
  /** The dark areas: the bar at the bottom, the band on Home, the lending panel. */
  night: '#0F0E14',
  nightRaised: '#2C2A35',
  onNight: '#FFFFFF',
  nightMuted: '#B4B0C0',
  good: '#1E6B3C',
  goodTint: '#E0F1E6',
  /** Solid, with white on it, the same in both themes. */
  goodFill: '#1E6B3C',
  badFill: '#B3261E',
  warn: '#8A5200',
  warnTint: '#FCEFD9',
  bad: '#B3261E',
  badTint: '#FCE8E7',
  scrim: 'rgba(15,14,20,0.55)',
};

export type Palette = typeof light;

const dark: Palette = {
  page: '#121017',
  card: '#1D1B26',
  sunken: '#292634',
  line: '#322F3F',
  ink: '#F6F4FC',
  soft: '#CDC9DB',
  muted: '#A6A1B7',
  faint: '#6A6579',
  panel: '#372E63',
  onPanel: '#F6F4FC',
  panelChip: '#52468C',
  panelBar: 'rgba(255,255,255,0.16)',
  violet: '#8B7CEB',
  accent: '#BDB3F8',
  tint: '#2D2748',
  orange: '#FF8A4F',
  onOrange: '#0F0E14',
  ember: '#FFA071',
  emberTint: '#3D251B',
  fill: '#CFC8F6',
  onFill: '#0F0E14',
  night: '#08070B',
  nightRaised: '#292634',
  onNight: '#FFFFFF',
  nightMuted: '#A6A1B7',
  good: '#6CCB91',
  goodTint: '#1B3325',
  goodFill: '#1E6B3C',
  badFill: '#B3261E',
  warn: '#EBB45A',
  warnTint: '#362A17',
  bad: '#F58E86',
  badTint: '#3F2021',
  scrim: 'rgba(0,0,0,0.66)',
};

/** Two or three colours that run into each other, darkest or warmest last. */
export const GRADIENTS = {
  /** Buttons, the round one in the bar included. */
  orange: ['#FFA163', '#FF6F30'],
  /** The panel behind the main number. */
  dawn: { light: ['#CFC8F6', '#DCC9EE', '#FFC4A0'], dark: ['#372E63', '#45306A', '#8A4129'] },
  /** The front of the wallet. */
  leather: ['#3A3350', '#1C1827'],
  bad: ['#D6453B', '#A81D16'],
} as const;

/** Springs, by what is moving. Every animation in the app uses one of these. */
export const motion = {
  press: { damping: 25, stiffness: 420, mass: 0.6 },
  arrive: { damping: 22, stiffness: 190, mass: 0.9 },
  /** Something large that must not overshoot: a sheet, a menu. */
  settle: { damping: 32, stiffness: 300, mass: 0.9 },
  /** Charts drawing themselves in. */
  draw: 900,
} as const;

export const radius = { sm: 12, md: 18, lg: 26, xl: 38, pill: 999 } as const;

/** Space between a screen's edge and its content. */
export const GUTTER = 18;

/** The floating bar at the bottom, and the gap around it. */
export const NAV = { height: 72, gap: 14 } as const;

type Theme = { dark: boolean; color: Palette };

const THEMES: Record<'light' | 'dark', Theme> = {
  light: { dark: false, color: light },
  dark: { dark: true, color: dark },
};

// ------------------------------------------------------------------- choice --

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORE_KEY = 'theme.choice.v1';

type ThemeValue = Theme & { choice: ThemeChoice; choose: (next: ThemeChoice) => void };

const Ctx = createContext<ThemeValue>({ ...THEMES.light, choice: 'system', choose: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [choice, setChoice] = useState<ThemeChoice>('system');

  useEffect(() => {
    AsyncStorage.getItem(STORE_KEY)
      .then((saved) => {
        if (saved === 'light' || saved === 'dark') setChoice(saved);
      })
      .catch(() => {});
  }, []);

  const choose = useCallback((next: ThemeChoice) => {
    setChoice(next);
    AsyncStorage.setItem(STORE_KEY, next).catch(() => {});
  }, []);

  const mode = choice === 'system' ? (system === 'dark' ? 'dark' : 'light') : choice;
  const value = useMemo(() => ({ ...THEMES[mode], choice, choose }), [mode, choice, choose]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useTheme = (): ThemeValue => useContext(Ctx);

type NamedStyles<T> = { [K in keyof T]: ViewStyle | TextStyle | ImageStyle };

/** Styles that depend on the theme, built once for each and then reused. */
export function themed<T extends NamedStyles<T>>(factory: (t: Theme) => T): () => T {
  const built: { light?: T; dark?: T } = {};
  return function useStyles() {
    const mode = useTheme().dark ? 'dark' : 'light';
    return (built[mode] ??= StyleSheet.create(factory(THEMES[mode])));
  };
}
