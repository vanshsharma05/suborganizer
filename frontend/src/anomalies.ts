/**
 * Things worth interrupting someone about.
 *
 * The bar is deliberately high. An app that says "you spent more on food this
 * month" every month is one someone turns off, and then it cannot tell them the
 * thing that mattered. Every rule here has to survive the question: would a
 * sensible person be glad this reached them?
 *
 * Three things clear that bar. A category several times its own normal. A
 * merchant that has never charged before. A charge much larger than that
 * merchant's own usual. Each is a fact about the user's own history, not a
 * comparison to anyone else.
 *
 * Pure. No imports.
 */

export type Anomaly =
  | {
      kind: 'category-spike';
      category: string;
      thisMonth: number;
      usual: number;
      multiple: number;
    }
  | { kind: 'new-merchant'; merchant: string; amount: number; category: string }
  | { kind: 'unusual-charge'; merchant: string; amount: number; usual: number; multiple: number };

export type Charge = {
  merchant: string;
  category: string;
  amount: number;
  /** ISO yyyy-mm-dd. */
  on: string;
};

/**
 * Thresholds, chosen to be boring rather than clever.
 *
 * A spike is 2x the usual *and* materially large in absolute terms. Both
 * conditions are needed: 2x of ₹80 is noise, and ₹4,000 in a category that is
 * always ₹4,000 is not news.
 */
const SPIKE_MULTIPLE = 2;
const SPIKE_FLOOR = 1_000;
const NEW_MERCHANT_FLOOR = 500;
const CHARGE_MULTIPLE = 3;
const CHARGE_FLOOR = 1_000;

/** At least this many prior months before a "usual" is worth trusting. */
const MIN_HISTORY_MONTHS = 2;

const monthOf = (iso: string): string => iso.slice(0, 7);

/**
 * What stands out in `current`, judged against `history`.
 *
 * `history` should be the months before the current one — the caller decides
 * how many, but fewer than MIN_HISTORY_MONTHS distinct months and category
 * spikes are suppressed entirely. A "usual" derived from one month is not a
 * usual, and telling someone their spending doubled when the app has only ever
 * seen one month of it is how a feature loses trust on first use.
 */
export function findAnomalies(current: Charge[], history: Charge[]): Anomaly[] {
  const out: Anomaly[] = [];
  const months = new Set(history.map((c) => monthOf(c.on)));
  const monthCount = months.size;

  // ---- category spikes ----------------------------------------------------
  if (monthCount >= MIN_HISTORY_MONTHS) {
    const past = new Map<string, number>();
    for (const c of history) past.set(c.category, (past.get(c.category) ?? 0) + c.amount);

    const now = new Map<string, number>();
    for (const c of current) now.set(c.category, (now.get(c.category) ?? 0) + c.amount);

    for (const [category, thisMonth] of now) {
      const usual = (past.get(category) ?? 0) / monthCount;
      if (usual <= 0) continue;
      const multiple = thisMonth / usual;
      if (multiple >= SPIKE_MULTIPLE && thisMonth - usual >= SPIKE_FLOOR) {
        out.push({ kind: 'category-spike', category, thisMonth, usual, multiple });
      }
    }
  }

  // ---- merchants never seen before ----------------------------------------
  // Worth reporting from the first month: a charge from a name the user does
  // not recognise is the single most useful thing this file can surface, and
  // it needs no history to be true.
  const known = new Set(history.map((c) => c.merchant.toLowerCase()));
  const reported = new Set<string>();

  for (const c of current) {
    const key = c.merchant.toLowerCase();
    if (known.has(key) || reported.has(key)) continue;
    if (c.amount < NEW_MERCHANT_FLOOR) continue;
    reported.add(key);
    out.push({ kind: 'new-merchant', merchant: c.merchant, amount: c.amount, category: c.category });
  }

  // ---- a charge unlike that merchant's own normal --------------------------
  const perMerchant = new Map<string, number[]>();
  for (const c of history) {
    const key = c.merchant.toLowerCase();
    (perMerchant.get(key) ?? perMerchant.set(key, []).get(key)!).push(c.amount);
  }

  for (const c of current) {
    const seen = perMerchant.get(c.merchant.toLowerCase());
    if (!seen || seen.length < 2) continue;
    const usual = seen.reduce((a, b) => a + b, 0) / seen.length;
    if (usual <= 0) continue;
    const multiple = c.amount / usual;
    if (multiple >= CHARGE_MULTIPLE && c.amount - usual >= CHARGE_FLOOR) {
      out.push({ kind: 'unusual-charge', merchant: c.merchant, amount: c.amount, usual, multiple });
    }
  }

  // Biggest surprise first, measured in money rather than ratio: 10x of ₹200
  // matters less than 2.5x of ₹20,000, and the list is usually truncated.
  const weight = (a: Anomaly): number =>
    a.kind === 'category-spike'
      ? a.thisMonth - a.usual
      : a.kind === 'new-merchant'
        ? a.amount
        : a.amount - a.usual;

  return out.sort((x, y) => weight(y) - weight(x));
}
