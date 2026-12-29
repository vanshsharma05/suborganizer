/**
 * A wallet with its cards sticking out, one for each place someone has money
 * and each card they have to pay. What is in it is written on the edge.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { Light } from './glow';
import { shortDay } from './labels';
import { useLedger } from './ledger';
import { BigAmount, Press } from './motion';
import { methodIcon } from './payment-methods';
import { Text } from './text';
import { GRADIENTS, motion, radius, useTheme } from './theme';
import { holdsMoney, isCredit, worth, type Pocket } from './wallet';

/** How much of each card shows above the next. */
const STRIP = 58;
const TOP = 12;
const FRONT = 124;
/** How far the opening of the wallet dips in the middle. */
const DIP = 16;

const INK = '#0F0E14';
/** The inside of the wallet. */
export const LINING = { light: '#17141F', dark: '#2A2537' } as const;
type Colours = readonly [string, string];
const PAPER: Colours = ['#FFF1E4', '#FFD7B8'];
const BANKS: readonly Colours[] = [['#D9D3FA', '#B9AEF3'], ['#EAE6FD', '#CFC7F8'], ['#C3B8F6', '#9C8DED']];
const CREDIT: readonly Colours[] = [['#FFA869', '#FF7738'], ['#FFC593', '#FF9A5A'], ['#FF9163', '#F0602C']];

/** Cash at the back, then banks, then cards to pay, whatever order they were added in. */
const place = ({ method }: Pocket): number => (isCredit(method) ? 2 : method.kind === 'bank' ? 1 : 0);

export function arrange(all: readonly Pocket[], most: number): Pocket[] {
  const shown = all.filter((p) => holdsMoney(p.method) || isCredit(p.method));
  // When they do not all fit, those with an amount matter more.
  const kept = shown.length > most
    ? [...shown].sort((a, b) => Number(a.now === null) - Number(b.now === null)).slice(0, most)
    : shown;
  return [...kept].sort((a, b) => place(a) - place(b));
}

/** Each kind goes through its own colours, so neighbouring banks look different. */
export function coloursOf(pocket: Pocket, among: readonly Pocket[]): Colours {
  const set = isCredit(pocket.method) ? CREDIT : pocket.method.kind === 'bank' ? BANKS : [PAPER];
  return set[among.filter((c) => place(c) === place(pocket)).indexOf(pocket) % set.length];
}

export function Pouch({ all, width, most = Infinity, onCard }: {
  all: readonly Pocket[];
  width: number;
  /** The most cards to show. The totals always cover all of them. */
  most?: number;
  /** Makes each card a button. Without it the wallet is one picture. */
  onCard?: (pocket: Pocket) => void;
}) {
  const { dark } = useTheme();
  const cards = arrange(all, most);
  const { have, owe } = worth(all);
  const known = all.filter((p) => p.now !== null && holdsMoney(p.method)).length;
  const half = (width - 40 - 16) / 2;

  return (
    <View style={[styles.pouch, { height: TOP + cards.length * STRIP + FRONT, backgroundColor: LINING[dark ? 'dark' : 'light'] }]}>
      {cards.map((p, i) => (
        <Rising key={p.method.id} order={i} behind={cards.length - 1 - i}>
          <Edge pocket={p} colours={coloursOf(p, cards)} onPress={onCard && (() => onCard(p))} />
        </Rising>
      ))}
      <View style={styles.front} pointerEvents={onCard ? 'auto' : 'none'}>
        <Leather width={width} height={FRONT} />
        <Light color="#FF7A3D" strength={0.5} style={styles.warmth} />
        {known === 0 && owe === 0 ? (
          <View style={styles.ask}>
            <Text kind="heading" tone="onNight" fit maxFontSizeMultiplier={1.1}>How much do you have?</Text>
            <Text kind="small" tone="onNight" style={styles.quiet} maxFontSizeMultiplier={1.1}>Type it once and we keep count from there.</Text>
          </View>
        ) : (
          <View style={styles.sums}>
            <Sum label="You have" amount={have} width={owe > 0 ? half : width - 40} most={34} />
            {owe > 0 && <Sum label="To pay on cards" amount={owe} width={half} most={34} warm />}
          </View>
        )}
      </View>
    </View>
  );
}

