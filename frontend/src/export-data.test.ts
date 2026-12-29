import { describe, expect, it } from 'vitest';
import type { Expense, Income, Loan, Subscription } from './api';
import { toCSV } from './export-data';
import { newMethod } from './payment-methods';
import type { Pocket } from './wallet';

const spend = (over: Partial<Expense> = {}): Expense => ({
  id: 'e1', user_id: 'u1', merchant: 'Swiggy', amount: 1200, currency: 'INR', spent_on: '2026-08-12',
  category: 'Food', payment_method: 'GPay', for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: '', ...over,
});

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 's1', name: 'Netflix', amount: 649, currency: 'INR', billing_cycle: 'monthly',
  category: 'Entertainment', next_renewal: '2026-09-05', status: 'active', ...over,
});

const income: Income = {
  id: 'i1', name: 'Salary', amount: 62000, currency: 'INR', starts_on: '2026-08-01', repeats: 'monthly',
  ended_on: null, sure: true, excluded: false, payment_method: 'Bank', created_at: '',
};

const loan: Loan = {
  id: 'l1', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-08-03',
  due_on: '2026-09-03', note: null, closed_on: null, payment_method: 'Cash', created_at: '',
  repayments: [{ id: 'r1', amount: 2000, paid_on: '2026-08-20', payment_method: 'GPay', created_at: '' }],
};

const csv = (over: Partial<Parameters<typeof toCSV>[0]>): string =>
  toCSV({ subs: [], expenses: [], incomes: [], loans: [], transfers: [], pockets: [], currency: 'INR', ...over });

const lines = (csv: string): string[] => csv.replace('\uFEFF', '').trim().split('\r\n');

describe('toCSV', () => {
  it('leaves a negative amount a number, not text', () => {
    const minus: Pocket = { method: { ...newMethod('SBI', 'bank'), balance: -250 }, now: -250, bank: null, bills: [], due: null, put: null };
    expect(csv({ pockets: [minus] })).toContain('"-250.00"');
  });
  it('writes a header, then every subscription, then every spend', () => {
    const out = lines(csv({ subs: [sub()], expenses: [spend()] }));
    expect(out).toHaveLength(3);
    expect(out[0]).toContain('"Paid with"');
    expect(out[1]).toContain('Netflix');
    expect(out[2]).toContain('"GPay"');
  });

  it('lists money moved apart from spending', () => {
    const transfers = [{ id: 't', from_method: 'HDFC Bank', to_method: 'Visa', amount: 9000, currency: 'INR', moved_on: '2026-08-05', created_at: '' }];
    expect(lines(csv({ transfers }))[1]).toContain('"Moved","HDFC Bank to Visa","9000.00"');
  });

  it('keeps quotes and commas inside their cell', () => {
    const out = lines(csv({ expenses: [spend({ merchant: 'Bob "Cafe", Delhi' })] }));
    expect(out[1]).toContain('"Bob ""Cafe"", Delhi"');
  });

  it('stops a name from running as a spreadsheet formula', () => {
    for (const name of ['=HYPERLINK("http://x","c")', '+1+1', '-1+1', '@SUM(A1)']) {
      expect(csv({ expenses: [spend({ merchant: name })] })).toContain(`"'${name.replace(/"/g, '""')}`);
    }
  });

  it('reads the brand out of a method saved by an older version', () => {
    expect(csv({ subs: [sub({ payment_method: 'upi|Google Pay||1' })] })).toContain('"Google Pay"');
  });

  it('lists income, and a loan with what came back', () => {
    const out = lines(csv({ incomes: [income], loans: [loan] }));
    expect(out[1]).toMatch(/"Money in","Salary","62000.00".*"monthly"/);
    expect(out[2]).toMatch(/"Lent","Rahul","5000.00".*"Open","Due 2026-09-03"/);
    expect(out[3]).toMatch(/"Got back","Rahul","2000.00".*"2026-08-20","GPay"/);
  });

  it('lists what is in each place and owed on each card', () => {
    const pocket = (label: string, kind: 'cash' | 'card', now: number | null): Pocket => ({ method: newMethod(label, kind), now, bank: null, bills: [], due: null, put: null });
    const out = lines(csv({ pockets: [pocket('Cash', 'cash', 240.5), pocket('Axis card', 'card', 3000), pocket('Old', 'cash', null)] }));
    expect(out).toHaveLength(3);
    expect(out[1]).toContain('"In wallet","Cash","240.50"');
    expect(out[2]).toContain('"Owed on card","Axis card","3000.00"');
  });
  it('is only a header when there is nothing to export', () => {
    expect(lines(csv({}))).toHaveLength(1);
  });
});
