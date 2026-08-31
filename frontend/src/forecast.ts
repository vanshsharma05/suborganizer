/**
 * What this month ends at, and what is genuinely safe to spend today.
 *
 * Every tracker shows what has been spent. Almost none show what is *already
 * committed* — the subscriptions that will charge before the month is out,
 * whether or not anyone thinks about them. That gap is the whole reason people
 * are surprised by their statement: they budget against the money they have
 * seen leave, not the money that has already been promised.
 *
 * Safe-to-spend is therefore not "budget minus spent". It is budget minus
 * spent minus what is already going to happen.
 *
 * Pure, like budgets.ts and cycles.ts. No imports.
 */

export type CommittedCharge = {
  name: string;
  /** In the primary currency, already converted by the caller. */
  amount: number;
  /** ISO yyyy-mm-dd. */
  on: string;
};

export type Forecast = {
  /** Spent so far this month, one-off spending only. */
  spent: number;
  /** Subscriptions that will renew between today and the end of the month. */
  committed: number;
  committedCharges: CommittedCharge[];
  /** Where the variable spending lands if the current rate holds. */
  projectedVariable: number;
  /** projectedVariable + committed. What the month costs, all in. */
  projectedTotal: number;
  /**
   * What can still be spent without breaking the cap, after subtracting what
   * is already committed. Null when no overall budget is set — an invented
   * limit is worse than none.
   */
  safeToSpend: number | null;
  /** Per remaining day, from safeToSpend. Null for the same reason. */
  safePerDay: number | null;
  daysLeft: number;
};

const isoOf = (d: Date): string => {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/**
 * Charges falling between today and the end of this month, inclusive.
 *
 * Only the *next* renewal of each subscription is considered. A weekly plan
 * would technically charge several more times before month end, and counting
 * all of them would be more accurate — but `next_renewal` is the only date the
 * app stores, and inventing the others from a cycle would quietly disagree with
 * the calendar screen, which shows exactly one date per subscription. Being
 * consistent with what the user can see matters more than the few rupees.
 */
export function committedThisMonth(
  subs: { name: string; next_renewal: string; status: string; amount: number; currency?: string }[],
  today: Date,
  convert: (amount: number, from: string | undefined) => number,
): CommittedCharge[] {
  const from = isoOf(today);
  const end = isoOf(new Date(today.getFullYear(), today.getMonth() + 1, 0));

  return subs
    .filter((s) => s.status === 'active' && s.next_renewal >= from && s.next_renewal <= end)
    .map((s) => ({ name: s.name, amount: convert(s.amount, s.currency), on: s.next_renewal }))
    .sort((a, b) => (a.on < b.on ? -1 : 1));
}

export function forecastMonth(input: {
  spent: number;
  committed: CommittedCharge[];
  today: Date;
  /** The overall monthly cap, or null when none is set. */
  cap: number | null;
}): Forecast {
  const { spent, committed, today, cap } = input;

  const day = today.getDate();
  const totalDays = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(0, totalDays - day);

  const committedTotal = committed.reduce((sum, c) => sum + c.amount, 0);

  // Same straight run-rate as budgets.ts, and the same refusal to extrapolate
  // a whole month out of day one.
  const projectedVariable = day <= 1 ? Math.max(spent, 0) : (spent / day) * totalDays;
  const projectedTotal = projectedVariable + committedTotal;

  const safeToSpend = cap === null ? null : Math.max(0, cap - spent - committedTotal);

  return {
    spent,
    committed: committedTotal,
    committedCharges: committed,
    projectedVariable,
    projectedTotal,
    safeToSpend,
    // Spread over the days that are left, including today — someone checking
    // this at 9am has not spent today's allowance yet.
    safePerDay: safeToSpend === null ? null : safeToSpend / Math.max(1, daysLeft + 1),
    daysLeft,
  };
}
