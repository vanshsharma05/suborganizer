-- ============================================================================
-- SubOrganizer — Supabase schema
--
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to run more than once.
--
-- Replaces the deleted FastAPI + MongoDB backend. The important difference is
-- Row Level Security: the old server filtered by user_id by hand in every
-- query, so one forgotten filter would have leaked another user's data. Here
-- Postgres enforces ownership, so that class of bug cannot happen.
-- ============================================================================


-- ---------------------------------------------------------------- profiles --
-- One row per user, created automatically on signup by the trigger at the
-- bottom of this file. Holds the fields Supabase's own auth.users table does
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
-- and purchases.tsx reads `pro = isProFor(owned) || Boolean(user?.is_pro)`,
-- so the paywall opens. One request, no purchase.
--
-- Column privileges are the part of the permission system that does apply to
-- columns. Name and currency are genuinely the user's to change; is_pro, id and
-- created_at are not.
--
-- What this costs: the mirror in purchases.tsx that copies a store purchase back
-- onto the profile now fails. That is already handled — the write is wrapped in
-- .catch() and commented "purely an optimisation … a failure here costs nothing
-- the next launch will not fix", because Play and Apple hold the durable
-- receipt. Paying users keep Pro through the store; what they lose is being Pro
-- on a fresh install a second or two before the store answers.
--
-- What this is NOT: server-side verification. Nothing here checks a receipt.
-- The honest fix is an edge function that validates the Play/App Store token and
-- writes is_pro with the service role, and until that exists is_pro can only be
-- granted by hand in the dashboard. That is the right trade while nothing is on
-- sale yet, and it must be revisited before monetisation goes live.
-- One trap this sets for later: a column added to profiles after this runs is
-- NOT writable by the client until it is named below. That fails closed, which
-- is the right direction, but it fails *quietly* — the update returns success
-- having ignored the column. Anyone adding a user-editable field to profiles has
-- to add it here too.
revoke update on public.profiles from anon, authenticated;
grant  update (name, primary_currency) on public.profiles to authenticated;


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
-- Packed as `kind|brand|last4|autopay` rather than jsonb, so the column can be
-- read and filtered by anything without a migration to a structured type, and
-- so a row written by an older client still parses. See
-- src/gmail/payment-method.ts.
--
-- The store cases matter most. A subscription bought through the App Store or
-- Play cannot be cancelled on the merchant's website at all, and sending
-- somebody to adobe.com when Apple holds the mandate wastes their afternoon.
--
-- Nullable, and every caller copes with it being absent, so the app works
-- unchanged against a database where this has not been run.
alter table public.subscriptions
  add column if not exists payment_method text;

-- The app's hottest read is "my subs, soonest renewal first" (dashboard,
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


-- ----------------------------------------------------------- price changes --
-- Every amount change, so the app can say "Netflix went from ₹649 to ₹799 —
-- that is ₹1,800 a year" instead of silently showing the new figure.
--
-- Written by a trigger rather than by the app: the amount is edited from the
-- form, from the Gmail scan's reconcile step, and potentially from anywhere
-- else later. A trigger cannot be forgotten by a caller.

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

create or replace function public.log_price_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- `is distinct from` rather than <> so a null on either side still compares.
  --
  -- Currency is part of the test, not just the payload: changing ₹649 to $649
  -- leaves the number alone and is an 84x change to what the user pays, and
  -- used to log nothing at all.
  if new.amount is distinct from old.amount
     or new.currency is distinct from old.currency then
    insert into public.price_changes
      (subscription_id, user_id, old_amount, new_amount, old_currency, currency)
    values
      (new.id, new.user_id, old.amount, new.amount, old.currency, new.currency);
  end if;

  return new;
end;
$$;

drop trigger if exists subscriptions_log_price_change on public.subscriptions;

create trigger subscriptions_log_price_change
  after update of amount, currency on public.subscriptions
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
-- caller, so a signed-in user can only ever delete themselves. profiles,
-- subscriptions and price_changes all cascade from auth.users, so this one
-- statement takes the lot.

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


-- ---------------------------------------------------------------- expenses --
-- One-off spending, alongside the recurring kind.
--
-- The app has always thrown this data away on purpose. `IGNORED_DOMAINS` drops
-- every bank and card issuer at the Gmail query, and `isBankingNoise()` drops
-- whatever slips past, because a card statement and a subscription charge look
-- identical on the signals a subscription scanner reads — both arrive monthly,
-- both state an amount, both say "payment received".
--
-- That filtering stays exactly as it is. This table is the other side of it:
-- the same mail, read for what it actually is. A debit alert is a poor
-- subscription and an excellent expense.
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

  -- "HDFC Visa ·4417", "Google Pay", "Paytm Wallet". Free text on purpose:
  -- src/gmail/payment-method.ts already builds these labels for subscriptions
  -- and there is no reason for the two to disagree about how a card is named.
  payment_method  text,

  source          text          not null default 'manual'
                    check (source in ('manual', 'gmail')),

  -- The Gmail message this came from. The unique index below is what stops a
  -- second scan importing the same debit twice: message ids are stable, and a
  -- bank sends one mail per transaction, so the id *is* the transaction key.
  -- Null for manual entries, and the index ignores nulls.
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

-- Dedupe. Partial, so the thousands of manual rows with a null message_id do
-- not collide with each other — a plain unique index treats nulls as distinct
-- in Postgres, but being explicit costs nothing and says what is meant.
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

-- Column privileges, matching the treatment `is_pro` got on profiles: the
-- client may write everything it legitimately owns, and nothing else. id,
-- user_id and created_at are set by defaults and by RLS, never by the app.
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
  -- Off by default: most people think of a budget as discretionary spending,
  -- and a ₹5,000 food budget should not be eaten by Netflix. The dashboard
  -- shows committed subscription cost separately either way.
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
