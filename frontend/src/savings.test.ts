import { describe, expect, it } from 'vitest';
import type { PriceChange, Subscription } from './api';
import { runAudit } from './savings';
import type { UsageLog } from './usage';

const today = new Date(2026, 11, 20);
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'a', name: 'Netflix', amount: 200, currency: 'INR', billing_cycle: 'monthly',
  category: 'Entertainment', domain: 'netflix.com', next_renewal: '2027-01-05', status: 'active', ...over,
});
const rise: PriceChange = {
  id: 'p', subscription_id: 'a', old_amount: 150, new_amount: 200, currency: 'INR', changed_at: '2026-12-01',
};

const audit = (subs: Subscription[], over: { changes?: PriceChange[]; usage?: UsageLog; hidden?: string[]; rate?: number } = {}) =>
  runAudit({
    subs, today, changes: over.changes ?? [], usage: over.usage ?? {}, hidden: new Set(over.hidden),
    convert: (n, c) => (c === 'USD' ? n * (over.rate ?? 90) : n), money: (n) => `₹${Math.round(n)}`,
  });

describe('runAudit', () => {
  it('finds nothing wrong with one ordinary subscription', () => {
    expect(audit([sub()])).toEqual({ savings: [], total: 0 });
  });
  it('puts a yearly figure on a price rise', () => {
    expect(audit([sub()], { changes: [rise] }).savings[0]).toMatchObject({ kind: 'price-rise', annual: 600, certain: true });
  });
  it('warns before a trial charges, however small', () => {
    const [found] = audit([sub({ amount: 5, is_trial: true, trial_ends: '2026-12-21' })]).savings;
    expect(found.title).toBe('Netflix trial ends tomorrow');
  });
  it('repeats back what someone said they stopped using', () => {
    const { savings } = audit([sub()], { usage: { a: { on: '2026-10-01', used: false } } });
    expect(savings[0]).toMatchObject({ kind: 'unused', annual: 2400 });
  });
  it('suggests dropping the cheaper of two services that do the same job', () => {
    const { savings } = audit([sub(), sub({ id: 'b', name: 'ZEE5', domain: 'zee5.com', amount: 100 })]);
    expect(savings).toHaveLength(1);
    expect(savings[0]).toMatchObject({ kind: 'overlap', annual: 1200, certain: false });
    expect(savings[0].sub.name).toBe('ZEE5');
  });
  it('compares them in one currency', () => {
    const { savings } = audit([sub(), sub({ id: 'b', name: 'ZEE5', amount: 5, currency: 'USD' })]);
    expect(savings[0].sub.name).toBe('Netflix');
  });
  it('does not call music and video the same job', () => {
    expect(audit([sub(), sub({ id: 'b', name: 'Spotify', domain: 'spotify.com' })]).savings).toEqual([]);
  });
  it('asks about something paused, and leaves cancelled things alone', () => {
    const { savings } = audit([sub({ status: 'paused' }), sub({ id: 'b', status: 'cancelled' })]);
    expect(savings.map((s) => s.kind)).toEqual(['paused']);
  });
  it('counts each subscription once, using the most pressing reason', () => {
    const { savings, total } = audit([sub()], { changes: [rise], usage: { a: { on: '2026-10-01', used: false } } });
    expect(savings.map((s) => s.kind)).toEqual(['unused']);
    expect(total).toBe(2400);
  });
  it('shows the next reason when one is hidden', () => {
    const { savings } = audit([sub()], { changes: [rise], usage: { a: { on: '2026-10-01', used: false } }, hidden: ['unused:a'] });
    expect(savings.map((s) => s.kind)).toEqual(['price-rise']);
  });
  it('skips anything under ₹100 a year', () => {
    expect(audit([sub({ amount: 5, status: 'paused' })]).savings).toEqual([]);
  });
  it('puts the biggest first', () => {
    const { savings } = audit([sub({ status: 'paused' }), sub({ id: 'b', amount: 900, status: 'paused' })]);
    expect(savings.map((s) => s.annual)).toEqual([10800, 2400]);
  });
});
