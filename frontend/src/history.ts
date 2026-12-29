/** Puts one stored change into words. Pure. */

import type { Change, HistoryItem } from './api';
import { shortDay } from './labels';
import type { Icon } from './ui';

type Row = Record<string, unknown>;

const THINGS: Record<HistoryItem, { icon: Icon; name: (row: Row) => string }> = {
  expenses: { icon: 'arrow-up', name: (r) => String(r.merchant) },
  subscriptions: { icon: 'repeat', name: (r) => String(r.name) },
  incomes: { icon: 'arrow-down', name: (r) => String(r.name) },
  loans: { icon: 'people', name: (r) => `${r.direction === 'lent' ? 'Lent to' : 'Borrowed from'} ${r.person}` },
  loan_payments: { icon: 'people', name: () => 'Money given back' },
  transfers: { icon: 'swap-horizontal', name: (r) => `${r.from_method} to ${r.to_method}` },
  payment_methods: { icon: 'wallet', name: (r) => String(r.label) },
};

const DATES = ['spent_on', 'next_renewal', 'starts_on', 'given_on', 'due_on', 'paid_on', 'moved_on', 'ended_on', 'last_on'];
const NAMES = ['merchant', 'name', 'person', 'label'];

export function describeChange({ item, action, before, after }: Pick<Change, 'item' | 'action' | 'before' | 'after'>, money: (n: number, currency: string) => string): {
  title: string;
  detail: string;
  icon: Icon;
  canUndo: boolean;
} {
  const { icon, name } = THINGS[item];
  const title = name(before);
  // Putting an old balance back would undo everything counted since.
  const canUndo = item !== 'payment_methods' || action === 'deleted';
  const currency = String(before.currency ?? 'INR');
  const amount = (row: Row): string => money(Number(row.amount ?? row.balance ?? 0), currency);
  if (action === 'deleted' || !after) {
    const known = (before.amount ?? before.balance ?? null) !== null;
    return { title, detail: known ? `Deleted, ${amount(before)}` : 'Deleted', icon, canUndo };
  }

  const changed = (key: string): boolean => (before[key] ?? null) !== (after[key] ?? null);
  const day = (value: unknown): string => (typeof value === 'string' ? shortDay(value) : 'no date');
  const parts: string[] = [];
  if (changed('amount') || changed('balance')) {
    const had = (before.amount ?? before.balance ?? null) !== null;
    parts.push(had ? `${amount(before)} became ${amount(after)}` : `Set to ${amount(after)}`);
  }
  if (NAMES.some(changed)) parts.push(`Renamed to ${name(after)}`);
  const date = DATES.find(changed);
  if (date) parts.push(`${day(before[date])} became ${day(after[date])}`);
  if (changed('status')) parts.push({ active: 'Started again', paused: 'Paused', cancelled: 'Cancelled' }[String(after.status)] ?? 'Changed');
  if (changed('closed_on')) parts.push(after.closed_on ? 'Written off' : 'Expected again');
  if (changed('payment_method')) parts.push(`Paid with ${after.payment_method ?? 'nothing noted'}`);
  if (changed('category')) parts.push(`Moved to ${after.category}`);
  return { title, detail: parts.slice(0, 2).join(', ') || 'Details changed', icon, canUndo };
}
