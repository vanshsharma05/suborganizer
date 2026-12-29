/**
 * The wallet, small, while it is being filled for the first time. Each answer
 * slides a card into it and the total counts up.
 */

import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Light } from './glow';
import { useLedger } from './ledger';
import { arrange, coloursOf, Leather, LINING, Sum } from './pouch';
import { motion, radius, useTheme } from './theme';
import { worth } from './wallet';

const FRONT = 96;
/** How much of each card shows above the next. */
const EDGE = 13;
const MOST = 5;

/** As tall as it gets, so nothing below it moves while it fills. */
const PURSE_HEIGHT = FRONT + EDGE * MOST + 14;

export function Purse({ width }: { width: number }) {
  const { dark } = useTheme();
  const { pockets } = useLedger();
  const cards = arrange(pockets.filter((p) => p.now !== null), MOST);
  const { have, owe } = worth(pockets);
  const half = (width - 56) / 2;

  return (
    <View style={[styles.purse, { width, backgroundColor: LINING[dark ? 'dark' : 'light'] }]}>
      {cards.map((p, i) => (
        <Card key={p.method.id} up={FRONT + (cards.length - i) * EDGE} inset={10 + (cards.length - 1 - i) * 3} colour={coloursOf(p, cards)[0]} />
      ))}
      <View style={styles.front}>
        <Leather width={width} height={FRONT} />
        <Light color="#FF7A3D" strength={0.5} style={styles.warmth} />
        <View style={styles.sums}>
          <Sum label="You have" amount={have} width={owe > 0 ? half : width - 40} most={32} />
          {owe > 0 && <Sum label="To pay on cards" amount={owe} width={half} most={32} warm />}
        </View>
      </View>
    </View>
  );
}

/** Comes up from inside, and moves over when another joins it. */
function Card({ up, inset, colour }: { up: number; inset: number; colour: string }) {
  const height = useSharedValue(FRONT - 30);
  const side = useSharedValue(inset);
  useEffect(() => {
    height.value = withSpring(up, motion.arrive);
    side.value = withSpring(inset, motion.arrive);
  }, [up, inset, height, side]);
  const place = useAnimatedStyle(() => ({ height: height.value, left: side.value, right: side.value }));
  return <Animated.View style={[styles.card, { backgroundColor: colour }, place]} />;
}

const styles = StyleSheet.create({
  purse: { height: PURSE_HEIGHT, borderRadius: radius.lg + 4, overflow: 'hidden' },
  card: { position: 'absolute', bottom: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
  front: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FRONT, justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 9 },
  warmth: { position: 'absolute', right: '-20%', bottom: -80, width: '80%', height: 150 },
  sums: { flexDirection: 'row', gap: 16 },
});
