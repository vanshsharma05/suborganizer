/**
 * What the phone does in the hand.
 *
 * A vibration always means something happened: money saved, something gone, a
 * mistake. Ordinary taps are silent, or the ones that matter would be lost
 * among them. Weight carries the meaning. It rises when something is finished
 * and falls when something is taken away.
 */

import * as Haptics from 'expo-haptics';

const { Light, Medium, Heavy, Soft, Rigid } = Haptics.ImpactFeedbackStyle;

/** Each beat is a weight and when it lands, in milliseconds. */
type Beat = readonly [Haptics.ImpactFeedbackStyle, number];

const PATTERNS = {
  /** Something gives a little: a switch, the add menu, a sheet about to let go. */
  give: [[Light, 0]],
  /** Two rising taps. It is written down. */
  saved: [[Light, 0], [Medium, 120]],
  /** Three rising taps, for a bill paid, a friend settled, or Pro. */
  paid: [[Light, 0], [Medium, 120], [Heavy, 250]],
  /** A thud that fades. It is gone. */
  deleted: [[Heavy, 0], [Soft, 140]],
  /** One firm stop, before something that cannot be undone. */
  careful: [[Rigid, 0]],
  /** Two equal knocks. It did not work. */
  failed: [[Medium, 0], [Medium, 110]],
} as const satisfies Record<string, readonly Beat[]>;

export type Feel = keyof typeof PATTERNS;

let waiting: ReturnType<typeof setTimeout>[] = [];

/** Plays a pattern. A new one replaces whatever is left of the last. */
export function feel(what: Feel): void {
  waiting.forEach(clearTimeout);
  // Some phones have no motor, and that is not a problem to report.
  waiting = PATTERNS[what].map(([weight, at]) => setTimeout(() => void Haptics.impactAsync(weight).catch(() => {}), at));
}
