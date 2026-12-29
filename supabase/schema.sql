-- ============================================================================
-- SubOrganizer — Supabase schema
--
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to run more than once.
--
-- Row Level Security is on for every table, so Postgres itself decides whose
-- rows a request may see. A query in the app that forgets to filter by user
-- cannot leak anyone's data.
-- ============================================================================


-- ---------------------------------------------------------------- profiles --
-- One row per user, created automatically on signup by handle_new_user below. Holds the fields Supabase's own auth.users table does
-- not: plan status and the user's preferred display currency.

create table if not exists public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  name             text,
  is_pro           boolean     not null default false,
  primary_currency text        not null default 'INR',
  created_at       timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own"   on public.profiles;
drop policy if exists "profiles: update own" on public.profiles;

create policy "profiles: read own"
  on public.profiles for select
  using (auth.uid() = id);

-- The `with check` is spelled out rather than left to default. Postgres does
-- apply the `using` expression to the updated row when `with check` is omitted,
-- so this changes nothing at runtime — but the defaulting is easy to misread as
-- "the new row is unchecked", and on an ownership policy that is not a thing to
-- leave to a reader's memory.
create policy "profiles: update own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ------------------------------------------------- who may write is_pro --
-- RLS decides which *rows* you may touch. It says nothing about which
-- *columns*, and that gap was a free upgrade to Pro.
--
-- The policy above is satisfied by `auth.uid() = id`, which is true of anyone
-- editing their own profile. The anon key ships inside the app because it is
-- meant to, so any signed-in user could send:
--
--     PATCH /rest/v1/profiles?id=eq.<their own uid>   {"is_pro": true}
--
-- and the app opens Pro for anyone with is_pro set. One request, no purchase.
--
-- Column privileges are the part of the permission system that does apply to
-- columns. Name and currency are genuinely the user's to change; is_pro, id and
-- created_at are not.
--
-- The only thing that may grant Pro is the verify-purchase function, which asks
-- the store about the receipt and writes with the service role.
--
-- A column added to profiles later cannot be written by the app until it is
-- named below. The whole update is refused, not only that column.
revoke update on public.profiles from anon, authenticated;
grant  update (name, primary_currency) on public.profiles to authenticated;
grant  select on public.profiles to authenticated;


-- ----------------------------------------------------------- subscriptions --

create table if not exists public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid          not null references auth.users(id) on delete cascade,
  name                 text          not null,
  amount               numeric(12,2) not null check (amount >= 0),
  currency             text          not null default 'INR',
  billing_cycle        text          not null check (billing_cycle in ('weekly', 'monthly', 'yearly')),
  category             text          not null,
  next_renewal         date          not null,
  domain               text,
  brand_color          text,
  notes                text,
  status               text          not null default 'active'
                         check (status in ('active', 'paused', 'cancelled')),
  reminder_days_before integer       not null default 3 check (reminder_days_before >= 0),
  snoozed_until        date,
  -- A free trial. `is_trial` records that it *started* as one; whether the user
  -- is still inside it is derived from trial_ends against today, so a trial
  -- converts on its own without anything server-side having to run.
  is_trial             boolean       not null default false,
  trial_ends           date,
  created_at           timestamptz   not null default now()
);

-- Added after the first release, so existing tables need them too.
alter table public.subscriptions
  add column if not exists is_trial   boolean not null default false,
  add column if not exists trial_ends date;

-- The day of the month the merchant actually bills on.
--
-- It cannot be read back off next_renewal, because clamping is lossy. A
-- subscription billed on the 31st has to land on 28 February, and once that
-- date is stored the 31st is gone: the next advance starts from the 28th and
-- gives 28 March, so the renewal slides three days early and stays there
-- forever. Keeping the anchor separately is the only way 31 -> 28 Feb -> 31 Mar
-- survives a February.
--
-- Nullable on purpose. The client falls back to the day in next_renewal when it
-- is absent, which is exactly the old behaviour, so the app keeps working
-- against a database where this has not been run yet.
alter table public.subscriptions
  add column if not exists anchor_day integer
    check (anchor_day is null or (anchor_day between 1 and 31));

-- Backfill. The best available answer, not a perfect one: a row already sitting
-- on a clamped 28 February backfills as 28, and nothing anywhere still knows it
-- was once the 31st. No worse than the current behaviour, and right from here on.
update public.subscriptions
   set anchor_day = extract(day from next_renewal)::int
 where anchor_day is null;

