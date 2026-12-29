import { describe, expect, it } from 'vitest';
import { billDay, cardBills, nextBill, nextOn, type CardMove } from './cards';
import { newMethod, type PaymentMethod } from './payment-methods';

const TODAY = '2026-12-29';
/** Billed on the 20th, due on the 8th. */
const card = (over: Partial<PaymentMethod> = {}): PaymentMethod => ({
  ...newMethod('HDFC card', 'card'), statement_day: 20, due_day: 8, ...over,
});
const bills = (over: Partial<Parameters<typeof cardBills>[0]> = {}) =>
  cardBills({ card: card({ billed: 9000 }), since: TODAY, owed: 12000, moves: [], later: [], today: TODAY, ...over });
const move = (on: string, amount: number): CardMove => ({ on, amount });

describe('nextOn', () => {
  it('finds a day later this month', () => expect(nextOn(31, '2026-12-29')).toBe('2026-12-31'));
  it('counts the day itself', () => expect(nextOn(29, '2026-12-29')).toBe('2026-12-29'));
  it('moves to the end of a short month', () => expect(nextOn(31, '2027-02-10')).toBe('2027-02-28'));
});

describe('billDay', () => {
  it('leaves about 18 days before the due date when it was never said', () => {
    for (let due = 1; due <= 31; due += 1) {
      const made = billDay(card({ statement_day: null, due_day: due }))!;
      expect(made).toBeGreaterThanOrEqual(1);
      expect((due - made + 30) % 30).toBeGreaterThanOrEqual(17);
      expect((due - made + 30) % 30).toBeLessThanOrEqual(20);
    }
  });
});

describe('cardBills', () => {
  it('splits what is owed into the bill that is made and the one filling up', () => {
    const [first, second, ...rest] = bills();
    expect(first).toMatchObject({ closes: '2026-12-20', due: '2027-01-08', total: 9000, left: 9000, status: 'billed' });
    expect(second).toMatchObject({ closes: '2027-01-20', due: '2027-02-08', total: 3000, status: 'unbilled' });
    expect(rest).toEqual([]);
  });
  it('takes a payment off the oldest bill and calls it part paid', () => {
    const [first, second] = bills({ moves: [move(TODAY, -4000)] });
    expect(first).toMatchObject({ paid: 4000, left: 5000, status: 'part' });
    expect(second.left).toBe(3000);
  });
  it('is paid once cleared, and what is left over comes off the next', () => {
    const [first, second] = bills({ moves: [move(TODAY, -10000)] });
    expect(first).toMatchObject({ left: 0, status: 'paid' });
    expect(second).toMatchObject({ paid: 1000, left: 2000 });
  });
  it('is overdue the day after it was due', () => {
    expect(bills({ today: '2027-01-08' })[0].status).toBe('billed');
    expect(bills({ today: '2027-01-09' })[0].status).toBe('overdue');
  });
  it('counts the minimum down as it is paid', () => {
    const with500 = card({ billed: 9000, min_due: 500 });
    expect(bills({ card: with500 })[0].min).toBe(500);
    expect(bills({ card: with500, moves: [move(TODAY, -200)] })[0].min).toBe(300);
    expect(bills({ card: with500, moves: [move(TODAY, -700)] })[0].min).toBe(0);
  });
  it('puts what was bought into the bill of its own dates', () => {
    const list = bills({ today: '2027-01-25', moves: [move('2027-01-20', 100), move('2027-01-21', 50)] });
    expect(list.map((b) => [b.closes, b.total])).toEqual([['2026-12-20', 9000], ['2027-01-20', 3100], ['2027-02-20', 50]]);
  });
  it('a refund lowers what is owed', () => {
    const list = bills({ moves: [move(TODAY, 1000), move(TODAY, -1000)] });
    expect(list.reduce((n, b) => n + b.left, 0)).toBe(12000);
  });
  it('shows bills that instalments have already promised', () => {
    const list = bills({ later: [move('2027-01-05', 2000), move('2027-02-05', 2000), move('2027-03-05', 2000)] });
    expect(list[1]).toMatchObject({ total: 3000, coming: 2000 });
    expect(list.slice(2)).toMatchObject([
      { closes: '2027-02-20', total: 2000, status: 'later' }, { closes: '2027-03-20', total: 2000, status: 'later' },
    ]);
  });
  it('keeps the day a bill is made in it, and the day after out of it', () => {
    const late = card({ statement_day: 27, billed: 0 });
    const on = (day: string) => bills({ card: late, since: '2026-12-01', owed: 0, moves: [move(day, 100)] })[0];
    expect(on('2026-12-27')).toMatchObject({ closes: '2026-12-27', due: '2027-01-08' });
    expect(on('2026-12-28')).toMatchObject({ closes: '2027-01-27', due: '2027-02-08' });
  });
  it('never loses or invents money', () => {
    const moves = [move('2026-12-30', 700), move('2027-01-02', -5000), move('2027-01-22', 1300), move('2027-02-01', -4500)];
    const list = bills({ today: '2027-02-03', moves });
    expect(list.reduce((n, b) => n + b.left, 0)).toBe(12000 + 700 - 5000 + 1300 - 4500);
  });
  it('keeps the total when nobody said how much was billed', () => {
    const [first] = bills({ card: card() });
    expect(first).toMatchObject({ total: 12000, status: 'billed' });
  });
  it('moves it to the next bill when the last one was already due', () => {
    expect(bills({ card: card(), since: '2027-01-12', today: '2027-01-12' })).toMatchObject([
      { closes: '2027-01-20', total: 12000, status: 'unbilled' },
    ]);
  });
  it('works with no dates at all', () => {
    const plain = newMethod('Amex', 'card');
    expect(bills({ card: plain, moves: [move(TODAY, -2000)] })).toMatchObject([{ due: null, total: 12000, left: 10000 }]);
    expect(bills({ card: plain, owed: 0 })).toEqual([]);
  });
  it('has nothing to pay when too much was paid', () => {
    const list = bills({ card: card(), owed: -500 });
    expect(nextBill(list)).toBeNull();
  });
});
