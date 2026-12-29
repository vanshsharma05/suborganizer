-- Card bills, savings, investments, money held for others, instalments and
-- shared costs. Everything only adds.

-- 1. More places to keep money, and more about a card -------------------------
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

-- 2. Instalments --------------------------------------------------------------
--
-- The day of the last payment. Null means it goes on until it is cancelled.

alter table public.subscriptions add column if not exists last_on date;

-- 3. Left out of the totals ---------------------------------------------------
--
-- Still moves the money it was paid with, but is not counted as spending or
-- income. `sure` is false for money that may not come.

alter table public.expenses add column if not exists excluded boolean not null default false;
alter table public.incomes  add column if not exists excluded boolean not null default false;
alter table public.incomes  add column if not exists sure     boolean not null default true;

grant insert (excluded), update (excluded) on public.expenses to authenticated;
grant update (excluded, sure) on public.incomes to authenticated;

-- 4. What a loan was for, such as a trip --------------------------------------

alter table public.loans add column if not exists note text check (char_length(note) <= 80);

grant update (note) on public.loans to authenticated;

-- 5. Nothing is saved twice ---------------------------------------------------
--
-- The app picks the id of a new row and sends the same one when it tries again,
-- so a save whose answer was lost on a bad connection cannot be made twice.

grant insert (id) on public.expenses  to authenticated;
grant insert (id) on public.transfers to authenticated;

-- 6. Small corrections people need --------------------------------------------
--
-- `posted_on` is the day a bank counted a card payment, when that was later than
-- the day it was made. It decides which bill it is on. `closed_on` is the day
-- someone gave up on a loan that will not be paid back.

alter table public.expenses add column if not exists posted_on date;
alter table public.loans    add column if not exists closed_on date;

grant insert (posted_on), update (posted_on) on public.expenses to authenticated;
grant update (closed_on) on public.loans to authenticated;

-- 7. History, and putting things back -----------------------------------------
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
  else
    select string_agg(quote_ident(attname), ', ') into cols from pg_catalog.pg_attribute
      where attrelid = format('public.%I', h.item)::regclass and attnum > 0 and not attisdropped
        and attname not in ('id', 'user_id', 'created_at');
    execute format(
      'update public.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1))
         where id = $2 and user_id = $3', h.item, cols) using h.before, h.item_id, h.user_id;
  end if;
  update public.history set undone_at = now() where id = h.id;
end;
$$;

revoke all on function public.undo_change(bigint) from public, anon;
grant execute on function public.undo_change(bigint) to authenticated;