-- How the money actually leaves: card, UPI, net banking, wallet, or one of the
-- app stores.
--
-- The name of the method, as its owner wrote it. Rows from before version 2.0
-- hold `kind|brand|last4|autopay` instead; src/payment-methods.ts reads both.
--
-- The store cases matter most. A subscription bought through the App Store or
-- Play cannot be cancelled on the merchant's website at all, and sending
-- somebody to adobe.com when Apple holds the mandate wastes their afternoon.
--
-- Nullable, and every caller copes with it being absent, so the app works
-- unchanged against a database where this has not been run.
alter table public.subscriptions
  add column if not exists payment_method text;

-- The app's hottest read is "my subs, soonest renewal first" (lists,
-- calendar, reminders all sort by it), so index the pair.
create index if not exists subscriptions_user_renewal_idx
  on public.subscriptions (user_id, next_renewal);

alter table public.subscriptions enable row level security;

drop policy if exists "subs: read own"   on public.subscriptions;
drop policy if exists "subs: insert own" on public.subscriptions;
drop policy if exists "subs: update own" on public.subscriptions;
drop policy if exists "subs: delete own" on public.subscriptions;

create policy "subs: read own"
  on public.subscriptions for select
  using (auth.uid() = user_id);

create policy "subs: insert own"
  on public.subscriptions for insert
  with check (auth.uid() = user_id);

-- Explicit `with check` for the same reason as on profiles: it is what Postgres
-- already infers from `using`, written down so nobody has to remember that.
--
-- It is not redundant here. Without it a user could take a row they own and
-- move `user_id` to somebody else's id — pushing a subscription into a stranger's
-- account rather than reading one out of it.
create policy "subs: update own"
  on public.subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "subs: delete own"
  on public.subscriptions for delete
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.subscriptions to authenticated;


-- ----------------------------------------------------------- price changes --
-- Every change of price, so the app can say "Netflix went from ₹649 to ₹799 —
-- that is ₹1,800 a year" instead of silently showing the new figure. Changes of
-- what it is paid with, how often, and whether it is running are kept as well.
--
-- Written by a trigger rather than by the app: the amount is edited from the
-- form, and potentially from anywhere else later. A trigger cannot be
-- forgotten by a caller.

create table if not exists public.price_changes (
  id              uuid          primary key default gen_random_uuid(),
  subscription_id uuid          not null references public.subscriptions(id) on delete cascade,
  user_id         uuid          not null references auth.users(id) on delete cascade,
  old_amount      numeric(12,2) not null,
  new_amount      numeric(12,2) not null,
  /*
   * Two amounts need two currencies.
   *
   * With one column, a row where the user corrected the currency described two
   * different currencies under one label, and every reader compared the pair as
   * if they were the same money: $9.99 -> ₹799 read as a 7898% rise. `currency`
   * is the new one; `old_currency` is what `old_amount` was in.
   *
   * Nullable only for rows written before this existed, where the answer is
   * genuinely unknown. Readers treat null as "unchanged", which is what those
   * rows were built on. See supabase/migrations/20260830_price_change_currency.sql.
   */
  old_currency    text,
  currency        text          not null,
  changed_at      timestamptz   not null default now()
);

alter table public.price_changes add column if not exists old_currency text;
-- What else was true before the change, so past payments can be worked out from
-- it. Null when it was not known. The last two are set only when how often it is
-- paid was changed.
alter table public.price_changes add column if not exists old_method  text;
alter table public.price_changes add column if not exists old_status  text;
alter table public.price_changes add column if not exists old_cycle   text;
alter table public.price_changes add column if not exists old_renewal date;
update public.price_changes set old_currency = currency where old_currency is null;

-- Not for a query: nothing reads this table by subscription_id. It exists for
-- the `on delete cascade` above — Postgres does not index a foreign key column
-- on its own, and without this, deleting one subscription scans every price
-- change in the table to find the rows to remove. Do not drop it as unused.
create index if not exists price_changes_sub_idx
  on public.price_changes (subscription_id, changed_at desc);

-- The read that actually happens. listPriceChanges asks for "my changes, newest
-- first" with no subscription filter, and RLS turns that into a user_id
-- predicate — which the index above cannot serve, because subscription_id leads
-- it. Without this the query sorts the whole visible set on every open.
create index if not exists price_changes_user_idx
  on public.price_changes (user_id, changed_at desc);

alter table public.price_changes enable row level security;

drop policy if exists "price_changes: read own"   on public.price_changes;
drop policy if exists "price_changes: delete own" on public.price_changes;

create policy "price_changes: read own"
  on public.price_changes for select
  using (auth.uid() = user_id);

-- Users may clear their own history; there is deliberately no insert or update
-- policy, so the only thing that can write a row is the trigger below.
create policy "price_changes: delete own"
  on public.price_changes for delete
  using (auth.uid() = user_id);

