/**
 * Made-up people with made-up money, checked against sums done another way.
 *
 * The other tests hold the cases someone thought of. This one looks for the
 * ones nobody did. The same seed makes the same people, so a failure can be
 * run again: `LIVES=100000 SEED=7 yarn vitest run src/random.test.ts`.
 */

import { describe, it } from 'vitest';
import { lookAhead } from './ahead';
import type { Expense, Income, Loan, PriceChange, Subscription, Transfer } from './api';
import { monthFlow, nextMoves } from './cash-flow';
import { advanceRenewal, currentRenewal, retreatRenewal } from './cycles';
import { addDaysISO, dayOf, daysUntilISO, parseISODate, shiftISODate } from './dates';
import { toCSV } from './export-data';
import { openDebts, owedOn, splitRepayment } from './loans';
import { buildEntries, chargesOf, groupBy, lastDay, monthOf, monthsEnding, monthTotals, sum } from './month';
import { newMethod, type PaymentMethod } from './payment-methods';
import { readLine, readScreenshot } from './understand';
import { holdsMoney, isCredit, pockets, worth } from './wallet';

const LIVES = Number(process.env.LIVES ?? 1000);
const SEED = Number(process.env.SEED ?? 1);

/** Numbers that look random and are the same every time. */
function dice(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const upTo = (n: number): number => Math.floor(next() * n);
  return {
    upTo,
    chance: (part: number): boolean => next() < part,
    pick: <T>(from: readonly T[]): T => from[upTo(from.length)],
    money: (most: number): number => Math.round(next() * most * 100) / 100 + 0.01,
    some: <T>(most: number, make: (i: number) => T): T[] => Array.from({ length: upTo(most + 1) }, (_, i) => make(i)),
  };
}
type Dice = ReturnType<typeof dice>;

const same = (n: number): number => n;
const PEOPLE = ['Rahul', 'priya sharma', 'Papa', 'रवि', "O'Brien"];
const CYCLES = ['weekly', 'monthly', 'yearly'] as const;

