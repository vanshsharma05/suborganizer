import { greetingName } from './apple';
import { advanceRenewal, anchorDayOf, currentRenewal } from './cycles';
import type { Database } from './database.types';
import { addDaysISO, daysUntilISO, toISODate } from './dates';
import { SUBSCRIPTION_ID } from './entitlements';
import { describeError, supabase } from './supabase';

/** What the table itself accepts, as opposed to what callers hand us. */
type SubInsert = Database['public']['Tables']['subscriptions']['Insert'];
type SubUpdate = Database['public']['Tables']['subscriptions']['Update'];

// Re-exported because callers reach for it alongside the queries here, but it
// lives in cycles.ts so it can be unit-tested without a Supabase client.
export { advanceRenewal };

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
  /**
   * How this is paid for, packed as `kind|brand|last4|autopay`.
   *
   * Filled in by the Gmail scan when a receipt says. Absent on anything added
   * by hand, and on rows written before the column existed — every reader
   * copes, because unpackPaymentMethod returns null for anything it cannot
   * read. See src/gmail/payment-method.ts.
   */
  payment_method?: string | null;
  created_at?: string;
};

/** One logged amount change, newest first. Written by a trigger, never by us. */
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
  changed_at: string;
};

export type ReminderItem = Subscription & {
  days_left: number;
  urgency: 'overdue' | 'today' | 'soon' | 'upcoming';
};

export type User = {
  id: string;
  email: string;
  name: string;
  is_pro: boolean;
  primary_currency?: string;
};

/** Payload accepted when creating or updating a subscription. */
export type SubscriptionInput = Omit<Subscription, 'id' | 'created_at'>;

// Numeric columns can arrive as strings from PostgREST depending on precision,
// so coerce once here rather than guarding at every call site.
function toSub(row: Record<string, any>): Subscription {
  return { ...row, amount: Number(row.amount) } as Subscription;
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
  // Session, not getUser — see currentUserId. This runs on every cold start and
  // on every foreground, so the saved round trip is the one the user waits on
  // before the dashboard can draw anything.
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

  return {
    id: account.id,
    email: account.email ?? '',
    // Not `profile.name ?? localPart`: for anyone who signed in with Apple and
    // chose "Hide My Email", the local part is ten characters of hex, and the
    // signup trigger has already stored it *as* their name. greetingName knows
    // what that looks like. See apple.ts.
    name: greetingName({ storedName: profile?.name, email: account.email }),
    is_pro: profile?.is_pro ?? false,
    primary_currency: profile?.primary_currency ?? 'INR',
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
 * Profiles, subscriptions and price changes all cascade, so there is nothing to
 * tidy up afterwards beyond signing out locally.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_me');
  if (error) throw new Error(describeError(error, 'Could not delete your account.'));
}

/**
 * Hands a purchase token to the server and gets back a deadline.
 *
 * This replaces `setProFlag`, which did the opposite thing: it let the phone
 * tell the server what it owned. `profiles.is_pro` is no longer writable by the
 * client at all — schema.sql revokes the column — so the old call had already
 * stopped working in production, silently, which is its own small lesson about
 * grants that are only enforced server side.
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

/**
 * Columns added after the first release, whose migrations are run by hand.
 *
 * Both are optional everywhere they are read, so the app behaves exactly as it
 * did before against a database where the SQL has not been run. What it must not
 * do is *assume* them: if it did, the first thing anyone did on an un-migrated
 * database — add a subscription — would fail outright, which is a far worse
 * failure than the things these columns fix.
 */
const LATE_COLUMNS = ['anchor_day', 'payment_method'] as const;

/** Whether the database is telling us one of those columns is not there. */
function missingLateColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  // 42703 is Postgres' undefined_column. PGRST204 is PostgREST failing to find
  // it in its cached schema, which is what actually comes back through the
  // client. The message check is the backstop for either wording changing.
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  return (
    typeof error.message === 'string' && LATE_COLUMNS.some((c) => error.message?.includes(c))
  );
}

/**
 * The same body with those columns dropped outright, for the second attempt.
 *
 * Removed rather than set to `undefined`: both end up sending no such key, but
 * only one of them says so without the reader having to know that JSON.stringify
 * discards undefined values.
 */
function withoutLateColumns<T extends object>(body: T): T {
  const copy = { ...body };
  for (const name of LATE_COLUMNS) delete (copy as Record<string, unknown>)[name];
  return copy;
}

/**
 * Every subscription write goes through insertSub or updateSub, so the retry
 * above is not something each call site has to remember.
 *
 * patchSubscription used to do its own update and so had no retry — meaning a
 * Gmail reconcile writing payment_method failed on a database missing that
 * column, while the edit form writing the very same column succeeded.
 */
async function insertSub(body: SubInsert): Promise<Subscription> {
  const send = (b: SubInsert) => supabase.from('subscriptions').insert(b).select('*').single();

  let res = await send(body);
  if (missingLateColumn(res.error)) res = await send(withoutLateColumns(body));

  if (res.error) throw new Error(describeError(res.error, 'Could not save that subscription.'));
  return toSub(res.data);
}

