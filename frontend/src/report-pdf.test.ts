import { describe, expect, it } from 'vitest';
import type { Loan } from './api';
import type { Entry } from './month';
import { monthReportHtml, statementHtml, workClaimHtml } from './report-pdf';

const entry = (over: Partial<Entry> = {}): Entry => ({
  id: 'e:1', kind: 'expense', sourceId: '1', name: 'Swiggy', amount: 300, category: 'Food',
  method: 'GPay', forWork: false, counted: true, on: '2026-12-10', ...over,
});

const base = { period: 'December 2026', person: 'Asha', money: (n: number) => `₹${n}` };

describe('monthReportHtml', () => {
  const html = monthReportHtml({
    ...base,
    versus: '₹200 less than November',
    entries: [entry(), entry({ id: 's:1', kind: 'subscription', name: 'Netflix', amount: 700, category: 'Entertainment', method: 'Card' })],
  });

  it('states the total and how it splits', () => {
    expect(html).toContain('<div class="total">₹1000</div>');
    expect(html).toContain('₹300 on everyday spending and ₹700 on subscriptions');
  });

  it('gives each category and method its share', () => {
    expect(html).toContain('70%');
    expect(html).toContain('GPay');
    expect(html).toContain('₹200 less than November.');
  });

  it('survives an empty month', () => {
    expect(monthReportHtml({ ...base, versus: null, entries: [] })).toContain('₹0');
  });
});

describe('workClaimHtml', () => {
  it('lists payments oldest first and totals them', () => {
    const html = workClaimHtml({
      ...base,
      entries: [entry({ name: 'Taxi', on: '2026-12-20' }), entry({ name: 'Lunch', on: '2026-12-02' })],
    });
    expect(html.indexOf('Lunch')).toBeLessThan(html.indexOf('Taxi'));
    expect(html).toContain('<div class="total">₹600</div>');
    expect(html).toContain('2 payments made for work');
  });

  it('never lets a typed name become markup', () => {
    const html = workClaimHtml({ ...base, entries: [entry({ name: '<img src=x onerror=1>' })] });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('statementHtml', () => {
  const loan: Loan = {
    id: 'l', person: 'Rahul', direction: 'lent', amount: 5000, currency: 'INR', given_on: '2026-12-01',
    due_on: null, note: null, closed_on: null, payment_method: 'Cash', created_at: '',
    repayments: [{ id: 'r', amount: 2000, paid_on: '2026-12-10', payment_method: 'GPay', created_at: '' }],
  };
  const money = (n: number): string => `${n < 0 ? '−' : ''}₹${Math.abs(n)}`;
  const convert = (n: number, currency: string): number => (currency === 'USD' ? n * 90 : n);
  const statement = (loans: Loan[]) =>
    statementHtml({ loans, person: 'Rahul', owner: 'Asha', money, convert, today: '2026-12-29' });
  const html = (over: Partial<Loan> = {}) =>
    statement([{ ...loan, ...over }]);

  it('shows what was given, what came back and what is left', () => {
    expect(html()).toContain('Asha gave Rahul');
    expect(html()).toContain('−₹2000');
    expect(html()).toContain('Rahul still has to give back');
    expect(html()).toContain('<div class="total">₹3000</div>');
  });
  it('swaps the names for borrowed money', () => {
    expect(html({ direction: 'borrowed' })).toContain('Asha still has to give back');
    expect(html({ direction: 'borrowed' })).toContain('−₹2000');
  });
  it('sets what was borrowed against what was lent', () => {
    const both = statement([loan, { ...loan, id: 'b', direction: 'borrowed', amount: 7000, repayments: [] }]);
    expect(both).toContain('Asha still has to give back');
    expect(both).toContain('<div class="total">₹4000</div>');
  });
  it('counts dollars at what they are worth', () => {
    expect(html({ currency: 'USD', amount: 100, repayments: [] })).toContain('<div class="total">₹9000</div>');
  });
  it('shows what was given up on', () => {
    expect(html({ closed_on: '2026-12-20' })).toContain('Written off');
    expect(html({ closed_on: '2026-12-20' })).toContain('All settled');
  });
  it('says which year', () => expect(html()).toContain('1 Dec 2026'));
  it('says so when it is settled', () => expect(html({ amount: 2000 })).toContain('All settled'));
});
