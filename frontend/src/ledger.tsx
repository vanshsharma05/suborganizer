/**
 * Everything the signed-in person has written down, for every screen.
 *
 * It opens from the copy on the phone, then refreshes from the server. Changes
 * go to the server first and appear only once saved, so a payment on screen is
 * a payment that exists.
 */

import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { AppState } from 'react-native';
import * as api from './api';
import { useAuth } from './auth-context';
import { billDay, lastMade } from './cards';
import { anchorDayOf } from './cycles';
import { convertToPrimary, fmtMoney, useExchangeRate } from './currency';
import { dayOf, shiftISODate, todayISO } from './dates';
import { buildEntries, firstDay, monthOf, shiftMonth, type Entry } from './month';
import { splitRepayment, type Debt } from './loans';
import { methodLabel, newMethod, STARTER_METHODS, type MethodKind, type MethodPatch, type PaymentMethod } from './payment-methods';
import { EMPTY_LEDGER, readSnapshot, writeSnapshot, type LedgerData } from './snapshot';
import { describeError } from './supabase';
import { ownOnly, pockets as countPockets, type Pocket } from './wallet';

/** Months loaded, this one included: a full year and one to compare with. */
const MONTHS_LOADED = 13;

/** Coming back to the app after this long fetches again. */
const FRESH_FOR_MS = 60_000;

const HOLDING_METHODS: PaymentMethod[] = STARTER_METHODS.map((m) => newMethod(m.label, m.kind));

type LedgerValue = LedgerData & {
  /** Every payment that counts, newest first, in the person's own currency. */
  entries: Entry[];
  /** Payments their owner left out of the totals, or made with others' money. */
  leftOut: Entry[];
  /** Income that is the person's own and sure to come. */
  earnings: api.Income[];
  /** What is in each place, and what is owed on each card. */
  pockets: Pocket[];
  /** False only until the first data arrives, from the phone or the server. */
  ready: boolean;
  /** Why the numbers may be out of date, or null. */
  error: string | null;
  today: string;
  currency: string;
  convert: (amount: number, from: string | undefined) => number;
  /** An exact amount, paise included. */
  money: (amount: number) => string;
  /** An average or an estimate, where paise would only pretend to be exact. */
  about: (amount: number) => string;
  refresh: () => Promise<void>;

  /** Gives back the id, so a second try can change it instead of adding another. */
  saveExpense: (id: string | null, input: api.ExpenseInput) => Promise<string>;
  removeExpense: (id: string) => Promise<void>;
  saveSub: (id: string | null, input: api.SubscriptionInput) => Promise<void>;
  removeSub: (id: string) => Promise<void>;
  setSubStatus: (id: string, status: api.Subscription['status']) => Promise<void>;
  keepSub: (sub: api.Subscription) => Promise<void>;
  snoozeSub: (id: string, days: number) => Promise<void>;
  saveBudget: (category: string, amount: number) => Promise<void>;
  removeBudget: (category: string) => Promise<void>;
  addMethod: (label: string, kind: MethodKind) => Promise<PaymentMethod>;
  removeMethod: (id: string) => Promise<void>;
  changeMethod: (id: string, patch: MethodPatch) => Promise<void>;
  moveMoney: (input: api.TransferInput) => Promise<void>;
  undoMove: (id: string) => Promise<void>;
  /** Puts one thing back as it was before its last change or deletion. */
  putBack: (item: api.HistoryItem, id: string) => Promise<void>;
  /** The same, for one change picked from the list of them. */
  undoChange: (id: number) => Promise<void>;
  saveLoan: (id: string | null, input: api.LoanInput) => Promise<void>;
  /** Everyone's share of one bill, all together. */
  saveLoans: (inputs: readonly api.LoanInput[]) => Promise<void>;
  removeLoan: (id: string) => Promise<void>;
  /** Stops expecting these to be paid back, or expects them again. */
  giveUpOn: (loans: readonly api.Loan[], on: string | null) => Promise<void>;
  /** Money given back in one currency, spread over that person's loans, the earliest due first. */
  settle: (debt: Debt, repayment: api.RepaymentInput, currency: string) => Promise<void>;
  undoRepayment: (id: string) => Promise<void>;
  saveIncome: (id: string | null, input: api.IncomeInput) => Promise<void>;
  /** Keeps what has already come, and uses the new details from `from` on. */
  changeIncomeFrom: (id: string, from: string, input: api.IncomeInput) => Promise<void>;
  removeIncome: (id: string) => Promise<void>;
  /** What is in each place is typed in the person's own currency, so it changes with it. */
  switchCurrency: (next: string) => Promise<void>;
};