async function updateSub(id: string, patch: SubUpdate): Promise<Subscription> {
  const send = (p: SubUpdate) =>
    supabase.from('subscriptions').update(p).eq('id', id).select('*').single();

  let res = await send(patch);
  if (missingLateColumn(res.error)) res = await send(withoutLateColumns(patch));

  if (res.error) throw new Error(describeError(res.error, 'Could not save that subscription.'));
  return toSub(res.data);
}

export async function createSubscription(input: SubscriptionInput): Promise<Subscription> {
  // user_id must be set explicitly — the INSERT policy checks it matches
  // auth.uid(), and the column has no default.
  const user_id = await currentUserId();

  return insertSub({
    ...input,
    user_id,
    // The date they picked is the billing day, by definition.
    anchor_day: input.anchor_day ?? anchorDayOf(input.next_renewal),
  });
}

export async function updateSubscription(
  id: string,
  input: SubscriptionInput,
): Promise<Subscription> {
  return updateSub(id, input);
}

/** Update only the named columns — used by the Gmail scan to reconcile drift. */
export async function patchSubscription(
  id: string,
  patch: Partial<SubscriptionInput>,
): Promise<Subscription> {
  return updateSub(id, patch);
}

export async function deleteSubscription(id: string): Promise<void> {
  const { error } = await supabase.from('subscriptions').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that subscription.'));
}

export async function toggleSubscription(id: string, current: string): Promise<Subscription> {
  return updateSub(id, { status: current === 'active' ? 'paused' : 'active' });
}

export async function cancelSubscription(id: string): Promise<Subscription> {
  return updateSub(id, { status: 'cancelled' });
}

export async function snoozeSubscription(id: string, days: number): Promise<Subscription> {
  return updateSub(id, { snoozed_until: addDaysISO(new Date(), Math.max(1, days)) });
}

export async function keepSubscription(sub: Subscription): Promise<Subscription> {
  return updateSub(sub.id, {
    // Rolled to the present before being advanced. Advancing the stored date
    // alone moved a three-month-stale subscription to two months stale, so
    // the reminder came straight back and "Keep it" looked like a dead button.
    // The anchor is what stops this drifting. Advancing from the stored date
    // alone loses the billing day the first time it crosses a February: 31
    // January is stored as 28 February, the next advance gives 28 March, and
    // every renewal after that is three days early forever. Passing the
    // anchor through both steps keeps 31 -> 28 Feb -> 31 Mar.
    next_renewal: advanceRenewal(
      currentRenewal(sub.next_renewal, sub.billing_cycle, toISODate(new Date()), sub.anchor_day),
      sub.billing_cycle,
      sub.anchor_day,
    ),
    snoozed_until: null,
  });
}

// ------------------------------------------------------------ price changes --

/**
 * Amount changes for the signed-in user, newest first.
 *
 * Rows are inserted by the `subscriptions_log_price_change` trigger, so this
 * catches an edit from the form and a reconcile from the Gmail scan alike.
 */
