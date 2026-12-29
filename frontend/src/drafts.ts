/** Saves what was typed or scanned, each kind in its own place. */

import type { ExpenseInput, IncomeInput, LoanInput, RepaymentInput, TransferInput } from './api';
import { categoryOf } from './categories';
import type { Debt } from './loans';
import { personKey } from './loans';
import type { Draft } from './understand';
import { sameName } from './understand';

type Savers = {
  currency: string;
  saveExpense: (id: null, input: ExpenseInput) => Promise<void>;
  saveIncome: (id: null, input: IncomeInput) => Promise<void>;
  saveLoan: (id: null, input: LoanInput) => Promise<void>;
  moveMoney: (input: TransferInput) => Promise<void>;
  settle: (debt: Debt, repayment: RepaymentInput, currency: string) => Promise<void>;
};

export async function saveDraft(draft: Draft, debts: readonly Debt[], to: Savers): Promise<void> {
  const { kind, amount, name, on, method: payment_method } = draft;
  const { currency } = to;
  // A line without these is stopped by its question before it gets here.
  if (amount === null) return;

  switch (kind) {
    case 'spent':
      return to.saveExpense(null, {
        merchant: name || categoryOf(draft.category).label, amount, currency, spent_on: on, category: draft.category, payment_method,
        for_work: false, excluded: false, posted_on: null, message_id: draft.ref ?? null, notes: null,
      });
    case 'got':
      return to.saveIncome(null, {
        name: name || 'Money in', amount, currency, starts_on: on, repeats: 'once', ended_on: null, sure: true, excluded: false, payment_method,
      });
    case 'lent':
    case 'borrowed':
      return to.saveLoan(null, {
        person: name, direction: kind, amount, currency, given_on: on, due_on: draft.due, note: null, closed_on: null, payment_method,
      });
    case 'moved':
      return to.moveMoney({ from_method: payment_method ?? '', to_method: draft.to ?? '', amount, currency, moved_on: on });
    case 'gotBack':
    case 'gaveBack': {
      const debt = debts.find((d) => d.direction === (kind === 'gotBack' ? 'lent' : 'borrowed') && d.key === personKey(name));
      if (!debt) throw new Error(`Nothing is written down between you and ${name}.`);
      return to.settle(debt, { amount, paid_on: on, payment_method }, currency);
    }
  }
}

/** The same thing written twice in one go. */
export const isRepeat = (a: Draft, b: Draft): boolean =>
  a.kind === b.kind && a.amount === b.amount && a.on === b.on && a.method === b.method && a.to === b.to && sameName(a.name, b.name);
