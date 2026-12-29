/**
 * The last loaded data, kept on the phone, so the app opens with real numbers
 * on it and still opens with no signal. Cleared on sign-out.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Budget, Expense, Income, Loan, PriceChange, Subscription, Transfer } from './api';
import type { PaymentMethod } from './payment-methods';

const KEY = 'ledger.snapshot.v2';

/** About half of the 2 MB past which Android will not read a value back. */
const MAX_EXPENSES = 3000;

export type LedgerData = {
  subs: Subscription[];
  changes: PriceChange[];
  /** Newest first. */
  expenses: Expense[];
  budgets: Budget[];
  methods: PaymentMethod[];
  transfers: Transfer[];
  loans: Loan[];
  incomes: Income[];
};

export const EMPTY_LEDGER: LedgerData = {
  subs: [], changes: [], expenses: [], budgets: [], methods: [], transfers: [], loans: [], incomes: [],
};

/** Null when there is nothing saved for this person, or it cannot be read. */
export async function readSnapshot(userId: string): Promise<LedgerData | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { userId: string; data: LedgerData }) : null;
    return saved?.userId === userId ? { ...EMPTY_LEDGER, ...saved.data } : null;
  } catch {
    return null;
  }
}

export async function writeSnapshot(userId: string, data: LedgerData): Promise<void> {
  const kept = { ...data, expenses: data.expenses.slice(0, MAX_EXPENSES) };
  await AsyncStorage.setItem(KEY, JSON.stringify({ userId, data: kept })).catch(() => {});
}