export async function listPriceChanges(limit = 50): Promise<PriceChange[]> {
  const { data, error } = await supabase
    .from('price_changes')
    .select('id, subscription_id, old_amount, new_amount, old_currency, currency, changed_at')
    .order('changed_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(describeError(error, 'Could not load price changes.'));

  return (data ?? []).map((r) => ({
    ...r,
    old_amount: Number(r.old_amount),
    new_amount: Number(r.new_amount),
  }));
}

/** Forget a logged change — the "dismiss" action on a price-rise card. */
export async function dismissPriceChange(id: string): Promise<void> {
  const { error } = await supabase.from('price_changes').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not dismiss that.'));
}

// ----------------------------------------------------------------- reminders --

/**
 * Active subs inside their reminder window, soonest first, excluding snoozed
 * ones. The old backend computed this in GET /reminders; with the whole list
 * already in memory it is cheaper to derive it on the client.
 */
export function deriveReminders(subs: Subscription[], today: Date = new Date()): ReminderItem[] {
  const items: ReminderItem[] = [];
  const todayISO = toISODate(today);

  for (const s of subs) {
    if (s.status !== 'active') continue;

    // Still snoozed if the snooze date has not arrived yet.
    const snoozeIn = daysUntilISO(s.snoozed_until, today);
    if (snoozeIn !== null && snoozeIn > 0) continue;

    /*
     * Where the renewal has actually got to, not where it was last written.
     *
     * A stored date drifts into the past for anyone who does not open the app
     * every month, and a date in the past is inside every reminder window
     * forever. That is what pinned a badge to the Home tab that no amount of
     * reviewing would clear.
     *
     * `next_renewal` is replaced on the item too, so every screen reading this
     * list agrees with the day count beside it.
     */
    const renewal = currentRenewal(s.next_renewal, s.billing_cycle, todayISO, s.anchor_day);
    const daysLeft = daysUntilISO(renewal, today);
    if (daysLeft === null) continue;

    const window = s.reminder_days_before ?? 3;
    if (daysLeft > window) continue;

    items.push({
      ...s,
      next_renewal: renewal,
      days_left: daysLeft,
      // `overdue` is unreachable while currentRenewal is doing its job, and is
      // kept as the honest answer for a date it could not parse.
      urgency:
        daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 2 ? 'soon' : 'upcoming',
    });
  }

  return items.sort((a, b) => a.days_left - b.days_left);
}

// ------------------------------------------------------------------ expenses --

/**
 * One-off spending, kept separately from subscriptions.
 *
 * See supabase/migrations/20260831_expenses.sql for why this is its own table
 * rather than a `kind` column: a subscription is a standing fact with a cycle
 * and a next renewal, an expense is a single dated event with neither, and
 * every existing query assumes the former.
 */
export type Expense = {
  id: string;
  user_id: string;
  merchant: string;
  amount: number;
  currency: string;
  /** ISO yyyy-mm-dd. */
  spent_on: string;
  category: string;
  payment_method: string | null;
  source: 'manual' | 'gmail';
  message_id: string | null;
  subscription_id: string | null;
  notes: string | null;
  created_at: string;
};

/** What a caller supplies. `user_id` is filled in here, `id` by Postgres. */
export type ExpenseDraft = Omit<Expense, 'id' | 'user_id' | 'created_at'>;

function toExpense(row: Record<string, any>): Expense {
  return { ...row, amount: Number(row.amount) } as Expense;
}

/**
 * Spending between two dates, inclusive, newest first.
 *
 * Bounded rather than "all of it" on purpose: an imported mailbox can carry
 * thousands of rows and the screen only ever shows one month. The index
 * `expenses_user_date_idx` covers exactly this shape.
 */
export async function listExpenses(fromISO: string, toISO: string): Promise<Expense[]> {
  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .gte('spent_on', fromISO)
    .lte('spent_on', toISO)
    .order('spent_on', { ascending: false });
  if (error) throw new Error(describeError(error, 'Could not load your expenses.'));
  return (data ?? []).map(toExpense);
}

export async function createExpense(input: ExpenseDraft): Promise<Expense> {
  const user_id = await currentUserId();
  const { data, error } = await supabase
    .from('expenses')
    .insert({ ...input, user_id })
    .select()
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that expense.'));
  return toExpense(data);
}

export async function updateExpense(
  id: string,
  patch: Partial<ExpenseDraft>,
): Promise<Expense> {
  const { data, error } = await supabase
    .from('expenses')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that expense.'));
  return toExpense(data);
}

export async function deleteExpense(id: string): Promise<void> {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete that expense.'));
}

/**
 * Bulk import from a Gmail scan.
 *
 * `ignoreDuplicates` against the partial unique index on (user_id, message_id)
 * is what makes a second scan safe: a bank sends one mail per transaction, so
 * the message id *is* the transaction key. Without it, re-scanning a mailbox
 * would double every figure on the screen, which is the one failure an expense
 * tracker cannot survive.
 *
 * Returns how many rows were actually new.
 */
export async function importExpenses(drafts: ExpenseDraft[]): Promise<number> {
  if (drafts.length === 0) return 0;
  const user_id = await currentUserId();

  const { data, error } = await supabase
    .from('expenses')
    .upsert(
      drafts.map((d) => ({ ...d, user_id })),
      { onConflict: 'user_id,message_id', ignoreDuplicates: true },
    )
    .select('id');

  if (error) throw new Error(describeError(error, 'Could not import those expenses.'));
  return data?.length ?? 0;
}

// ------------------------------------------------------------------ budgets --

/**
 * Monthly caps. See supabase/migrations/20260831_budgets.sql for why the
 * overall cap lives in the same table under the category '*'.
 */
export type BudgetRow = {
  id: string;
  user_id: string;
  category: string;
  amount: number;
  currency: string;
  includes_subscriptions: boolean;
  created_at: string;
  updated_at: string;
};

export async function listBudgets(): Promise<BudgetRow[]> {
  const { data, error } = await supabase.from('budgets').select('*');
  if (error) throw new Error(describeError(error, 'Could not load your budgets.'));
  return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })) as BudgetRow[];
}

/**
 * Set or replace one cap.
 *
 * Upsert on (user_id, category) rather than insert-or-update in two steps: a
 * budget is a single value per category by definition, and doing it in one
 * statement means two taps in quick succession cannot leave two rows behind.
 */
export async function setBudget(input: {
  category: string;
  amount: number;
  currency: string;
  includes_subscriptions?: boolean;
}): Promise<BudgetRow> {
  const user_id = await currentUserId();
  const { data, error } = await supabase
    .from('budgets')
    .upsert(
      {
        user_id,
        category: input.category,
        amount: input.amount,
        currency: input.currency,
        includes_subscriptions: input.includes_subscriptions ?? false,
      },
      { onConflict: 'user_id,category' },
    )
    .select()
    .single();
  if (error) throw new Error(describeError(error, 'Could not save that budget.'));
  return { ...data, amount: Number(data.amount) } as BudgetRow;
}

export async function deleteBudget(category: string): Promise<void> {
  const { error } = await supabase.from('budgets').delete().eq('category', category);
  if (error) throw new Error(describeError(error, 'Could not remove that budget.'));
}