function live(d: Dice) {
  const today = shiftISODate('2024-01-01', d.upTo(1500));
  const around = (back: number, ahead: number): string => shiftISODate(today, d.upTo(back + ahead + 1) - back);
  const noon = (on: string): string => new Date(parseISODate(on)!.getTime() + 12 * 3_600_000).toISOString();

  const said = noon(around(70, 0));
  const place = (label: string, kind: PaymentMethod['kind'], over: Partial<PaymentMethod> = {}): PaymentMethod =>
    ({ ...newMethod(label, kind), balance: d.money(50_000), balance_at: said, ...over });
  const due = d.chance(0.8) ? 1 + d.upTo(31) : null;
  const methods = [
    place('Cash', 'cash'), place('SBI', 'bank'), place('Paytm wallet', 'wallet'), place('Savings', 'savings'),
    place('GPay', 'upi', { balance: null, balance_at: null, bank_id: 'SBI' }),
    place('Axis card', 'card', {
      due_day: due, statement_day: d.chance(0.5) ? 1 + d.upTo(31) : null, balance: d.chance(0.1) ? -d.money(900) : d.money(30_000),
    }),
  ];
  const paid = (): string => d.pick(methods).label;

  const expenses = d.some(8, (i): Expense => {
    const on = around(90, 0);
    return {
      id: `e${i}`, user_id: 'u', merchant: d.pick(['Zomato', 'Netflix', 'Auto, "shared"', '=SUM(A1)', 'चाय']), amount: d.money(5000),
      currency: 'INR', spent_on: on, category: d.pick(['Food', 'Bills', 'Other', 'Entertainment']), payment_method: paid(),
      for_work: d.chance(0.2), excluded: d.chance(0.1), posted_on: null, message_id: null, notes: d.chance(0.2) ? 'two\nlines' : null, created_at: noon(on),
    };
  });
  const subs = d.some(5, (i): Subscription => {
    const starts = around(60, 60);
    const status = d.pick(['active', 'active', 'active', 'paused', 'cancelled'] as const);
    return {
      id: `s${i}`, name: d.pick(['Netflix', 'Rent', 'Gym']), amount: d.money(9000), currency: 'INR', billing_cycle: d.pick(CYCLES), category: 'Bills',
      next_renewal: starts, anchor_day: Number(starts.slice(8)), status, ended_on: status === 'active' ? null : around(40, 0),
      last_on: d.chance(0.2) ? around(30, 200) : null, created_at: noon(around(200, 0)), payment_method: paid(),
    };
  });
  // Two changes can fall on one day, when someone corrects a typing mistake.
  const changes = subs.flatMap((s, i) => {
    const on = around(90, 0);
    return d.some(2, (n): PriceChange => ({
      id: `c${i}${n}`, subscription_id: s.id, old_amount: d.money(9000), new_amount: s.amount, currency: 'INR', changed_at: `${on}T0${9 - n}:00:00Z`,
      ...(d.chance(0.5) && { old_method: paid(), old_status: d.pick(['active', 'active', 'paused'] as const) }),
      ...(d.chance(0.2) && { old_cycle: d.pick(CYCLES), old_renewal: around(60, 60) }),
    }));
  });
  const loans = d.some(5, (i): Loan => {
    const given = around(90, 0);
    const amount = d.money(8000);
    return {
      id: `l${i}`, person: d.pick(PEOPLE), direction: d.pick(['lent', 'borrowed'] as const), amount, currency: 'INR', given_on: given,
      due_on: d.chance(0.6) ? around(30, 40) : null, note: null, closed_on: d.chance(0.1) ? today : null, payment_method: paid(), created_at: noon(given),
      repayments: d.chance(0.4) ? [{ id: `r${i}`, amount: Math.round(amount * 50) / 100, paid_on: today, payment_method: paid(), created_at: noon(today) }] : [],
    };
  });
  const incomes = d.some(3, (i): Income => {
    const on = around(90, 30);
    return {
      id: `i${i}`, name: 'Salary', amount: d.money(60_000), currency: 'INR', starts_on: on, repeats: d.pick(['once', ...CYCLES] as const),
      ended_on: d.chance(0.2) ? around(30, 30) : null, sure: d.chance(0.8), excluded: false, payment_method: paid(), created_at: noon(on),
    };
  });
  const transfers = d.some(3, (i): Transfer => {
    const on = around(60, 0);
    return { id: `t${i}`, from_method: paid(), to_method: paid(), amount: d.money(4000), currency: 'INR', moved_on: on, created_at: noon(on) };
  });
  return { today, methods, expenses, subs, loans, incomes, transfers, changes, convert: same };
}

/** Runs a check on every life, and says which one broke it. */
function everyLife(check: (life: ReturnType<typeof live>, d: Dice) => void): void {
  for (let i = 0; i < LIVES; i += 1) {
    const d = dice(SEED * 1_000_003 + i);
    try {
      check(live(d), d);
    } catch (e) {
      throw new Error(`Life ${i} of seed ${SEED}: ${(e as Error).message}`, { cause: e });
    }
  }
}
const near = (a: number, b: number, what: string): void => {
  if (!(Math.abs(a - b) < 0.02)) throw new Error(`${what}: ${a} is not ${b}`);
};
const ok = (truth: boolean, what: string): void => {
  if (!truth) throw new Error(what);
};

