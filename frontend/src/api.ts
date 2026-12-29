import { randomUUID } from 'expo-crypto';
import { greetingName } from './apple';
import { storedNamesFor, type CategoryId } from './categories';
import { anchorDayOf, currentRenewal } from './cycles';
import type { Database } from './database.types';
import { addDaysISO, shiftISODate, todayISO } from './dates';
import { SUBSCRIPTION_ID } from './entitlements';
import type { MethodKind, MethodPatch, PaymentMethod } from './payment-methods';
import { once } from './once';
import { describeError, supabase } from './supabase';

/** What the table itself accepts, as opposed to what callers hand us. */
type SubRow = Database['public']['Tables']['subscriptions']['Row'];
type SubInsert = Database['public']['Tables']['subscriptions']['Insert'];
type SubUpdate = Database['public']['Tables']['subscriptions']['Update'];

export type Subscription = {
  id: string;
  name: string;
  amount: number;
  currency?: string; // 'INR' | 'USD' | 'EUR' etc.
  billing_cycle: 'monthly' | 'yearly' | 'weekly';
  category: string;
  next_renewal: string;
  domain?: string | null;
  brand_color?: string | null;
  notes?: string | null;
  status: 'active' | 'paused' | 'cancelled';
  reminder_days_before?: number;
  snoozed_until?: string | null;
  /** Started as a free trial. Whether it still *is* one comes from src/trials.ts. */
  is_trial?: boolean;
  trial_ends?: string | null;
  /**
   * The day of the month the merchant bills on, when it is known.
   *
   * Not derivable from `next_renewal`: a subscription billed on the 31st is
   * stored as 28 February for one month a year, and stepping from that date
   * loses the 31st permanently. Absent on rows written before the column
   * existed, and on any database where the migration has not been run — every
   * caller falls back to the day in `next_renewal`, which is the old behaviour.
   */
  anchor_day?: number | null;
  /** The day of the last instalment. Null when it goes on until cancelled. */
  last_on?: string | null;
  /** The name of a saved payment method. See payment-methods.ts. */
  payment_method?: string | null;
  /** The day it stopped being active. Written by the database, never by us. */
  ended_on?: string | null;
  /** Paid for work, so it belongs in a claim. */
  for_work?: boolean;
  created_at?: string;
};

/** One logged change of price, or of how it is paid. Written by a trigger, never by us. */
export type PriceChange = {
  id: string;
  subscription_id: string;
  old_amount: number;
  new_amount: number;
  /**
   * What `old_amount` was denominated in.
   *
   * Absent on rows written before the column existed, where it is genuinely
   * unknown; readers treat that as "same as `currency`". When it differs from
   * `currency`, the two amounts are not comparable and the row is a currency
   * correction rather than a price change. See price-watch.ts.
   */
  old_currency?: string | null;
  /** The currency `new_amount` is in, and the subscription's currency now. */
  currency: string;
  /** What else was true before. Null when it was not known. */
  old_method?: string | null;
  old_status?: string | null;
  /** Only when how often it is paid was changed. */
  old_cycle?: string | null;
  old_renewal?: string | null;
  changed_at: string;
};

export type User = {
  id: string;
  email: string;
  name: string;
  is_pro: boolean;
  primary_currency?: string;
};

/** Payload accepted when creating or updating a subscription. */
export type SubscriptionInput = Omit<Subscription, 'id' | 'created_at' | 'ended_on'>;

// Numeric columns can arrive as strings from PostgREST depending on precision,
// so coerce once here rather than guarding at every call site.
function toSub(row: SubRow): Subscription {
  return { ...row, amount: Number(row.amount) };
}

/**
 * The signed-in user's id, from the session already on the device.
 *
 * `getUser()` is the obvious call and the wrong one: it always issues
 * `GET /auth/v1/user` over the network, so every write that needed an id paid
 * for a round trip before it could start. Adding a subscription cost two
 * requests, one of which only re-read a value the access token already carries.
 * On mobile data that is a visible pause on the one action the app exists for.
 *
 * `getSession()` reads from storage and refreshes only when the token has
 * expired.
 *
 * This is not a security shortcut. The id is never what protects anything —
 * `subs: insert own` checks `auth.uid() = user_id` inside Postgres against the
 * JWT, so a client that lied here would have its insert rejected. The id is a
 * convenience for filling the column, and the server does not take our word.
 */
async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

// ------------------------------------------------------------------ profile --