/** One total, written on the front of the wallet. */
export function Sum({ label, amount, width, most, warm = false }: {
  label: string;
  amount: number;
  width: number;
  /** The largest text size. */
  most: number;
  warm?: boolean;
}) {
  const { currency } = useLedger();
  return (
    <View style={{ width }}>
      <Text kind="small" tone="onNight" style={styles.quiet} fit>{label}</Text>
      <BigAmount value={amount} currency={currency} width={width} most={most} style={{ color: warm ? '#FFA873' : '#FFFFFF' }} />
    </View>
  );
}

/** Slides a card up out of the wallet, the ones at the back first. */
function Rising({ order, behind, children }: { order: number; behind: number; children: React.ReactNode }) {
  const down = useSharedValue(90);
  useEffect(() => {
    down.value = withDelay(120 + order * 70, withSpring(0, motion.arrive));
  }, [down, order]);
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: down.value }] }));
  // Cards further back are a little narrower, as they would be to the eye.
  const inset = 10 + Math.min(behind, 5) * 3;
  return (
    <Animated.View style={[styles.card, { top: TOP + order * STRIP, left: inset, right: inset }, rise]}>
      {children}
    </Animated.View>
  );
}

function Edge({ pocket, colours, onPress }: { pocket: Pocket; colours: Colours; onPress?: () => void }) {
  const { methods, money, today } = useLedger();
  const { method, now, due } = pocket;
  const credit = isCredit(method);
  const amount = now === null ? null : money(now);
  const detail =
    due ? (due === today ? 'Pay it today' : `Pay by ${shortDay(due)}`)
    : credit && now !== null ? (now > 0 ? 'To pay' : now < 0 ? 'Paid too much' : 'Nothing to pay')
    : null;

  const body = (
    <LinearGradient colors={colours} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.edge}>
      <View style={styles.line}>
        <View style={styles.icon}><Ionicons name={methodIcon(method.label, methods)} size={18} color={INK} /></View>
        <View style={styles.name}>
          <Text kind="strong" style={styles.ink} fit maxFontSizeMultiplier={1.15}>{method.label}</Text>
          {detail && <Text kind="small" style={styles.detail} fit maxFontSizeMultiplier={1.15}>{detail}</Text>}
        </View>
        {amount === null
          ? <View style={styles.add}><Text kind="small" style={styles.ink} maxFontSizeMultiplier={1.15}>Add amount</Text></View>
          : <Text kind="heading" style={styles.ink} tabular maxFontSizeMultiplier={1}>{amount}</Text>}
      </View>
    </LinearGradient>
  );
  if (!onPress) return body;
  return (
    <Press
      onPress={onPress}
      scale={0.985}
      label={[method.label, amount ?? 'Add amount', detail].filter(Boolean).join(', ')}
      testID={`wallet-${method.label}`}
    >
      {body}
    </Press>
  );
}

/** The front of the wallet, with a stitched edge. */
export function Leather({ width: w, height }: { width: number; height: number }) {
  // Two wallets on one page must not share a gradient.
  const id = `leather${useId().replace(/\W/g, '')}`;
  const edge = (y: number, x = 0): string =>
    `M${x},${y} C${w * 0.24},${y} ${w * 0.3},${y + DIP} ${w * 0.5},${y + DIP} S${w * 0.76},${y} ${w - x},${y}`;
  return (
    <Svg width={w} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <SvgGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={GRADIENTS.leather[0]} />
          <Stop offset="1" stopColor={GRADIENTS.leather[1]} />
        </SvgGradient>
      </Defs>
      <Path d={`${edge(0)} V${height} H0 Z`} fill={`url(#${id})`} />
      <Path d={edge(0.75)} stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={1.5} fill="none" />
      <Path d={edge(10, 16)} stroke="#FFB07C" strokeOpacity={0.75} strokeWidth={1.75} strokeDasharray="7 6" strokeLinecap="round" fill="none" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  pouch: { borderRadius: radius.xl, overflow: 'hidden' },
  card: { position: 'absolute' },
  edge: { height: STRIP + 60, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 11, height: STRIP, paddingLeft: 13, paddingRight: 16 },
  icon: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  name: { flex: 1 },
  ink: { color: INK },
  detail: { color: INK, opacity: 0.82, lineHeight: 17 },
  add: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.6)' },

  front: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FRONT, justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 16 },
  warmth: { position: 'absolute', right: '-20%', bottom: -90, width: '80%', height: 170 },
  sums: { flexDirection: 'row', gap: 16 },
  ask: { gap: 2, paddingBottom: 6 },
  quiet: { opacity: 0.78 },
});