describe(`${LIVES} made-up lives`, { timeout: 600_000 }, () => {
  it('never lose a day', () => everyLife(({ today }, d) => {
    const n = d.upTo(2000) - 1000;
    const other = shiftISODate(today, n);
    ok(daysUntilISO(other, parseISODate(today)!) === n, `${today} and ${n} days`);
    ok(addDaysISO(parseISODate(other)!, -n) === today, `back from ${other}`);
  }));

  it('renew on their own day of the month, for ever', () => everyLife(({ today }, d) => {
    const cycle = d.pick(CYCLES);
    const day = Number(today.slice(8));
    let on = today;
    for (let i = 0; i < 14; i += 1) {
      const next = advanceRenewal(on, cycle, day);
      ok(next > on && retreatRenewal(next, cycle, day) === on, `${cycle} from ${on} to ${next}`);
      if (cycle !== 'weekly') ok(next.slice(8) === [String(day).padStart(2, '0'), lastDay(monthOf(next)).slice(8)].sort()[0], `${next} is not the ${day}th`);
      ok(currentRenewal(today, cycle, next, day) === next, `caught up to ${next}`);
      on = next;
    }
  }));

  it('have wallets that change by exactly what was written down', () => everyLife((life, d) => {
    const before = pockets(life.methods, life);
    const total = (all: typeof before): number => all.reduce((n, p) => n + (p.now ?? 0) * (isCredit(p.method) ? -1 : 1), 0);
    const [from, to] = [d.pick(life.methods), d.pick(life.methods)];
    const amount = d.money(3000);
    const at = new Date(parseISODate(life.today)!.getTime() + 20 * 3_600_000).toISOString();
    const transfer: Transfer = { id: 'new', from_method: from.label, to_method: to.label, amount, currency: 'INR', moved_on: life.today, created_at: at };
    near(total(pockets(life.methods, { ...life, transfers: [...life.transfers, transfer] })), total(before), 'moving money made some');
    const spend: Expense = {
      id: 'new', user_id: 'u', merchant: 'x', amount, currency: 'INR', spent_on: life.today, category: 'Other', payment_method: from.label,
      for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: at,
    };
    near(total(pockets(life.methods, { ...life, expenses: [...life.expenses, spend] })), total(before) - amount, 'spending');
    near(worth(before).have, before.filter((p) => holdsMoney(p.method)).reduce((n, p) => n + (p.now ?? 0), 0), 'own money');
  }));

  it('pay once for something written down twice', () => everyLife((life) => {
    const total = (written: Expense[]): number =>
      pockets(life.methods, { ...life, expenses: written }).reduce((n, p) => n + (p.now ?? 0) * (isCredit(p.method) ? -1 : 1), 0);
    // Only spends the app worked out for itself, each one written down by hand as well.
    const worked = buildEntries({ ...life, expenses: [] });
    const byHand = worked.map((e, i): Expense => ({
      id: `h${i}`, user_id: 'u', merchant: e.name, amount: e.amount, currency: 'INR', spent_on: e.on, category: 'Bills', payment_method: e.method,
      for_work: false, excluded: false, posted_on: null, message_id: null, notes: null, created_at: new Date(parseISODate(e.on)!.getTime() + 43_200_000).toISOString(),
    }));
    ok(buildEntries({ ...life, expenses: byHand }).length === worked.length, 'a payment counted twice');
    near(total(byHand), total([]), 'the wallet paid twice');
  }));

  it('have card bills that add up to what is owed', () => everyLife((life) => {
    const card = pockets(life.methods, life).find((p) => isCredit(p.method))!;
    const bills = card.bills.filter((b) => b.status !== 'later');
    near(bills.reduce((n, b) => n + b.left, 0), Math.max(0, card.now!), 'bills');
    ok(card.bills.every((b) => b.left >= 0 && b.paid >= 0 && (b.due === null || b.due > b.closes!)), 'a bill is due before it is made');
    const days = card.bills.map((b) => b.closes ?? '');
    ok(new Set(days).size === days.length && [...days].sort().join() === days.join(), `bills out of order: ${days}`);
  }));

  it('are told the truth about what is free to spend', () => everyLife((life, d) => {
    const until = shiftISODate(life.today, 30);
    const all = pockets(life.methods, life);
    const moves = nextMoves({ ...life, entries: buildEntries(life), pockets: all, until });
    const food = { perDay: d.chance(0.5) ? d.money(500) : 0, today: d.chance(0.3) ? d.money(500) : 0 };
    const ahead = lookAhead({ have: worth(all).have, food, moves, today: life.today, until });
    const at = ahead.line.find((l) => l.on === ahead.tightest.on)!;
    near(at.sure, ahead.free, `free on ${ahead.tightest.on}`);
    // Nothing before the money comes, or on the day of a payment, may be lower.
    const pays = new Set(ahead.days.filter((x) => x.moves.some((m) => m.amount < 0)).map((x) => x.on));
    for (const day of ahead.line) {
      if (day.on < (ahead.payday ?? '9999') || pays.has(day.on)) ok(day.sure >= ahead.free - 0.02, `${day.on} has less than is free`);
    }
    ok(ahead.line.length === 31 && ahead.perDay >= 0, 'days');
  }));

  it('have months that add up, however they are cut', () => everyLife((life) => {
    const entries = buildEntries(life);
    ok(new Set(entries.map((e) => e.id)).size === entries.length, 'the same payment twice');
    ok(entries.every((e) => e.on <= life.today && Number.isFinite(e.amount)), 'a payment from the future');
    for (const key of ['category', 'method', 'on'] as const) near(sum(groupBy(entries, (e) => e[key])), sum(entries), key);
    const months = monthsEnding(monthOf(life.today), 24);
    near(sum(monthTotals(entries, months)), sum(entries), 'months');
    const f = monthFlow({ ...life, entries });
    near(f.left, f.income + f.gotBack + f.borrowed - f.spent - f.due - f.lent - f.paidBack, 'left');
  }));

  it('keep their past when a subscription is changed today', () => everyLife((life, d) => {
    const sub = life.subs[0];
    // What happens on the day it is added puts that day right, and is no part of its past.
    if (!sub || dayOf(sub.created_at!) >= (sub.ended_on ?? life.today)) return;
    const next: Subscription = {
      ...sub, amount: d.money(9000), payment_method: d.pick(life.methods).label, billing_cycle: d.pick(CYCLES), next_renewal: shiftISODate(life.today, d.upTo(40)),
      ...(sub.status === 'active' ? { status: 'paused', ended_on: life.today } : { status: 'active', ended_on: null }),
    };
    if (next.billing_cycle === sub.billing_cycle) next.next_renewal = sub.next_renewal;
    else next.anchor_day = null;
    const log: PriceChange[] = [
      ...life.changes,
      // The day it was stopped was written down too.
      ...(sub.ended_on ? [{ id: 'stop', old_status: 'active', at: sub.ended_on }] : []).map(({ at, ...c }) => ({
        ...c, subscription_id: sub.id, old_amount: sub.amount, new_amount: sub.amount, currency: 'INR', old_method: sub.payment_method, changed_at: `${at}T10:00:00Z`,
      })),
      {
        id: 'now', subscription_id: sub.id, old_amount: sub.amount, new_amount: next.amount, currency: 'INR', old_method: sub.payment_method, old_status: sub.status,
        ...(next.billing_cycle !== sub.billing_cycle && { old_cycle: sub.billing_cycle, old_renewal: sub.next_renewal }), changed_at: `${life.today}T12:00:00Z`,
      },
    ];
    // Changes made after it stopped, or once it was over, say nothing about its payments.
    const changes = log.filter((c) => c.id === 'now' || c.id === 'stop' || !sub.ended_on || dayOf(c.changed_at) < sub.ended_on);
    const past = (s: Subscription, list: PriceChange[]): string =>
      JSON.stringify(chargesOf(s, list, life.today).filter((c) => c.on < life.today));
    const before = past({ ...sub, anchor_day: null }, changes.filter((c) => c.id !== 'now' && c.id !== 'stop'));
    const after = past({ ...next, anchor_day: null }, changes);
    ok(before === after, `${before} became ${after}`);
  }));

  it('settle debts to the paisa', () => everyLife((life, d) => {
    const own = life.loans.filter((l) => l.direction === 'lent');
    const owed = own.reduce((n, l) => n + owedOn(l), 0);
    near(openDebts(life.loans, 'lent', life.today, same).reduce((n, x) => n + x.amount, 0), owed, 'debts');
    const amount = d.money(12_000);
    const parts = splitRepayment(own, amount);
    near(parts.reduce((n, p) => n + p.amount, 0), Math.min(amount, owed), 'split');
    const after = own.map((l) => ({ ...l, repayments: [...l.repayments, ...parts.filter((p) => p.loan_id === l.id).map((p) => ({ id: 'n', amount: p.amount, paid_on: life.today, payment_method: null, created_at: '' }))] }));
    near(after.reduce((n, l) => n + owedOn(l), 0), Math.max(0, owed - amount), 'still owed');
  }));

  it('are understood when they type a spend', () => everyLife(({ methods, today }, d) => {
    const whole = 1 + d.upTo(99_999);
    const amount = d.chance(0.3) ? whole + 0.5 : whole;
    const number = d.chance(0.4) ? amount.toLocaleString('en-IN', { minimumFractionDigits: d.chance(0.5) && amount % 1 ? 2 : 0 }) : String(amount);
    const money = d.pick([`${number}`, `₹${number}`, `₹ ${number}`, `rs ${number}`, `Rs.${number}`, `${number} rs`, `${number}/-`]);
    const thing = d.pick(['Lunch', 'auto', 'Medicine', 'zomato', 'Milk']);
    const [how, method] = d.pick([['cash', 'Cash'], ['gpay', 'GPay'], ['sbi', 'SBI'], ['', null], ['axis card', 'Axis card']] as const);
    const [when, back] = d.pick([['', 0], ['yesterday', 1], ['today', 0]] as const);
    const line = d.pick([[thing, money, how, when], [money, thing, how, when], [when, thing, money, how], ['paid', money, 'for', thing, how && `by ${how}`]])
      .filter(Boolean).join(' ');
    const draft = readLine(line, today, methods)!;
    const wanted = { kind: 'spent', amount, method, on: shiftISODate(today, line.includes('yesterday') ? -back : 0), name: thing.toLowerCase() };
    const got = { kind: draft.kind, amount: draft.amount, method: draft.method, on: draft.on, name: draft.name.toLowerCase() };
    ok(JSON.stringify(got) === JSON.stringify(wanted), `"${line}" became ${JSON.stringify(got)}`);
  }));

  it('can type or photograph nonsense without breaking anything', () => everyLife(({ methods, today }, d) => {
    const bits = ['₹', '1,2,3', '31/02/2026', '99999999999', '.', '-5', 'to', 'from', 'HDFC', 'k', '0', '31st', 'feb 30', '(', '[', '\\', '*', 'नमस्ते', '🍕', 'lent', 'to me', 'due', 'Rs.', '12:30', '%', 'back', '1.5k', 'atm'];
    const text = d.some(9, () => d.pick(bits)).join(d.pick([' ', '', '\n']));
    for (const draft of [readLine(text, today, methods), readScreenshot([text], today, methods)]) {
      if (!draft) continue;
      ok(draft.amount === null || (Number.isFinite(draft.amount) && draft.amount >= 0), `"${text}" is ${draft.amount}`);
      ok(shiftISODate(draft.on, 0) === draft.on && (!draft.due || shiftISODate(draft.due, 0) === draft.due), `"${text}" is on ${draft.on}`);
    }
  }));

  it('get every row back in a spreadsheet', () => everyLife((life) => {
    const csv = toCSV({ ...life, pockets: pockets(life.methods, life), currency: 'INR' });
    const rows = csv.slice(1).split('\r\n').slice(0, -1).map((r) => r.match(/"(?:[^"]|"")*"/g) ?? []);
    const back = life.loans.reduce((n, l) => n + l.repayments.length, 0);
    const held = life.methods.filter((m) => m.balance !== null).length;
    ok(rows.length === 1 + life.subs.length + life.expenses.length + life.incomes.length + life.loans.length + back + life.transfers.length + held, 'rows');
    ok(rows.every((r) => r.length === rows[0].length && !r.some((c) => /^"[=+@]/.test(c))), 'columns');
  }));
});
