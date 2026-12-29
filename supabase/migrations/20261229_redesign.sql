-- Version 2.0. Everything here only adds, so older installed versions of the
-- app keep working against the same database.

-- 1. When a subscription stopped ---------------------------------------------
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
  elsif old.status = 'active' then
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

-- 2. How someone pays ---------------------------------------------------------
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
  new.balance_at := case when new.balance is null then null else now() end;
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

-- 3. Work expenses ------------------------------------------------------------
--
-- Marks a payment to claim back or to count against tax.

alter table public.expenses      add column if not exists for_work boolean not null default false;
alter table public.subscriptions add column if not exists for_work boolean not null default false;

grant insert (for_work), update (for_work) on public.expenses to authenticated;

-- 4. Budgets can be changed ---------------------------------------------------
--
-- Saving over an existing budget sets every column sent, user_id included, and
-- the update grant left that one out, so the save was refused. The "update own"
-- policy still stops a row being handed to anyone else.

grant update (user_id) on public.budgets to authenticated;

-- 5. Money lent and borrowed --------------------------------------------------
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

-- 6. Money coming in ----------------------------------------------------------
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
grant update (name, amount, currency, starts_on, repeats, ended_on, payment_method)
  on public.incomes to authenticated;
