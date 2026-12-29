-- Several banks, card bills and money moved between them. Only adds.

-- 1. Which bank something comes out of, and when a card is due ----------------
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

-- 2. Money moved --------------------------------------------------------------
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
