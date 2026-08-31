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