grant select, delete on public.price_changes to authenticated;

create or replace function public.log_price_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  same_cycle boolean := new.billing_cycle = old.billing_cycle;
begin
  if row(new.amount, new.currency, new.payment_method, new.status, new.billing_cycle)
     is distinct from row(old.amount, old.currency, old.payment_method, old.status, old.billing_cycle) then
    insert into public.price_changes
      (subscription_id, user_id, old_amount, new_amount, old_currency, currency,
       old_method, old_status, old_cycle, old_renewal)
    values
      (new.id, new.user_id, old.amount,
       -- A price a month and a price a year are not the same thing gone up. The
       -- same amount on both sides keeps every version from calling it a rise.
       case when same_cycle then new.amount else old.amount end,
       old.currency, new.currency, old.payment_method, old.status,
       case when not same_cycle then old.billing_cycle end,
       case when not same_cycle then old.next_renewal end);
  end if;

  return new;
end;
$$;

drop trigger if exists subscriptions_log_price_change on public.subscriptions;

create trigger subscriptions_log_price_change
  after update of amount, currency, payment_method, status, billing_cycle on public.subscriptions
  for each row execute function public.log_price_change();


-- ------------------------------------------- create a profile on every signup --
-- security definer so the insert bypasses RLS: at this instant the new user has
-- no session yet, so auth.uid() would be null and the policy would reject it.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',  -- supplied by Google sign-in
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)            -- fallback for email/password
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ------------------------------------------------ delete your own account --
-- Both stores require deletion to be startable from inside the app. Apple is
-- explicit about it (5.1.1(v)) and rejects apps that only offer a support
-- address; Play requires an in-app route as well as a web one.
--
-- It has to live here rather than in the client because removing a row from
-- auth.users needs privileges the anon key does not have — and the alternative,
-- shipping a service_role key in the app, would hand every install the ability
-- to delete anybody.
--
-- security definer runs it as the owner, and auth.uid() still resolves to the
-- caller, so a signed-in user can only ever delete themselves. Every table here
-- cascades from auth.users, so this one statement takes the lot.

create or replace function public.delete_me()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  -- Refuse rather than delete nothing, so a caller without a session gets an
  -- error instead of a silent success.
  if caller is null then
    raise exception 'not signed in';
  end if;

  delete from auth.users where id = caller;
end;
$$;

revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;


-- ------------------------------------------------------------ entitlements --
-- What the user is actually subscribed to, as verified by the store rather than
-- claimed by the app.
--
-- `profiles.is_pro` came first and is now something narrower: the client used to
-- write it after a purchase, which is exactly the hole the column grant above
-- closes. This table is the server's own record, written only by the
-- verify-purchase edge function running as service_role. No client policy
-- inserts, updates or deletes here — reading your own row is all a client may do.
--
-- One subscription, `suborganizer_pro`, carrying two base plans (`monthly` and
-- `yearly`) that grant identical access. It replaced two one-time products,
-- `scan_unlock` and `pro_lifetime` — see the migration below, which is written
-- to run against a database that already has the old shape.
--
-- The column that matters is `expires_at`. Everything else here existed for the
-- one-time model; a subscription is the deadline, and a row without one would be
-- a lifetime grant wearing a subscription's name.