const Ctx = createContext<LedgerValue | null>(null);

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * The first day to load spending from: a year and a bit back, or the day of the
 * oldest amount in the wallet, which counts everything written down after it.
 */
function startOf(methods: readonly PaymentMethod[]): string {
  const year = firstDay(shiftMonth(monthOf(todayISO()), 1 - MONTHS_LOADED));
  return methods.map((m) => (m.balance_at ? dayOf(m.balance_at) : year)).reduce((a, b) => (a < b ? a : b), year);
}

async function loadMethods(): Promise<PaymentMethod[]> {
  const saved = await api.listPaymentMethods();
  if (saved.length > 0) return saved;
  await api.addPaymentMethods(STARTER_METHODS);
  return api.listPaymentMethods();
}

export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const { user, changeCurrency } = useAuth();
  const rate = useExchangeRate();
  const userId = user?.id ?? null;
  const currency = (user?.primary_currency ?? 'INR').toUpperCase();

  const [data, setData] = useState<LedgerData>(EMPTY_LEDGER);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(todayISO);

  /** Whose data is on screen. A slow answer for someone else is thrown away. */
  const owner = useRef<string | null>(null);
  /** Counts saves, so a list fetched before one never replaces it. */
  const saves = useRef(0);
  const loadedAt = useRef(0);
  const loading = useRef<Promise<void> | null>(null);
  const latest = useRef(data);
  latest.current = data;

  const load = useCallback(async (): Promise<void> => {
    const who = owner.current;
    if (!who) return;

    let since = startOf(latest.current.methods);
    let before: number;
    let answers;
    let short: boolean;
    do {
      before = saves.current;
      answers = await Promise.allSettled([
        api.listSubscriptions(), api.listPriceChanges(), api.listExpenses(since),
        api.listBudgets(), loadMethods(), api.listLoans(), api.listIncomes(), api.listTransfers(since),
      ]);
      if (owner.current !== who) return;
      const needed = startOf(answers[4].status === 'fulfilled' ? answers[4].value : []);
      short = needed < since;
      if (short) since = needed;
    } while (before !== saves.current || short);

    const [subs, changes, expenses, budgets, methods, loans, incomes, transfers] = answers;
    // Whatever failed keeps what it had, so one bad answer cannot blank the rest.
    setData((had) => ({
      subs: subs.status === 'fulfilled' ? subs.value : had.subs,
      changes: changes.status === 'fulfilled' ? changes.value : had.changes,
      expenses: expenses.status === 'fulfilled' ? expenses.value : had.expenses,
      budgets: budgets.status === 'fulfilled' ? budgets.value : had.budgets,
      methods: methods.status === 'fulfilled' ? methods.value : had.methods,
      loans: loans.status === 'fulfilled' ? loans.value : had.loans,
      incomes: incomes.status === 'fulfilled' ? incomes.value : had.incomes,
      transfers: transfers.status === 'fulfilled' ? transfers.value : had.transfers,
    }));
    const failure = answers.find((a) => a.status === 'rejected');
    setError(failure ? describeError(failure.reason, 'Could not load the latest numbers.') : null);
    if (!failure) loadedAt.current = Date.now();
    setReady(true);
  }, []);

  /** Several screens may ask at once; they share one request. */
  const refresh = useCallback((): Promise<void> => {
    loading.current ??= load().finally(() => {
      loading.current = null;
    });
    return loading.current;
  }, [load]);

  useEffect(() => {
    owner.current = userId;
    loading.current = null;
    loadedAt.current = 0;
    setData(EMPTY_LEDGER);
    setError(null);
    setReady(false);
    if (!userId) return;

    void readSnapshot(userId).then((saved) => {
      if (!saved || owner.current !== userId || loadedAt.current > 0) return;
      setData(saved);
      setReady(true);
    });
    void refresh();
  }, [userId, refresh]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setToday(todayISO());
      if (Date.now() - loadedAt.current > FRESH_FOR_MS) void refresh();
    });
    return () => listener.remove();
  }, [refresh]);

  useEffect(() => {
    if (!userId || !ready || data === EMPTY_LEDGER) return;
    const timer = setTimeout(() => void writeSnapshot(userId, data), 800);
    return () => clearTimeout(timer);
  }, [userId, ready, data]);

  const convert = useCallback(
    (amount: number, from: string | undefined) => {
      const own = convertToPrimary(amount, from, currency, rate);
      // A rate is only roughly right, so paise after a conversion mean nothing.
      return own === amount || currency !== 'INR' ? own : Math.round(own);
    },
    [currency, rate],
  );
  const money = useCallback((amount: number) => fmtMoney(amount, currency), [currency]);
  const about = useCallback((amount: number) => fmtMoney(currency === 'INR' ? Math.round(amount) : amount, currency), [currency]);

  const { all, entries, leftOut, earnings } = useMemo(() => {
    const notMine = new Set(data.methods.filter((m) => m.kind === 'held').map((m) => m.label));
    const all = buildEntries({ ...data, notMine, today, convert });
    return {
      all,
      entries: all.filter((e) => e.counted),
      leftOut: all.filter((e) => !e.counted),
      earnings: ownOnly(data.incomes.filter((i) => i.sure && !i.excluded), data.methods),
    };
  }, [data, today, convert]);

  const actions = useMemo(() => {
    /** Whether anything written down names this method. */
    const used = (label: string): boolean => {
      const { expenses, subs, incomes, loans, transfers } = latest.current;
      return [...expenses, ...subs, ...incomes, ...loans, ...loans.flatMap((l) => l.repayments)]
        .some((x) => methodLabel(x.payment_method) === label)
        || transfers.some((t) => t.from_method === label || t.to_method === label);
    };
    const change = (patch: (had: LedgerData) => Partial<LedgerData>): void => {
      saves.current += 1;
      setData((had) => ({ ...had, ...patch(had) }));
    };
    const putSub = (sub: api.Subscription): void =>
      change((had) => ({
        subs: [...had.subs.filter((s) => s.id !== sub.id), sub]
          .sort((a, b) => (a.next_renewal < b.next_renewal ? -1 : 1)),
      }));
    /** With what the server wrote down about it, or its past payments would change for a moment. */
    const putChanged = async (sub: api.Subscription): Promise<void> => {
      const changes = await api.listPriceChanges().catch(() => null);
      putSub(sub);
      if (changes) change(() => ({ changes }));
    };

    const putLoans = (...saved: api.Loan[]): void =>
      change((had) => ({
        loans: [...saved, ...had.loans.filter((l) => !saved.some((x) => x.id === l.id))]
          .sort((a, b) => b.given_on.localeCompare(a.given_on)),
      }));
    const putIncomes = (...saved: api.Income[]): void =>
      change((had) => ({
        incomes: [...saved, ...had.incomes.filter((i) => !saved.some((x) => x.id === i.id))]
          .sort((a, b) => b.starts_on.localeCompare(a.starts_on)),
      }));
    /** Anything may have come back, so everything is read again. */
    const reload = (): Promise<void> => {
      saves.current += 1;
      return load();
    };
    /** At once, so a second amount given back is taken off what is now left. */
    const changeLoans = (next: (loan: api.Loan) => api.Loan): void => {
      const loans = latest.current.loans.map(next);
      latest.current = { ...latest.current, loans };
      change((had) => ({ loans: had.loans.map(next) }));
    };
    const readMethods = async (): Promise<void> => {
      const methods = await api.listPaymentMethods();
      change(() => ({ methods }));
    };

    return {
      async saveExpense(id: string | null, input: api.ExpenseInput) {
        const saved = id ? await api.updateExpense(id, input) : await api.createExpense(input);
        change((had) => ({
          expenses: [saved, ...had.expenses.filter((e) => e.id !== saved.id)]
            .sort((a, b) => (a.spent_on < b.spent_on ? 1 : a.spent_on > b.spent_on ? -1 : 0)),
        }));
        return saved.id;
      },
      async removeExpense(id: string) {
        await api.deleteExpense(id);
        change((had) => ({ expenses: had.expenses.filter((e) => e.id !== id) }));
      },
      async saveSub(id: string | null, input: api.SubscriptionInput) {
        if (!id) return putSub(await api.createSubscription(input));
        await putChanged(await api.updateSubscription(id, input));
      },
      async removeSub(id: string) {
        await api.deleteSubscription(id);
        change((had) => ({ subs: had.subs.filter((s) => s.id !== id) }));
      },
      async setSubStatus(id: string, status: api.Subscription['status']) {
        await putChanged(await api.setSubscriptionStatus(id, status));
      },
      async keepSub(sub: api.Subscription) {
        putSub(await api.keepSubscription(sub));
      },
      async snoozeSub(id: string, days: number) {
        putSub(await api.snoozeSubscription(id, days));
      },
      async saveBudget(category: string, amount: number) {
        await api.setBudget({ category, amount, currency });
        const budgets = await api.listBudgets();
        change(() => ({ budgets }));
      },
      async removeBudget(category: string) {
        await api.deleteBudget(category);
        const budgets = await api.listBudgets();
        change(() => ({ budgets }));
      },
      async addMethod(label: string, kind: MethodKind) {
        await api.addPaymentMethods([{ label, kind }]);
        const methods = await api.listPaymentMethods();
        const made = methods.find((m) => m.label === label);
        if (!made) throw new Error('Could not save that.');
        // A real bank replaces the plain "Bank" everyone starts with.
        const spare = kind === 'bank' && methods.find((m) => m.label === 'Bank' && m.id !== made.id && m.balance === null);
        if (spare && !used(spare.label)) await api.deletePaymentMethod(spare.id).catch(() => {});
        change(() => ({ methods: spare && !used(spare.label) ? methods.filter((m) => m !== spare) : methods }));
        return made;
      },
      async removeMethod(id: string) {
        await api.deletePaymentMethod(id);
        // Read again: whatever paid from it no longer does.
        await readMethods();
      },
      async changeMethod(id: string, patch: MethodPatch) {
        await api.updatePaymentMethod(id, patch);
        await readMethods();
      },
      async moveMoney(input: api.TransferInput) {
        const saved = await api.createTransfer(input);
        change((had) => ({
          transfers: [saved, ...had.transfers.filter((t) => t.id !== saved.id)].sort((a, b) => b.moved_on.localeCompare(a.moved_on)),
        }));
      },
      async undoMove(id: string) {
        await api.deleteTransfer(id);
        change((had) => ({ transfers: had.transfers.filter((t) => t.id !== id) }));
      },
      async putBack(item: api.HistoryItem, id: string) {
        await api.undoLast(item, id);
        await reload();
      },
      async undoChange(id: number) {
        await api.undoChange(id);
        await reload();
      },
      async saveLoan(id: string | null, input: api.LoanInput) {
        putLoans(id ? await api.updateLoan(id, input) : await api.createLoan(input));
      },
      async saveLoans(inputs: readonly api.LoanInput[]) {
        putLoans(...await api.createLoans(inputs));
      },
      async giveUpOn(loans: readonly api.Loan[], on: string | null) {
        putLoans(...await api.closeLoans(loans.map((l) => l.id), on));
      },
      async removeLoan(id: string) {
        await api.deleteLoan(id);
        change((had) => ({ loans: had.loans.filter((l) => l.id !== id) }));
      },
      async settle(debt: Debt, { amount, ...rest }: api.RepaymentInput, unit: string) {
        // The latest ones, in case part of it was paid back a moment ago.
        const loans = latest.current.loans.filter((l) => debt.loans.some((d) => d.id === l.id));
        const worth = (loan: api.Loan): number => convertToPrimary(1, loan.currency, unit, rate);
        const made = await api.addRepayments(splitRepayment(loans, amount, worth).map((part) => ({ ...rest, ...part })));
        changeLoans((l) => ({ ...l, repayments: [...l.repayments, ...made.filter((r) => r.loan_id === l.id)] }));
      },
      async undoRepayment(id: string) {
        await api.deleteRepayment(id);
        changeLoans((l) => ({ ...l, repayments: l.repayments.filter((r) => r.id !== id) }));
      },
      async saveIncome(id: string | null, input: api.IncomeInput) {
        putIncomes(id ? await api.updateIncome(id, input) : await api.createIncome(input));
      },
      async changeIncomeFrom(id: string, from: string, input: api.IncomeInput) {
        const next = await api.createIncome({ ...input, starts_on: from, anchor_day: input.anchor_day ?? anchorDayOf(input.starts_on) });
        try {
          // Ends now rather than on `from`, so today's is kept and none comes twice.
          putIncomes(next, await api.updateIncome(id, { ended_on: shiftISODate(todayISO(), 1) }));
        } catch (e) {
          await api.deleteIncome(next.id).catch(() => putIncomes(next));
          throw e;
        }
      },
      async removeIncome(id: string) {
        await api.deleteIncome(id);
        change((had) => ({ incomes: had.incomes.filter((i) => i.id !== id) }));
      },
      async switchCurrency(next: string) {
        const now = todayISO();
        const into = (n: number | null): number | null => (n === null ? null : round(convertToPrimary(n, currency, next, rate)));
        const kept = countPockets(latest.current.methods, { ...latest.current, today: now, convert });
        const save = (figure: (n: number | null) => number | null) => Promise.all(kept.map((p) => {
          const { id, balance, credit_limit, billed, min_due, cost } = p.method;
          const amount = p.now ?? balance;
          if (amount === null) return credit_limit === null ? null : api.updatePaymentMethod(id, { credit_limit: figure(credit_limit) });
          // Saving an amount counts it from this moment, so the bill has to be today's as well.
          const made = lastMade(p.bills, now);
          const last = billDay(p.method) === null ? { left: billed, min: min_due } : made ?? { left: 0, min: null };
          return api.updatePaymentMethod(id, {
            balance: figure(amount), credit_limit: figure(credit_limit), cost: figure(p.put ?? cost),
            billed: figure(last.left), min_due: figure(last.min),
          });
        }));
        try {
          await save(into);
          await changeCurrency(next);
        } catch (e) {
          await save((n) => n).catch(() => {});
          throw e;
        } finally {
          await readMethods().catch(() => {});
        }
      },
    };
  }, [currency, rate, convert, load, changeCurrency]);

  const methods = data.methods.length > 0 ? data.methods : HOLDING_METHODS;
  const pockets = useMemo(
    () => countPockets(methods, { ...data, entries: all, today, convert }),
    [methods, data, all, today, convert],
  );

  const value = useMemo<LedgerValue>(
    () => ({
      ...data,
      methods, entries, leftOut, earnings, pockets, ready, error, today, currency, convert, money, about, refresh, ...actions,
    }),
    [data, methods, entries, leftOut, earnings, pockets, ready, error, today, currency, convert, money, about, refresh, actions],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLedger(): LedgerValue {
  const value = useContext(Ctx);
  if (!value) throw new Error('useLedger must be used within LedgerProvider');
  return value;
}
