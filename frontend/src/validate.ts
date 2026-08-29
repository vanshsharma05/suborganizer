/**
 * Input checks that run before anything is sent anywhere.
 *
 * Kept pure and here rather than inline in the screen, because the failure mode
 * these have is silent and expensive: a rule that is a shade too strict does not
 * look like a bug, it looks like the user mistyping their own email, and they
 * have no way to argue with it.
 */

/**
 * Whether a string is shaped like an email address.
 *
 * Deliberately permissive. The addresses people actually hold break almost every
 * rule you would think to write — plus-tags, dots in the local part, long and
 * new top-level domains, apostrophes in Irish surnames — and the cost of being
 * wrong is asymmetric. Rejecting a real address locks someone out of sign-up
 * entirely; letting a bad one through costs one bounced email and a message from
 * the server that says so.
 *
 * So this only asks for the shape a typo usually breaks: something, an @,
 * something, a dot, something, and no spaces anywhere.
 */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * A money amount out of whatever the user actually typed.
 *
 * `Number.parseFloat` was doing this job and getting it wrong in the direction
 * that matters. `decimal-pad` shows the *locale's* decimal separator, so a
 * European keyboard offers a comma, and Indian users type grouping commas out
 * of habit on any keyboard. parseFloat stops at the first character it does not
 * understand and returns what it has:
 *
 *     parseFloat('12,50')   ->    12      fifty paise gone
 *     parseFloat('1,299')   ->     1      wrong by a factor of 1,299
 *
 * Both pass a `Number.isFinite` check, so the form saved them without complaint
 * and every total in the app was built on the result.
 *
 * The rule: the last separator is a decimal point when one or two digits follow
 * it, and grouping otherwise. That is what actually distinguishes them in money
 * — "12,50" and "12.5" are amounts, "1,299" and "1,00,000" are grouped
 * thousands and lakhs — and it works the same whichever separator a locale uses.
 *
 * Deliberately not `Intl.NumberFormat` parsing: there is no such thing, and
 * guessing the user's locale would be a second assumption on top of the one
 * that caused this.
 */
export function parseAmount(input: string): number {
  // Everything that is not a digit or a separator, including currency symbols
  // and the spaces some locales use for grouping.
  const cleaned = input.replace(/[^\d.,]/g, '');
  if (!cleaned) return NaN;

  const lastSep = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'));
  if (lastSep === -1) return Number(cleaned);

  const decimals = cleaned.length - lastSep - 1;

  // Three or more digits after the separator is grouping, not a fraction: no
  // currency this app deals in has thousandths.
  if (decimals === 0 || decimals > 2) return Number(cleaned.replace(/[.,]/g, ''));

  const whole = cleaned.slice(0, lastSep).replace(/[.,]/g, '');
  const fraction = cleaned.slice(lastSep + 1);
  return Number(`${whole || '0'}.${fraction}`);
}