create table if not exists public.entitlements (
  user_id     uuid        not null references auth.users(id) on delete cascade,
  product_id  text        not null,
  platform    text        not null check (platform in ('play', 'apple')),
  /*
   * The store's stable id for this subscription — Play's purchaseToken, Apple's
   * originalTransactionId. Note *stable*: both survive a renewal, where Play's
   * orderId does not, so keying on the order id would free the same subscription
   * to be redeemed onto a second account every month.
   *
   * Unique across the table, which is what makes the whole thing idempotent:
   * replaying a receipt that has already been redeemed conflicts instead of
   * granting a second time, and it cannot be redeemed by a second account
   * either. That is the difference between verifying a purchase and merely
   * believing one.
   */
  transaction_id text     not null,
  /* Which base plan was taken. Recorded for support; grants nothing extra. */
  plan_id     text,
  /*
   * Play's own expiryTime, never computed here.
   *
   * Play already accounts for grace periods, account holds, refunds, plan
   * changes and the user's timezone. Deriving this end from a period and a start
   * date gets every one of those wrong, and each way of being wrong hands
   * somebody free access.
   *
   * Nullable only so a human can grant access that does not end. Nothing in the
   * purchase flow writes null.
   */
  expires_at  timestamptz,
  granted_at  timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- Migration for databases created under the one-time model, where product_id
-- carried a check constraint naming the two old products and neither of the two
-- columns below existed. Safe to re-run, and safe on a fresh database where the
-- create above already produced the right shape.
alter table public.entitlements drop constraint if exists entitlements_product_id_check;
alter table public.entitlements add column if not exists plan_id text;
alter table public.entitlements add column if not exists expires_at timestamptz;

-- The old products can no longer be granted. Existing rows, if any survived the
-- period when nothing could be sold at all, are left in place rather than
-- deleted: they are somebody's record of having paid, and this table is not the
-- thing that decides what is unlocked today.
alter table public.entitlements drop constraint if exists entitlements_product_known;
alter table public.entitlements add constraint entitlements_product_known
  check (product_id in ('suborganizer_pro', 'scan_unlock', 'pro_lifetime'));

create unique index if not exists entitlements_transaction_idx
  on public.entitlements (platform, transaction_id);

alter table public.entitlements enable row level security;

drop policy if exists "entitlements: read own" on public.entitlements;

-- Read only, and deliberately nothing else. Every write goes through the edge
-- function, which is the only thing holding a service_role key.
create policy "entitlements: read own"
  on public.entitlements for select
  using (auth.uid() = user_id);

revoke insert, update, delete on public.entitlements from anon, authenticated;
grant select on public.entitlements to authenticated;
grant select, insert, update, delete on public.entitlements to service_role;


-- ---------------------------------------------------------------- expenses --
-- One-off spending, alongside the recurring kind.
--
-- Why a separate table rather than a `kind` column on subscriptions:
-- a subscription is a *standing* fact with a next renewal, a cycle and a
-- status, and every query in the app assumes those exist. An expense is a
-- single dated event with none of them. Folding the two together would make
-- every subscription query filter on kind and every expense row carry four
-- columns that are always null.

create table if not exists public.expenses (
  id              uuid          primary key default gen_random_uuid(),
  user_id         uuid          not null references auth.users(id) on delete cascade,
  merchant        text          not null,
  amount          numeric(12,2) not null check (amount >= 0),
  currency        text          not null default 'INR',
  spent_on        date          not null,
  category        text          not null default 'Other',

  -- The name of the payment method, as its owner wrote it.
  payment_method  text,

  -- 'gmail' is only on rows that versions before 2.0 imported. message_id is the
  -- payment number, from one of those emails or from a screenshot.
  source          text          not null default 'manual'
                    check (source in ('manual', 'gmail')),
  message_id      text,

  -- Set when an expense is recognisably a charge for something already tracked
  -- as a subscription. Kept as a link rather than a copy so that deleting the
  -- subscription leaves the spending history intact — the money still left the
  -- account, whatever happened to the subscription afterwards.
  subscription_id uuid          references public.subscriptions(id) on delete set null,

  notes           text,
  created_at      timestamptz   not null default now()
);

-- The hot read is "this month, newest first", on every open of the screen.
create index if not exists expenses_user_date_idx
  on public.expenses (user_id, spent_on desc);

-- Stops one payment being saved twice from the same screenshot. Partial, because
-- a spend that was typed has no payment number.
create unique index if not exists expenses_user_message_idx
  on public.expenses (user_id, message_id)
  where message_id is not null;

alter table public.expenses enable row level security;

drop policy if exists "expenses: read own"   on public.expenses;
drop policy if exists "expenses: insert own" on public.expenses;
drop policy if exists "expenses: update own" on public.expenses;
drop policy if exists "expenses: delete own" on public.expenses;

create policy "expenses: read own"
  on public.expenses for select
  using (auth.uid() = user_id);

create policy "expenses: insert own"
  on public.expenses for insert
  with check (auth.uid() = user_id);

-- `with check` as well as `using`, for the same reason it is spelled out on
-- subscriptions: without it a user could keep a row they own and move its
-- user_id to someone else, writing into a stranger's ledger.
create policy "expenses: update own"
  on public.expenses for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "expenses: delete own"
  on public.expenses for delete
  using (auth.uid() = user_id);

-- Column privileges, for the same reason as on profiles. The app names the owner
-- when it adds a row and cannot change them later, and never sets created_at.
revoke all on public.expenses from anon, authenticated;
grant select, delete on public.expenses to authenticated;
grant insert (merchant, amount, currency, spent_on, category, payment_method,
              source, message_id, subscription_id, notes, user_id)
  on public.expenses to authenticated;
grant update (merchant, amount, currency, spent_on, category, payment_method,
              notes, subscription_id)
  on public.expenses to authenticated;


-- ----------------------------------------------------------------- budgets --
-- A monthly cap, overall or per category.
--
-- The app can now say what was spent. A budget is what makes that number mean
-- something: ₹18,400 is neither good nor bad until there is a line to compare
-- it against.
--
-- One row per (user, category), with the overall cap stored as the category
-- '*'. That is deliberately not a separate table: every read is "the caps for
-- this user", every write is an upsert on the same key, and a second table
-- would double both for one row's worth of difference.
--
-- Amounts are held in the user's primary currency at the time of setting.
-- Budgets are round human numbers - 20,000 a month, 5,000 for food - not
-- converted quantities, so re-basing them on an exchange-rate move would be
-- wrong. `currency` records what was meant, and the UI converts spending into
-- it rather than the other way round.

create table if not exists public.budgets (
  id         uuid          primary key default gen_random_uuid(),
  user_id    uuid          not null references auth.users(id) on delete cascade,

  -- '*' is the whole month. Anything else is one category, matching the
  -- category strings expenses and subscriptions already use.
  category   text          not null default '*',

  amount     numeric(12,2) not null check (amount > 0),
  currency   text          not null default 'INR',

  -- Whether subscriptions count toward this cap as well as one-off spending.
  -- Always true from version 2.0; earlier ones let people choose.
  includes_subscriptions boolean not null default false,

  created_at timestamptz   not null default now(),
  updated_at timestamptz   not null default now()
);

create unique index if not exists budgets_user_category_idx
  on public.budgets (user_id, category);

alter table public.budgets enable row level security;

drop policy if exists "budgets: read own"   on public.budgets;
drop policy if exists "budgets: insert own" on public.budgets;
drop policy if exists "budgets: update own" on public.budgets;
drop policy if exists "budgets: delete own" on public.budgets;

create policy "budgets: read own"
  on public.budgets for select
  using (auth.uid() = user_id);

create policy "budgets: insert own"
  on public.budgets for insert
  with check (auth.uid() = user_id);

create policy "budgets: update own"
  on public.budgets for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "budgets: delete own"
  on public.budgets for delete
  using (auth.uid() = user_id);

revoke all on public.budgets from anon, authenticated;
grant select, delete on public.budgets to authenticated;
grant insert (user_id, category, amount, currency, includes_subscriptions)
  on public.budgets to authenticated;
grant update (category, amount, currency, includes_subscriptions, updated_at)
  on public.budgets to authenticated;


-- -------------------------------------------- when a subscription stopped --
--
-- Months already paid for have to stay in the reports after something is
-- cancelled, which needs the day it stopped. A trigger rather than the app, so
-- a cancellation made from an older version is recorded as well.

alter table public.subscriptions add column if not exists ended_on date;

create or replace function public.track_subscription_end()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'active' then
    new.ended_on := null;
  -- An undo brings its own day back, and that one is kept.
  elsif old.status = 'active' and new.ended_on is not distinct from old.ended_on then
    new.ended_on := (now() at time zone 'Asia/Kolkata')::date;
  end if;
  return new;
end;
$$;

drop trigger if exists subscriptions_track_end on public.subscriptions;
create trigger subscriptions_track_end
  before update of status on public.subscriptions
  for each row
  execute function public.track_subscription_end();

-- ------------------------------------------------------- how someone pays --
--
-- Names only: "Cash", "GPay", "HDFC card". Never a card or account number.
-- Payments copy the name instead of pointing here, so deleting a method leaves
-- past spending untouched.
--
-- `balance` is how much the owner says is in it, and `balance_at` is when they
-- said so. The app works out today's amount from what happened since. The time
-- comes from the server because it is compared with other rows' created_at.

create table if not exists public.payment_methods (
  id         uuid          primary key default gen_random_uuid(),
  user_id    uuid          not null references auth.users(id) on delete cascade,
  label      text          not null check (char_length(label) between 1 and 40),
  kind       text          not null check (kind in ('cash', 'upi', 'card', 'bank', 'wallet')),
  balance    numeric(12,2),
  balance_at timestamptz,
  created_at timestamptz   not null default now(),
  unique (user_id, label)
);

create or replace function public.stamp_balance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Only an undo can send a time of its own. It is the one that goes with that amount.
  if new.balance_at is not distinct from old.balance_at then
    new.balance_at := case when new.balance is null then null else now() end;
  end if;
  return new;
end;
$$;

drop trigger if exists payment_methods_stamp_balance on public.payment_methods;
create trigger payment_methods_stamp_balance
  before update of balance on public.payment_methods
  for each row
  execute function public.stamp_balance();

alter table public.payment_methods enable row level security;

drop policy if exists "payment_methods: read own"   on public.payment_methods;
drop policy if exists "payment_methods: insert own" on public.payment_methods;
drop policy if exists "payment_methods: update own" on public.payment_methods;
drop policy if exists "payment_methods: delete own" on public.payment_methods;

create policy "payment_methods: read own"
  on public.payment_methods for select using (auth.uid() = user_id);
create policy "payment_methods: insert own"
  on public.payment_methods for insert with check (auth.uid() = user_id);
create policy "payment_methods: update own"
  on public.payment_methods for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "payment_methods: delete own"
  on public.payment_methods for delete using (auth.uid() = user_id);

revoke all on public.payment_methods from anon, authenticated;
grant select, delete on public.payment_methods to authenticated;
grant insert (user_id, label, kind) on public.payment_methods to authenticated;
grant update (balance) on public.payment_methods to authenticated;

-- ---------------------------------------------------------- work expenses --
--
-- Marks a payment to claim back or to count against tax.

alter table public.expenses      add column if not exists for_work boolean not null default false;
alter table public.subscriptions add column if not exists for_work boolean not null default false;

grant insert (for_work), update (for_work) on public.expenses to authenticated;

-- ------------------------------------------------- budgets can be changed --
--
-- Saving over an existing budget sets every column sent, user_id included, and
-- the update grant left that one out, so the save was refused. The "update own"
-- policy still stops a row being handed to anyone else.

grant update (user_id) on public.budgets to authenticated;

-- ------------------------------------------------ money lent and borrowed --
--
-- `lent` is money the owner gave someone, `borrowed` is money they took. What
-- is still owed is the amount minus its repayments, never a stored total, so
-- the two cannot disagree.

create table if not exists public.loans (
  id             uuid          primary key default gen_random_uuid(),
  user_id        uuid          not null references auth.users(id) on delete cascade,
  person         text          not null check (char_length(person) between 1 and 60),
  direction      text          not null check (direction in ('lent', 'borrowed')),
  amount         numeric(12,2) not null check (amount > 0),
  currency       text          not null default 'INR',
  given_on       date          not null,
  due_on         date,
  payment_method text,
  created_at     timestamptz   not null default now(),
  unique (id, user_id)
);

create table if not exists public.loan_payments (
  id             uuid          primary key default gen_random_uuid(),
  user_id        uuid          not null references auth.users(id) on delete cascade,
  loan_id        uuid          not null,
  amount         numeric(12,2) not null check (amount > 0),
  paid_on        date          not null,
  payment_method text,
  created_at     timestamptz   not null default now(),
  -- Both columns, so a repayment can only ever sit under its owner's own loan.
  foreign key (loan_id, user_id) references public.loans (id, user_id) on delete cascade
);

create index if not exists loans_user_idx on public.loans (user_id);
create index if not exists loan_payments_loan_idx on public.loan_payments (loan_id, user_id);
create index if not exists loan_payments_user_idx on public.loan_payments (user_id);

-- -------------------------------------------------------- money coming in --
--
-- One row for a salary, not one for each month: later payments are worked out
-- from the first day and how often it repeats.

create table if not exists public.incomes (
  id             uuid          primary key default gen_random_uuid(),
  user_id        uuid          not null references auth.users(id) on delete cascade,
  name           text          not null check (char_length(name) between 1 and 80),
  amount         numeric(12,2) not null check (amount > 0),
  currency       text          not null default 'INR',
  starts_on      date          not null,
  repeats        text          not null default 'once'
                               check (repeats in ('once', 'weekly', 'monthly', 'yearly')),
  /* The first day it no longer comes. */
  ended_on       date,
  payment_method text,
  created_at     timestamptz   not null default now()
);

-- The day of the month it comes, when starts_on is a shorter month's last day.
alter table public.incomes add column if not exists anchor_day smallint
  check (anchor_day between 1 and 31);

create index if not exists incomes_user_idx on public.incomes (user_id);

-- The same four rules for all three: people see and change their own rows only.
do $$
declare
  t text;
begin
  foreach t in array array['loans', 'loan_payments', 'incomes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: own rows" on public.%I', t, t);
    execute format(
      'create policy "%s: own rows" on public.%I for all to authenticated
         using (auth.uid() = user_id) with check (auth.uid() = user_id)', t, t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

grant update (person, direction, amount, currency, given_on, due_on, payment_method)
  on public.loans to authenticated;
grant update (name, amount, currency, starts_on, repeats, ended_on, payment_method, anchor_day)
  on public.incomes to authenticated;

-- ------------------------------------------ several banks, and card bills --
--
-- On a card, `balance` is what is owed. `bank_id` says a UPI app or a debit
-- card pays straight from that bank. The key covers user_id as well, so it can
-- only ever point at the same person's own bank.

alter table public.payment_methods add column if not exists due_day smallint
  check (due_day between 1 and 31);
alter table public.payment_methods add column if not exists bank_id uuid;

create unique index if not exists payment_methods_owner_idx
  on public.payment_methods (id, user_id);

alter table public.payment_methods drop constraint if exists payment_methods_bank_fkey;
alter table public.payment_methods add constraint payment_methods_bank_fkey
  foreign key (bank_id, user_id) references public.payment_methods (id, user_id)
  on delete set null (bank_id);

grant update (due_day, bank_id) on public.payment_methods to authenticated;

-- ------------------------------------------------------------ money moved --
--
-- Cash from an ATM, a card bill, one bank to another. It is not spending, so it
-- lives apart from expenses: a card bill counted there would count twice.

create table if not exists public.transfers (
  id          uuid          primary key default gen_random_uuid(),
  user_id     uuid          not null references auth.users(id) on delete cascade,
  from_method text          not null check (char_length(from_method) between 1 and 40),
  to_method   text          not null check (char_length(to_method) between 1 and 40),
  amount      numeric(12,2) not null check (amount > 0),
  currency    text          not null default 'INR',
  moved_on    date          not null,
  created_at  timestamptz   not null default now(),
  check (from_method <> to_method)
);

create index if not exists transfers_user_idx on public.transfers (user_id, moved_on desc);

alter table public.transfers enable row level security;

drop policy if exists "transfers: own rows" on public.transfers;
create policy "transfers: own rows" on public.transfers for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.transfers from anon, authenticated;
grant select, delete on public.transfers to authenticated;
grant insert (user_id, from_method, to_method, amount, currency, moved_on)
  on public.transfers to authenticated;

-- -------------------------- more places to keep money, and more about a card --
--
-- `held` is other people's money, such as a business pool. It sits in the bank
-- `bank_id` points to and is taken off what its owner has.
--
-- On a credit card `balance` is everything owed. `billed` is the part of it on
-- the last bill, and `min_due` the least that bill accepts. `cost` is what was
-- put into an investment, whose value today is its balance.

alter table public.payment_methods drop constraint if exists payment_methods_kind_check;
alter table public.payment_methods add constraint payment_methods_kind_check
  check (kind in ('cash', 'upi', 'card', 'bank', 'wallet', 'savings', 'invested', 'held'));

alter table public.payment_methods add column if not exists statement_day smallint
  check (statement_day between 1 and 31);
alter table public.payment_methods add column if not exists credit_limit numeric(12,2)
  check (credit_limit > 0);
alter table public.payment_methods add column if not exists billed numeric(12,2) check (billed >= 0);
alter table public.payment_methods add column if not exists min_due numeric(12,2) check (min_due >= 0);
alter table public.payment_methods add column if not exists cost numeric(12,2) check (cost >= 0);

grant update (statement_day, credit_limit, billed, min_due, cost)
  on public.payment_methods to authenticated;

-- --------------------------------------------------------------- instalments --
--
-- The day of the last payment. Null means it goes on until it is cancelled.

alter table public.subscriptions add column if not exists last_on date;

-- ---------------------------------------------------- left out of the totals --
--
-- Still moves the money it was paid with, but is not counted as spending or
-- income. `sure` is false for money that may not come.

alter table public.expenses add column if not exists excluded boolean not null default false;
alter table public.incomes  add column if not exists excluded boolean not null default false;
alter table public.incomes  add column if not exists sure     boolean not null default true;

grant insert (excluded), update (excluded) on public.expenses to authenticated;
grant update (excluded, sure) on public.incomes to authenticated;

-- --------------------------------------- what a loan was for, such as a trip --

alter table public.loans add column if not exists note text check (char_length(note) <= 80);

grant update (note) on public.loans to authenticated;

-- ---------------------------------------------------- nothing is saved twice --
--
-- The app picks the id of a new row and sends the same one when it tries again,
-- so a save whose answer was lost on a bad connection cannot be made twice.

grant insert (id) on public.expenses  to authenticated;
grant insert (id) on public.transfers to authenticated;

-- --------------------------------------------- small corrections people need --
--
-- `posted_on` is the day a bank counted a card payment, when that was later than
-- the day it was made. It decides which bill it is on. `closed_on` is the day
-- someone gave up on a loan that will not be paid back.

alter table public.expenses add column if not exists posted_on date;
alter table public.loans    add column if not exists closed_on date;

grant insert (posted_on), update (posted_on) on public.expenses to authenticated;
-- Every field of a spend is sent when it is edited, this one included.
grant update (message_id) on public.expenses to authenticated;
grant update (closed_on) on public.loans to authenticated;

-- ------------------------------------------ history, and putting things back --
--
-- Every change and deletion is kept for 90 days, written by the database so no
-- version of the app can forget to. Its owner can read it and nobody can edit it.

create table if not exists public.history (
  id        bigint      generated always as identity primary key,
  user_id   uuid        not null references auth.users(id) on delete cascade,
  item      text        not null,
  item_id   uuid        not null,
  action    text        not null check (action in ('changed', 'deleted')),
  before    jsonb       not null,
  after     jsonb,
  at        timestamptz not null default now(),
  undone_at timestamptz
);

create index if not exists history_user_idx on public.history (user_id, id desc);

alter table public.history enable row level security;
drop policy if exists "history: read own" on public.history;
create policy "history: read own" on public.history for select to authenticated
  using (auth.uid() = user_id);
revoke all on public.history from anon, authenticated;
grant select on public.history to authenticated;

create or replace function public.keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then
    return null;
  end if;
  -- Deleting an account deletes its rows too, and nothing of it may be kept.
  if not exists (select 1 from auth.users where id = old.user_id) then
    return null;
  end if;
  insert into public.history (user_id, item, item_id, action, before, after)
  values (
    old.user_id, tg_table_name, old.id, case tg_op when 'UPDATE' then 'changed' else 'deleted' end,
    to_jsonb(old), case tg_op when 'UPDATE' then to_jsonb(new) end
  );
  delete from public.history where user_id = old.user_id and at < now() - interval '90 days';
  return null;
end;
$$;

revoke all on function public.keep_history() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['subscriptions', 'expenses', 'incomes', 'loans', 'loan_payments', 'transfers', 'payment_methods'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_keep_history', t);
    execute format(
      'create trigger %I after update or delete on public.%I
         for each row execute function public.keep_history()', t || '_keep_history', t);
  end loop;
end;
$$;

-- Puts one row back exactly as it was, its original time included, because the
-- wallet compares that with when a balance was set.
create or replace function public.undo_change(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h    public.history;
  cols text;
  put  integer;
begin
  select * into h from public.history
    where id = p_id and user_id = auth.uid() and undone_at is null
    for update;
  if not found then
    raise exception 'This was already undone.';
  end if;

  if h.action = 'deleted' then
    execute format(
      'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
      h.item, h.item) using h.before;
    get diagnostics put = row_count;
    if put = 0 then
      raise exception 'There is another one like it now. Remove that first.';
    end if;
    -- A deleted loan took its repayments with it, in the same moment.
    if h.item = 'loans' then
      insert into public.loan_payments
        select r.* from public.history p, jsonb_populate_record(null::public.loan_payments, p.before) r
        where p.user_id = h.user_id and p.item = 'loan_payments' and p.action = 'deleted'
          and p.at = h.at and (p.before ->> 'loan_id')::uuid = h.item_id
        on conflict do nothing;
      update public.history set undone_at = now()
        where user_id = h.user_id and item = 'loan_payments' and at = h.at
          and (before ->> 'loan_id')::uuid = h.item_id;
    end if;
    -- A deleted bank let go of the cards and apps that pay from it.
    if h.item = 'payment_methods' then
      update public.payment_methods m set bank_id = h.item_id
        from public.history p
        where p.user_id = h.user_id and p.item = 'payment_methods' and p.action = 'changed'
          and p.at = h.at and (p.before ->> 'bank_id')::uuid = h.item_id
          and m.id = p.item_id and m.user_id = h.user_id and m.bank_id is null;
      update public.history set undone_at = now()
        where user_id = h.user_id and item = 'payment_methods' and action = 'changed' and at = h.at
          and (before ->> 'bank_id')::uuid = h.item_id;
    end if;
  else
    -- Only what this change touched, so anything changed since stays.
    select string_agg(quote_ident(attname), ', ') into cols from pg_catalog.pg_attribute
      where attrelid = format('public.%I', h.item)::regclass and attnum > 0 and not attisdropped
        and attname not in ('id', 'user_id', 'created_at')
        and (h.before -> attname::text) is distinct from (h.after -> attname::text);
    execute format(
      'update public.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1))
         where id = $2 and user_id = $3', h.item, cols) using h.before, h.item_id, h.user_id;
    get diagnostics put = row_count;
    if put = 0 then
      raise exception 'This was deleted since. Put that back first.';
    end if;
  end if;
  update public.history set undone_at = now() where id = h.id;
end;
$$;

revoke all on function public.undo_change(bigint) from public, anon;
grant execute on function public.undo_change(bigint) to authenticated;
