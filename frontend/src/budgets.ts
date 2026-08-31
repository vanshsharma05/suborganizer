/**
 * Budgets: the line that makes a spending figure mean something.
 *
 * ₹18,400 is neither good nor bad on its own. Against ₹20,000 on the 28th it is
 * fine; against ₹20,000 on the 12th it is a problem that is still three weeks
 * from arriving. Everything here exists to say which of those two it is.
 *
 * No imports on purpose, like cycles.ts: this is arithmetic about money and it
 * should be testable without a React Native environment anywhere near it.
 */

/** The whole month, rather than one category. */
export const OVERALL = '*';

export type Budget = {
  category: string;
  amount: number;
  currency: string;
  includes_subscriptions: boolean;
};

export type BudgetState = 'under' | 'close' | 'over';

export type BudgetStatus = {
  category: string;
  cap: number;
  spent: number;
  /** Never negative: overspending is reported by `over`, not by a negative left. */
  remaining: number;
  /** spent / cap. Can exceed 1. */
  ratio: number;
  state: BudgetState;
  /**
   * What the month ends at if the current daily rate continues.
   *
   * This is the number people actually need and almost no tracker shows. Being
   * at 60% of a budget on the 10th is not "40% of headroom left", it is a month
   * heading for 180%.
   */
  projected: number;
  /** What can be spent per remaining day and still land on the cap. */
  dailyAllowance: number;
  /** True once the projection crosses the cap, even while spending is under it. */
  onTrackToOverspend: boolean;
};

/** Where `close` starts. 85% is late enough to be real and early enough to act. */
const CLOSE_AT = 0.85;

export function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/**
 * Budget position, as of a given day.
 *
 * `dayOfMonth` is passed rather than read from the clock so the whole thing
 * stays a pure function of its inputs — the tests set the 3rd and the 28th
 * explicitly, which is the only way to check the projection maths at all.
 */
export function budgetStatus(
  budget: Budget,
  spent: number,
  dayOfMonth: number,
  totalDays: number,
): BudgetStatus {
  const cap = Math.max(0, budget.amount);
  const day = Math.min(Math.max(1, dayOfMonth), totalDays);
  const ratio = cap > 0 ? spent / cap : 0;

  /*
   * Projection is a straight run-rate, deliberately.
   *
   * Weighting recent days, or excluding an unusual purchase, would produce a
   * smoother number and a less honest one: a person who spent their month's
   * budget on the 4th is heading for four times it, and softening that is not
   * a kindness. The one adjustment made is that day 1 does not extrapolate
   * from a single day of data.
   */
  const projected = day <= 1 ? Math.max(spent, 0) : (spent / day) * totalDays;

  const daysLeft = Math.max(0, totalDays - day);
  const remaining = Math.max(0, cap - spent);

  return {
    category: budget.category,
    cap,
    spent,
    remaining,
    ratio,
    state: ratio > 1 ? 'over' : ratio >= CLOSE_AT ? 'close' : 'under',
    projected,
    // On the last day of the month there are no remaining days to spread over,
    // so what is left is what is left.
    dailyAllowance: daysLeft > 0 ? remaining / daysLeft : remaining,
    onTrackToOverspend: cap > 0 && projected > cap && ratio <= 1,
  };
}

/**
 * The single sentence a budget deserves on a dashboard.
 *
 * Written here rather than in the screen because the wording is a judgement
 * about the numbers, and judgements about money belong next to the maths that
 * produced them.
 */
export function budgetHeadline(s: BudgetStatus, fmt: (n: number) => string): string {
  if (s.cap <= 0) return 'No budget set';
  if (s.state === 'over') return `${fmt(s.spent - s.cap)} over budget`;
  if (s.onTrackToOverspend) return `Heading for ${fmt(s.projected)} — over by ${fmt(s.projected - s.cap)}`;
  if (s.state === 'close') return `${fmt(s.remaining)} left, and close to the line`;
  return `${fmt(s.remaining)} left`;
}
