/**
 * The mark: one banknote folded twice into an S. Two bars and the fold between
 * them. The app icons are drawn from these same three shapes.
 */

import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from './theme';

const BARS = 'M20 12H84V34H20zM16 66H80V88H16z';
const FOLD = 'M20 12V36L80 88V64z';

export function Logo({ size, bars }: { size: number; bars?: string }) {
  const { color } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Path d={BARS} fill={bars ?? color.ink} />
      <Path d={FOLD} fill={color.violet} />
    </Svg>
  );
}
