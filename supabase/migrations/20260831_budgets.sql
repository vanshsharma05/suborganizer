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
