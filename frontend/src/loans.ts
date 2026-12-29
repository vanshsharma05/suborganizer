/**
 * Who owes whom, how much is left, and when it is due back.
 *
 * Pure: `today` comes in as `YYYY-MM-DD` and money is converted by the caller.
 */

import type { Loan } from './api';
import { daysUntilISO, parseISODate } from './dates';

type Convert = (amount: number, currency: string | undefined) => number;

/** Paise left over from splitting an amount are not a debt. */
const round = (amount: number): number => Math.round(amount * 100) / 100;

/** What is still to be given back, in the loan's own currency. Nothing, once given up on. */
export function owedOn(loan: Loan): number {
  if (loan.closed_on) return 0;
  const back = loan.repayments.reduce((n, r) => n + r.amount, 0);
  return Math.max(0, round(loan.amount - back));
}

/** "Rahul", "rahul " and "RAHUL" are one friend. */
export const personKey = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Everyone in a list of loans, by key. The order of the loans decides theirs. */
export const peopleIn = (loans: readonly Loan[]): Map<string, string> =>
  new Map(loans.map((l) => [personKey(l.person), l.person.trim()]));

/** Everything one person owes in one direction. */
export type Debt = {
  key: string;
  name: string;
  direction: Loan['direction'];
  /** Still owed, in the person's own currency. */
  amount: number;
  /** The soonest date any of it is due. */
  due: string | null;
  /** Days until `due`; negative when it has passed. Null with no date. */
  days: number | null;
  /** Only the ones still owed, soonest due first. */
  loans: Loan[];
};

const byDue = (a: Loan, b: Loan): number =>
  (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.given_on.localeCompare(b.given_on);

/** What is still owed, one line for each person, largest first. */
export function openDebts(
  loans: readonly Loan[],
  direction: Loan['direction'],
  today: string,
  convert: Convert,
): Debt[] {
  const now = parseISODate(today) ?? new Date();
  const people = new Map<string, Loan[]>();
  for (const loan of loans) {
    if (loan.direction !== direction || owedOn(loan) === 0) continue;
    const key = personKey(loan.person);
    people.set(key, [...(people.get(key) ?? []), loan]);
  }
  return [...people]
    .map(([key, own]) => {
      const sorted = [...own].sort(byDue);
      const due = sorted[0].due_on;
      return {
        key,
        name: sorted[0].person.trim(),
        direction,
        amount: sorted.reduce((n, l) => n + convert(owedOn(l), l.currency), 0),
        due,
        days: daysUntilISO(due, now),
        loans: sorted,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Splits an amount given back across someone's loans, the earliest due first.
 * Each part is in its loan's own currency. `worth` is what one of that currency
 * is in the one that was handed over.
 */
export function splitRepayment(
  loans: readonly Loan[],
  amount: number,
  worth: (loan: Loan) => number = () => 1,
): { loan_id: string; amount: number }[] {
  let left = round(amount);
  const out: { loan_id: string; amount: number }[] = [];
  for (const loan of [...loans].sort(byDue)) {
    if (left <= 0) break;
    const rate = worth(loan);
    const owed = owedOn(loan);
    // A rate is only roughly right, so within a hundredth settles it.
    const all = left >= owed * rate * (rate === 1 ? 1 : 0.99);
    const part = all ? owed : Math.min(owed, round(left / rate));
    if (part <= 0) continue;
    out.push({ loan_id: loan.id, amount: part });
    left = round(left - part * rate);
  }
  return out;
}

/** A polite nudge, ready to send. */
export function reminderText(debt: Debt, money: (n: number) => string, day: (iso: string) => string): string {
  const [first] = debt.loans;
  const since = debt.loans.length === 1 ? ` from ${day(first.given_on)}` : '';
  const when = debt.due === null
    ? 'Could you send it back when you can?'
    : (debt.days ?? 0) < 0
      ? `It was due on ${day(debt.due)}. Could you send it when you can?`
      : `It is due on ${day(debt.due)}.`;
  return `Hi ${debt.name}, a small reminder about the ${money(debt.amount)}${since}. ${when} Thank you!`;
}

/**
 * The person a typed name most likely means. "Priya" finds "Priya Sharma", and
 * "rahl" finds "Rahul", but only when nobody else fits as well.
 */
export function findPerson<T extends { key: string }>(people: readonly T[], typed: string): T | null {
  const wanted = personKey(typed);
  if (wanted === '') return null;
  const exact = people.find((p) => p.key === wanted);
  if (exact) return exact;
  const first = wanted.split(' ')[0];
  const near = people.filter((p) => p.key.split(' ')[0] === first || (first.length > 3 && isTypo(first, p.key.split(' ')[0])));
  return near.length === 1 ? near[0] : null;
}

/** One letter wrong, missing, extra, or two swapped. */
export function isTypo(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const rest = (x: string, skip: number): string => x.slice(i + skip);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, 2) === rest(b, 2));
}
