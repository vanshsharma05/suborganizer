/**
 * What does not add up. Each one becomes a question for its owner, never a
 * correction made behind their back.
 */

import type { Expense, Income, Loan, Transfer } from './api';
import type { Bill } from './cards';
import { openDebts, personKey } from './loans';
import type { Draft } from './understand';
import { sameName } from './understand';
import { holdsMoney, isCredit, type Pocket } from './wallet';

type Convert = (amount: number, currency: string | undefined) => number;

/** Something in the wallet that cannot be right, or needs an answer. */
export type Doubt =
  | { kind: 'minus'; id: string; pocket: Pocket }
  | { kind: 'overdue'; id: string; pocket: Pocket; bill: Bill }
  | { kind: 'limit'; id: string; pocket: Pocket; over: number };

/** The most pressing first. */
export function walletDoubts(pockets: readonly Pocket[]): Doubt[] {
  const cards = pockets.filter((p) => isCredit(p.method));
  return [
    ...cards.flatMap((pocket): Doubt[] => pocket.bills
      .filter((b) => b.status === 'overdue')
      .map((bill) => ({ kind: 'overdue', id: `overdue:${pocket.method.id}:${bill.closes}`, pocket, bill }))),
    ...pockets
      .filter((p) => holdsMoney(p.method) && (p.now ?? 0) < 0)
      .map((pocket): Doubt => ({ kind: 'minus', id: `minus:${pocket.method.id}`, pocket })),
    ...cards.flatMap((pocket): Doubt[] => {
      const over = (pocket.now ?? 0) - (pocket.method.credit_limit ?? Infinity);
      return over > 0 ? [{ kind: 'limit', id: `limit:${pocket.method.id}`, pocket, over }] : [];
    }),
  ];
}

export type Question =
  /** Cannot be saved until it is answered. */
  | { stops: true; ask: 'amount' | 'name' | 'places' | 'way' | 'debt' | 'same' }
  /** Can be saved once someone says it is right. */
  | { stops: false; ask: 'again' | 'large' | 'short' | 'future' | 'scanned' | 'failed' };

/** This many times the usual is worth a second look. */
const FAR_ABOVE = 8;

/** What to ask before a typed or scanned line is saved. The first is enough. */
export function questionFor(draft: Draft, { expenses, incomes, loans, transfers, pockets, today, convert }: {
  expenses: readonly Expense[];
  incomes: readonly Income[];
  loans: readonly Loan[];
  transfers: readonly Transfer[];
  pockets: readonly Pocket[];
  today: string;
  convert: Convert;
}): Question | null {
  const { kind, amount, name } = draft;
  if (amount === null) return { stops: true, ask: 'amount' };
  if (draft.ref && expenses.some((e) => e.message_id === draft.ref)) return { stops: true, ask: 'same' };
  if (kind === 'moved') {
    if (draft.unsure) return { stops: true, ask: 'way' };
    if (!draft.method || !draft.to || draft.method === draft.to) return { stops: true, ask: 'places' };
  } else if (name === '' && kind !== 'spent' && kind !== 'got') {
    return { stops: true, ask: 'name' };
  }
  if (kind === 'gotBack' || kind === 'gaveBack') {
    const debts = openDebts(loans, kind === 'gotBack' ? 'lent' : 'borrowed', today, convert);
    const debt = debts.find((d) => d.key === personKey(name));
    if (!debt || debt.amount < amount - 0.5) return { stops: true, ask: 'debt' };
  }
  if (draft.failed) return { stops: false, ask: 'failed' };

  const alike = (on: string, sum: number, who: string): boolean =>
    on === draft.on && Math.abs(sum - amount) < 0.5 && sameName(who, name);
  const again =
    kind === 'spent' ? expenses.some((e) => alike(e.spent_on, e.amount, e.merchant))
    : kind === 'got' ? incomes.some((i) => alike(i.starts_on, i.amount, i.name))
    : kind === 'moved' ? transfers.some((t) =>
      t.moved_on === draft.on && Math.abs(t.amount - amount) < 0.5 && t.from_method === draft.method && t.to_method === draft.to)
    : kind === 'lent' || kind === 'borrowed' ? loans.some((l) => l.direction === kind && alike(l.given_on, l.amount, l.person))
    : loans.some((l) => l.repayments.some((r) => alike(r.paid_on, r.amount, l.person)));
  if (again) return { stops: false, ask: 'again' };
  // Money still to come is how a salary is written down.
  if (draft.on > today && kind !== 'got') return { stops: false, ask: 'future' };

  if (kind === 'spent' || kind === 'lent' || kind === 'moved') {
    const from = pockets.find((p) => p.method.label === draft.method);
    const place = from?.bank ? pockets.find((p) => p.method.id === from.bank?.id) : from;
    if (place && holdsMoney(place.method) && place.now !== null && place.now < amount) return { stops: false, ask: 'short' };
  }
  if (kind === 'spent') {
    const before = expenses.filter((e) => sameName(e.merchant, name)).map((e) => convert(e.amount, e.currency));
    const usual = before.length >= 3 ? before.reduce((n, a) => n + a, 0) / before.length : null;
    if (usual !== null && amount > usual * FAR_ABOVE) return { stops: false, ask: 'large' };
  }
  return draft.scanned ? { stops: false, ask: 'scanned' } : null;
}

/** The question as its owner reads it, for one that can be answered with a yes. */
export function wordsFor(ask: Extract<Question, { stops: false }>['ask'], { amount, name, method, kind }: Draft, money: (n: number) => string): {
  title: string;
  body: string;
  yes: string;
} {
  const sum = money(amount ?? 0);
  return {
    again: { title: 'Did this happen twice?', body: `${sum}${name && ` for ${name}`} is already written down for that day.`, yes: 'Yes, add it again' },
    large: { title: `Is ${sum} right?`, body: `That is far more than you usually pay for ${name}.`, yes: 'Yes, it is right' },
    short: { title: `${method} does not have that much`, body: `Going by your wallet, ${sum} is more than is in it.`, yes: 'Save it anyway' },
    future: { title: 'That day has not come yet', body: `Has the ${sum} already ${kind === 'moved' ? 'been moved' : 'been paid'}?`, yes: 'Yes, save it' },
    scanned: { title: `Is it ${sum}?`, body: 'A picture can be misread, so look at the amount once.', yes: 'Yes, it is right' },
    failed: { title: 'Did it go through?', body: 'The picture says this payment failed or is still waiting.', yes: 'Yes, it was paid' },
  }[ask];
}
