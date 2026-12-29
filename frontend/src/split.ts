/**
 * One bill shared by several people.
 *
 * Paise that do not divide go to the first shares, one each, so the shares
 * always add up to the bill.
 */
export function shares(total: number, people: number): number[] {
  if (people < 1) return [];
  const paise = Math.round(total * 100);
  const each = Math.floor(paise / people);
  const spare = paise - each * people;
  return Array.from({ length: people }, (_, i) => (each + (i < spare ? 1 : 0)) / 100);
}