export async function fetchProfile(): Promise<User | null> {
  // Session, not getUser: see currentUserId.
  const { data: auth } = await supabase.auth.getSession();
  const account = auth.session?.user;
  if (!account) return null;

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('name, is_pro, primary_currency')
    .eq('id', account.id)
    .single();

  // The row is created by a trigger on signup. If it is somehow missing, fall
  // back to auth metadata rather than blocking the user out of the app.
  if (error && error.code !== 'PGRST116') {
    throw new Error(describeError(error, 'Could not load your profile.'));
  }

  const currency = profile?.primary_currency ?? 'INR';
  // Kept in the session as well, so the app opens in it with no signal.
  if (currency !== (account.user_metadata.primary_currency ?? 'INR')) {
    void supabase.auth.updateUser({ data: { primary_currency: currency } });
  }

  return {
    id: account.id,
    email: account.email ?? '',
    // Not `profile.name ?? localPart`: for anyone who signed in with Apple and
    // chose "Hide My Email", the local part is ten characters of hex, and the
    // signup trigger has already stored it *as* their name. greetingName knows
    // what that looks like. See apple.ts.
    name: greetingName({ storedName: profile?.name, email: account.email }),
    is_pro: profile?.is_pro ?? false,
    primary_currency: currency,
  };
}

/**
 * Sets the name shown in the greeting.
 *
 * Written to the profile row rather than auth metadata because that row is what
 * fetchProfile reads; the metadata is updated alongside it so a fresh session
 * derived from the token alone says the same thing before any request lands.
 */
export async function setDisplayName(name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;

  const id = await currentUserId();
  const { error } = await supabase.from('profiles').update({ name: trimmed }).eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not save that name.'));

  await supabase.auth.updateUser({ data: { full_name: trimmed } });
}

export async function updatePrimaryCurrency(currency: string): Promise<void> {
  const id = await currentUserId();
  const { error } = await supabase
    .from('profiles')
    .update({ primary_currency: currency.toUpperCase() })
    .eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not change your currency.'));
}

/**
 * Deletes the signed-in account and everything hanging off it.
 *
 * Goes through a `security definer` function rather than the client, because
 * removing a row from auth.users needs privileges the anon key does not have —
 * and the alternative, putting a service_role key in the app, would hand every
 * install the ability to delete anybody. The function reads auth.uid() itself,
 * so it can only ever delete its own caller. See supabase/schema.sql.
 *
 * Every table cascades from that row, so there is nothing to tidy up afterwards
 * beyond signing out locally.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_me');
  if (error) throw new Error(describeError(error, 'Could not delete your account.'));
}

/**
 * Hands a purchase token to the server and gets back a deadline.
 *
 * The token is a lookup key and nothing more. Nothing in it is believed: the
 * function asks Google directly what it represents, and the caller's identity
 * comes from the Authorization header rather than anything sent here, which is
 * why one user cannot verify a receipt onto another user's account.
 *
 * Throwing is normal and survivable. Play saying the subscription is live is
 * enough to unlock the app on its own — see purchases.tsx — so a failure here
 * costs the exact expiry date until the next launch, not access.
 */
export async function verifySubscription(
  token: string,
  planId: string | null,
): Promise<{ expiresAt: number | null }> {
  const { data, error } = await supabase.functions.invoke('verify-purchase', {
    body: { platform: 'play', productId: SUBSCRIPTION_ID, planId, token },
  });

  if (error) throw new Error(describeError(error, 'Could not verify your subscription.'));

  const expiry = (data as { expiresAt?: unknown } | null)?.expiresAt;
  // A subscription always has an end date; `null` here means the server granted
  // access that does not expire, which only a human can arrange.
  return { expiresAt: typeof expiry === 'number' ? expiry : null };
}

// -------------------------------------------------------------- long lists --

/** The most rows the server hands back at once. */
const PAGE = 1000;

/**
 * A whole list, read in pages. The server stops at a thousand rows without
 * saying so, and a total missing its oldest payments looks exactly like a
 * correct one. The order must end in `id`, so no page skips or repeats a row.
 */
