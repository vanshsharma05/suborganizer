import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ExpenseInput, IncomeInput, LoanInput, TransferInput } from './api';
import type { MethodPatch } from './payment-methods';

/**
 * The database lists every column the app may write. One missing from the list
 * refuses the whole save, and only once a real person tries it.
 */
const schema = readFileSync('../supabase/schema.sql', 'utf8').replace(/--.*$/gm, '');

function allowed(action: 'insert' | 'update', table: string): Set<string> {
  const columns = new Set<string>();
  for (const [, grants, on] of schema.matchAll(/grant\s+([^;]*?)\s+on\s+public\.(\w+)\s+to authenticated;/g)) {
    if (on !== table) continue;
    for (const [, verb, list] of grants.matchAll(/(insert|update)\s*\(([^)]*)\)/g)) {
      if (verb === action) list.split(',').forEach((c) => columns.add(c.trim()));
    }
  }
  return columns;
}

// Typed in full, so a field added to the app has to be added here too.
const all = <T,>(fields: Record<keyof Required<T>, true>): string[] => Object.keys(fields);
const EXPENSE = all<ExpenseInput>({
  merchant: true, amount: true, currency: true, spent_on: true, category: true, payment_method: true, for_work: true,
  excluded: true, posted_on: true, message_id: true, notes: true,
});
const INCOME = all<IncomeInput>({
  name: true, amount: true, currency: true, starts_on: true, anchor_day: true, repeats: true, ended_on: true, sure: true,
  excluded: true, payment_method: true,
});
const LOAN = all<LoanInput>({
  person: true, direction: true, amount: true, currency: true, given_on: true, due_on: true, note: true, closed_on: true, payment_method: true,
});
const TRANSFER = all<TransferInput>({ from_method: true, to_method: true, amount: true, currency: true, moved_on: true });
const METHOD = all<MethodPatch>({
  balance: true, due_day: true, bank_id: true, statement_day: true, credit_limit: true, billed: true, min_due: true, cost: true,
});

describe('the database lets the app save', () => {
  it.each([
    ['a changed spend', 'update', 'expenses', EXPENSE],
    ['a changed income', 'update', 'incomes', INCOME],
    ['a changed loan', 'update', 'loans', LOAN],
    ['a changed place', 'update', 'payment_methods', METHOD],
    ['a new spend', 'insert', 'expenses', [...EXPENSE, 'id', 'user_id']],
    ['a new move', 'insert', 'transfers', [...TRANSFER, 'id', 'user_id']],
    ['a changed budget', 'update', 'budgets', ['user_id', 'category', 'amount', 'currency', 'includes_subscriptions']],
  ] as const)('%s', (_, action, table, columns) => {
    const may = allowed(action, table);
    expect(columns.filter((c) => !may.has(c))).toEqual([]);
  });
});
