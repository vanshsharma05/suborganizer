/**
 * Everything someone has written down, as a spreadsheet.
 *
 * People only put a year of spending into an app they can get it out of again,
 * so this is free and complete.
 */

import type { Expense, Income, Loan, Subscription, Transfer } from './api';
import { categoryOf } from './categories';
import { owedOn } from './loans';
import { methodLabel } from './payment-methods';

/**
 * A quoted cell. One starting with `=`, `+`, `-` or `@` would run as a formula
 * in a spreadsheet, so those get a leading quote mark, which stays invisible.
 */
function cell(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const HEADERS = [
  'Type', 'Name', 'Amount', 'Currency', 'Category', 'Date', 'Paid with', 'For work', 'Repeats',
  'Status', 'Notes',
];

export function toCSV({ subs, expenses, incomes, loans, transfers }: {
  subs: readonly Subscription[];
  expenses: readonly Expense[];
  incomes: readonly Income[];
  loans: readonly Loan[];
  transfers: readonly Transfer[];
}): string {
  const rows = [
    HEADERS,
    ...subs.map((s) => [
      'Subscription', s.name, s.amount.toFixed(2), s.currency ?? 'INR', categoryOf(s.category).label,
      s.next_renewal, methodLabel(s.payment_method), s.for_work ? 'Yes' : 'No', s.billing_cycle,
      s.status, s.notes ?? '',
    ]),
    ...expenses.map((e) => [
      'Spend', e.merchant, e.amount.toFixed(2), e.currency, categoryOf(e.category).label,
      e.spent_on, methodLabel(e.payment_method), e.for_work ? 'Yes' : 'No', '', '', e.notes ?? '',
    ]),
    ...incomes.map((i) => [
      'Money in', i.name, i.amount.toFixed(2), i.currency, '', i.starts_on, methodLabel(i.payment_method),
      '', i.repeats, i.ended_on ? `Until ${i.ended_on}` : '', '',
    ]),
    ...loans.flatMap((l) => [
      [
        l.direction === 'lent' ? 'Lent' : 'Borrowed', l.person, l.amount.toFixed(2), l.currency, '', l.given_on,
        methodLabel(l.payment_method), '', '', owedOn(l) === 0 ? 'Settled' : 'Open', l.due_on ? `Due ${l.due_on}` : '',
      ],
      ...l.repayments.map((r) => [
        l.direction === 'lent' ? 'Got back' : 'Gave back', l.person, r.amount.toFixed(2), l.currency, '', r.paid_on,
        methodLabel(r.payment_method), '', '', '', '',
      ]),
    ]),
    ...transfers.map((t) => [
      'Moved', `${t.from_method} to ${t.to_method}`, t.amount.toFixed(2), t.currency, '', t.moved_on, t.from_method,
      '', '', '', '',
    ]),
  ];
  // The mark at the start is what makes Excel read ₹ and Hindi names correctly.
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