async function everyPage<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  problem: string,
): Promise<T[]> {
  const all: T[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await read(start, start + PAGE - 1);
    if (error || !data) throw new Error(describeError(error, problem));
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

// ------------------------------------------------------------ subscriptions --
// No user_id filter is needed on reads: the RLS policies in
// supabase/schema.sql scope every row to auth.uid() inside Postgres.

export async function listSubscriptions(): Promise<Subscription[]> {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('*')
    .order('next_renewal', { ascending: true });
  if (error) throw new Error(describeError(error, 'Could not load your subscriptions.'));
  return (data ?? []).map(toSub);
}

async function updateSub(id: string, patch: SubUpdate): Promise<Subscription> {
  const { data, error } = await supabase
    .from('subscriptions')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that subscription.'));
  return toSub(data);
}

export async function createSubscription(input: SubscriptionInput): Promise<Subscription> {
  // user_id must be set explicitly — the INSERT policy checks it matches
  // auth.uid(), and the column has no default.
  const user_id = await currentUserId();

  const body: SubInsert = {
    ...input,
    user_id,
    // The date they picked is the billing day, by definition.
    anchor_day: input.anchor_day ?? anchorDayOf(input.next_renewal),
  };
  const { data, error } = await once<SubRow>({
    table: 'subscriptions', input: body, newId: randomUUID,
    insert: ([id]) => supabase.from('subscriptions').insert({ ...body, id }).select('*').single(),
    read: ([id]) => supabase.from('subscriptions').select('*').eq('id', id).single(),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that subscription.'));
  return toSub(data);
}

export async function updateSubscription(
  id: string,
  input: SubscriptionInput,
): Promise<Subscription> {
  return updateSub(id, input);
}

export async function deleteSubscription(id: string): Promise<void> {
  const { error } = await supabase.from('subscriptions').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that subscription.'));
}

export async function setSubscriptionStatus(
  id: string,
  status: Subscription['status'],
): Promise<Subscription> {
  return updateSub(id, { status });
}

export async function snoozeSubscription(id: string, days: number): Promise<Subscription> {
  return updateSub(id, { snoozed_until: addDaysISO(new Date(), Math.max(1, days)) });
}

/**
 * Quiet about this renewal until it has gone out. The date itself stays, so the
 * payment is still counted as one to come.
 */
export async function keepSubscription(sub: Subscription): Promise<Subscription> {
  const on = currentRenewal(sub.next_renewal, sub.billing_cycle, todayISO(), sub.anchor_day);
  return updateSub(sub.id, { snoozed_until: shiftISODate(on, 1) });
}

// ------------------------------------------------------------ price changes --

/**
 * Changes to what is paid and how, newest first.
 *
 * Rows are inserted by the `subscriptions_log_price_change` trigger, so this
 * catches every edit, whichever version of the app made it.
 */
export async function listPriceChanges(): Promise<PriceChange[]> {
  const rows = await everyPage((from, to) => supabase
    .from('price_changes')
    .select('id, subscription_id, old_amount, new_amount, old_currency, currency, old_method, old_status, old_cycle, old_renewal, changed_at')
    .order('changed_at', { ascending: false })
    .order('id')
    .range(from, to), 'Could not load price changes.');
  return rows.map((r) => ({ ...r, old_amount: Number(r.old_amount), new_amount: Number(r.new_amount) }));
}

// ------------------------------------------------------------------ expenses --

/** One payment, written down by hand. */
export type Expense = {
  id: string;
  user_id: string;
  merchant: string;
  amount: number;
  currency: string;
  /** `YYYY-MM-DD`. */
  spent_on: string;
  category: string;
  payment_method: string | null;
  /** Paid for work, so it belongs in a claim. */
  for_work: boolean;
  /** Moves money but is not counted as spending. */
  excluded: boolean;
  /** The day a bank counted it, when later. Decides which card bill it is on. */
  posted_on: string | null;
  /** The payment number on a screenshot, so it cannot be added twice. */
  message_id: string | null;
  notes: string | null;
  created_at: string;
};

export type ExpenseInput = Omit<Expense, 'id' | 'user_id' | 'created_at'>;

const EXPENSE_COLUMNS =
  'id, user_id, merchant, amount, currency, spent_on, category, payment_method, for_work, excluded, posted_on, message_id, notes, created_at';

function toExpense(row: Expense): Expense {
  return { ...row, amount: Number(row.amount) };
}

/** Every payment since a day, newest first. */
export async function listExpenses(since: string): Promise<Expense[]> {
  const rows = await everyPage<Expense>((from, to) => supabase
    .from('expenses')
    .select(EXPENSE_COLUMNS)
    .gte('spent_on', since)
    .order('spent_on', { ascending: false })
    .order('id')
    .range(from, to), 'Could not load your spending.');
  return rows.map(toExpense);
}

export async function createExpense(input: ExpenseInput): Promise<Expense> {
  const user_id = await currentUserId();
  const { data, error } = await once<Expense>({
    table: 'expenses', input, newId: randomUUID,
    insert: ([id]) => supabase.from('expenses').insert({ ...input, id, user_id }).select(EXPENSE_COLUMNS).single(),
    read: ([id]) => supabase.from('expenses').select(EXPENSE_COLUMNS).eq('id', id).single(),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that payment.'));
  return toExpense(data);
}

export async function updateExpense(id: string, input: ExpenseInput): Promise<Expense> {
  const { data, error } = await supabase
    .from('expenses')
    .update(input)
    .eq('id', id)
    .select(EXPENSE_COLUMNS)
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that payment.'));
  return toExpense(data);
}

export async function deleteExpense(id: string): Promise<void> {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that payment.'));
}

// ------------------------------------------------------------------- budgets --

/** A monthly limit for one category, or for the whole month. See budget.ts. */
export type Budget = { category: string; amount: number; currency: string };

export async function listBudgets(): Promise<Budget[]> {
  const { data, error } = await supabase.from('budgets').select('category, amount, currency');
  if (error) throw new Error(describeError(error, 'Could not load your budgets.'));
  return data.map((b) => ({ ...b, amount: Number(b.amount) }));
}

/** Names this budget may be stored under, including ones from older versions. */
const budgetNames = (category: string): string[] =>
  category === '*' ? ['*'] : storedNamesFor(category as CategoryId);

export async function setBudget({ category, amount, currency }: Budget): Promise<void> {
  const user_id = await currentUserId();
  const { error } = await supabase.from('budgets').upsert(
    { user_id, category, amount, currency, includes_subscriptions: true },
    { onConflict: 'user_id,category' },
  );
  if (error) throw new Error(describeError(error, 'Could not save that budget.'));

  // Saved first, tidied second: a failure between the two leaves an old budget
  // behind rather than none at all.
  const older = budgetNames(category).filter((name) => name !== category);
  if (older.length > 0) await supabase.from('budgets').delete().in('category', older);
}

export async function deleteBudget(category: string): Promise<void> {
  const { error } = await supabase.from('budgets').delete().in('category', budgetNames(category));
  if (error) throw new Error(describeError(error, 'Could not remove that budget.'));
}

// ----------------------------------------------------------- payment methods --

export async function listPaymentMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await supabase
    .from('payment_methods')
    .select('id, label, kind, balance, balance_at, due_day, bank_id, statement_day, credit_limit, billed, min_due, cost')
    .order('created_at')
    .order('id');
  if (error) throw new Error(describeError(error, 'Could not load your wallet.'));
  const number = (n: number | null): number | null => (n === null ? null : Number(n));
  return data.map((m) => ({
    ...m,
    balance: number(m.balance),
    credit_limit: number(m.credit_limit),
    billed: number(m.billed),
    min_due: number(m.min_due),
    cost: number(m.cost),
  }));
}

export async function addPaymentMethods(
  methods: readonly { label: string; kind: MethodKind }[],
): Promise<void> {
  const user_id = await currentUserId();
  const { error } = await supabase
    .from('payment_methods')
    .upsert(methods.map((m) => ({ ...m, user_id })), {
      onConflict: 'user_id,label',
      ignoreDuplicates: true,
    });
  if (error) throw new Error(describeError(error, 'Could not save that.'));
}

/** Says how much is in one right now, when a card is due, or which bank pays. */
export async function updatePaymentMethod(id: string, patch: MethodPatch): Promise<void> {
  const { error } = await supabase.from('payment_methods').update(patch).eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not save that.'));
}

export async function deletePaymentMethod(id: string): Promise<void> {
  const { error } = await supabase.from('payment_methods').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not remove that.'));
}

// ------------------------------------------------------------- money moved --

/** Between two of someone's own places. Never spending. */
export type Transfer = {
  id: string;
  from_method: string;
  to_method: string;
  amount: number;
  currency: string;
  /** `YYYY-MM-DD`. */
  moved_on: string;
  created_at: string;
};

export type TransferInput = Omit<Transfer, 'id' | 'created_at'>;

const TRANSFER_COLUMNS = 'id, from_method, to_method, amount, currency, moved_on, created_at';

export async function listTransfers(since: string): Promise<Transfer[]> {
  const rows = await everyPage<Transfer>((from, to) => supabase
    .from('transfers')
    .select(TRANSFER_COLUMNS)
    .gte('moved_on', since)
    .order('moved_on', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to), 'Could not load the money you moved.');
  return rows.map((t) => ({ ...t, amount: Number(t.amount) }));
}

export async function createTransfer(input: TransferInput): Promise<Transfer> {
  const user_id = await currentUserId();
  const { data, error } = await once<Transfer>({
    table: 'transfers', input, newId: randomUUID,
    insert: ([id]) => supabase.from('transfers').insert({ ...input, id, user_id }).select(TRANSFER_COLUMNS).single(),
    read: ([id]) => supabase.from('transfers').select(TRANSFER_COLUMNS).eq('id', id).single(),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that.'));
  return { ...data, amount: Number(data.amount) };
}

export async function deleteTransfer(id: string): Promise<void> {
  const { error } = await supabase.from('transfers').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not undo that.'));
}

// -------------------------------------------------------- lent and borrowed --

/** Part or all of a loan, given back. */
export type Repayment = {
  id: string;
  amount: number;
  /** `YYYY-MM-DD`. */
  paid_on: string;
  payment_method: string | null;
  created_at: string;
};

export type Loan = {
  id: string;
  person: string;
  /** `lent`: they owe the owner. `borrowed`: the owner owes them. */
  direction: 'lent' | 'borrowed';
  amount: number;
  currency: string;
  given_on: string;
  /** Null when no date was agreed. */
  due_on: string | null;
  /** What it was for, such as a trip. */
  note: string | null;
  /** The day someone gave up on getting it back. */
  closed_on: string | null;
  payment_method: string | null;
  created_at: string;
  repayments: Repayment[];
};

export type LoanInput = Omit<Loan, 'id' | 'created_at' | 'repayments'>;
export type RepaymentInput = Omit<Repayment, 'id' | 'created_at'>;

const REPAYMENT_COLUMNS = 'id, amount, paid_on, payment_method, created_at';
const LOAN_COLUMNS =
  `id, person, direction, amount, currency, given_on, due_on, note, closed_on, payment_method, created_at, repayments:loan_payments(${REPAYMENT_COLUMNS})` as const;

const toRepayment = (row: Repayment): Repayment => ({ ...row, amount: Number(row.amount) });
const toLoan = (row: Loan): Loan => ({
  ...row, amount: Number(row.amount), repayments: row.repayments.map(toRepayment),
});

export async function listLoans(): Promise<Loan[]> {
  const rows = await everyPage<Loan>((from, to) => supabase
    .from('loans')
    .select(LOAN_COLUMNS)
    .order('given_on', { ascending: false })
    .order('id')
    .range(from, to), 'Could not load who owes what.');
  return rows.map(toLoan);
}

export async function createLoan(input: LoanInput): Promise<Loan> {
  const user_id = await currentUserId();
  const { data, error } = await once<Loan>({
    table: 'loans', input, newId: randomUUID,
    insert: ([id]) => supabase.from('loans').insert({ ...input, id, user_id }).select(LOAN_COLUMNS).single(),
    read: ([id]) => supabase.from('loans').select(LOAN_COLUMNS).eq('id', id).single(),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that.'));
  return toLoan(data);
}

/** Everyone's share of one bill, saved together or not at all. */
export async function createLoans(inputs: readonly LoanInput[]): Promise<Loan[]> {
  const user_id = await currentUserId();
  const { data, error } = await once<Loan[]>({
    table: 'loans', input: inputs, count: inputs.length, newId: randomUUID,
    insert: (ids) => supabase.from('loans').insert(inputs.map((l, i) => ({ ...l, id: ids[i], user_id }))).select(LOAN_COLUMNS),
    read: (ids) => supabase.from('loans').select(LOAN_COLUMNS).in('id', ids),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that.'));
  return data.map(toLoan);
}

export async function updateLoan(id: string, input: LoanInput): Promise<Loan> {
  const { data, error } = await supabase
    .from('loans')
    .update(input)
    .eq('id', id)
    .select(LOAN_COLUMNS)
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that.'));
  return toLoan(data);
}

/** Gives up on several, or expects them again, all together. */
export async function closeLoans(ids: readonly string[], on: string | null): Promise<Loan[]> {
  const { data, error } = await supabase.from('loans').update({ closed_on: on }).in('id', ids).select(LOAN_COLUMNS);
  if (error) throw new Error(describeError(error, 'Could not save that.'));
  return data.map(toLoan);
}

export async function deleteLoan(id: string): Promise<void> {
  const { error } = await supabase.from('loans').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that.'));
}

/** Several at once, because one amount can settle more than one loan. */
export async function addRepayments(
  repayments: readonly (RepaymentInput & { loan_id: string })[],
): Promise<(Repayment & { loan_id: string })[]> {
  const user_id = await currentUserId();
  const { data, error } = await once<(Repayment & { loan_id: string })[]>({
    table: 'loan_payments', input: repayments, count: repayments.length, newId: randomUUID,
    insert: (ids) => supabase.from('loan_payments')
      .insert(repayments.map((r, i) => ({ ...r, id: ids[i], user_id }))).select(`loan_id, ${REPAYMENT_COLUMNS}`),
    read: (ids) => supabase.from('loan_payments').select(`loan_id, ${REPAYMENT_COLUMNS}`).in('id', ids),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that.'));
  return data.map((r) => ({ ...r, amount: Number(r.amount) }));
}

export async function deleteRepayment(id: string): Promise<void> {
  const { error } = await supabase.from('loan_payments').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not undo that.'));
}

// ----------------------------------------------------------- money coming in --

export type Income = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  /** The first day it came, or will come. */
  starts_on: string;
  repeats: 'once' | 'weekly' | 'monthly' | 'yearly';
  /** The day of the month it comes, when a shorter month cut `starts_on` short. */
  anchor_day?: number | null;
  /** The first day it no longer comes. */
  ended_on: string | null;
  /** False for money that may not come. */
  sure: boolean;
  /** Moves money but is not counted as income. */
  excluded: boolean;
  payment_method: string | null;
  created_at: string;
};

export type IncomeInput = Omit<Income, 'id' | 'created_at'>;

const INCOME_COLUMNS =
  'id, name, amount, currency, starts_on, anchor_day, repeats, ended_on, sure, excluded, payment_method, created_at';

const toIncome = (row: Income): Income => ({ ...row, amount: Number(row.amount) });

export async function listIncomes(): Promise<Income[]> {
  const rows = await everyPage<Income>((from, to) => supabase
    .from('incomes')
    .select(INCOME_COLUMNS)
    .order('starts_on', { ascending: false })
    .order('id')
    .range(from, to), 'Could not load the money coming in.');
  return rows.map(toIncome);
}

export async function createIncome(input: IncomeInput): Promise<Income> {
  const user_id = await currentUserId();
  const { data, error } = await once<Income>({
    table: 'incomes', input, newId: randomUUID,
    insert: ([id]) => supabase.from('incomes').insert({ ...input, id, user_id }).select(INCOME_COLUMNS).single(),
    read: ([id]) => supabase.from('incomes').select(INCOME_COLUMNS).eq('id', id).single(),
  });
  if (error || !data) throw new Error(describeError(error, 'Could not save that.'));
  return toIncome(data);
}

export async function updateIncome(id: string, input: Partial<IncomeInput>): Promise<Income> {
  const { data, error } = await supabase
    .from('incomes')
    .update(input)
    .eq('id', id)
    .select(INCOME_COLUMNS)
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that.'));
  return toIncome(data);
}

export async function deleteIncome(id: string): Promise<void> {
  const { error } = await supabase.from('incomes').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that.'));
}

// ------------------------------------------------------------------- history --

/** Everything that keeps a history, by its table. */
export type HistoryItem =
  'subscriptions' | 'expenses' | 'incomes' | 'loans' | 'loan_payments' | 'transfers' | 'payment_methods';

export type Change = {
  id: number;
  item: HistoryItem;
  item_id: string;
  action: 'changed' | 'deleted';
  before: Record<string, unknown>;
  after: Record<string, unknown> | null;
  at: string;
  undone_at: string | null;
};

/** What was changed or deleted in the last 90 days, newest first. */
export async function listHistory(): Promise<Change[]> {
  return everyPage<Change>((from, to) => supabase
    .from('history')
    .select('id, item, item_id, action, before, after, at, undone_at')
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<{ data: Change[] | null; error: unknown }>, 'Could not load your changes.');
}

/** Puts a changed or deleted thing back exactly as it was. */
export async function undoChange(id: number): Promise<void> {
  const { error } = await supabase.rpc('undo_change', { p_id: id });
  if (error) throw new Error(describeError(error, 'Could not undo that.'));
}

/** Undoes the last thing that happened to one item. */
export async function undoLast(item: HistoryItem, itemId: string): Promise<void> {
  const { data, error } = await supabase
    .from('history')
    .select('id')
    .eq('item', item)
    .eq('item_id', itemId)
    .is('undone_at', null)
    .order('id', { ascending: false })
    .limit(1)
    .single();
  if (error) throw new Error(describeError(error, 'Could not undo that.'));
  await undoChange(data.id);
}
