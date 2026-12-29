-- Undo puts back exactly what was there.
--
-- Undoing a balance stamped it with the time of the undo, so whatever was spent
-- since it was first set was forgotten. Undoing "Started again" gave a stopped
-- subscription a new last day. Undoing an old change also took back every later
-- one, and bringing a deleted bank back left its cards pointing nowhere.
--
-- Also: going from a price a month to a price a year is not a price rise.
--
-- Replaces four functions and touches no rows.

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

create or replace function public.log_price_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Currency is part of the test: changing ₹649 to $649 leaves the number alone
  -- and is an 84x change to what someone pays.
  --
  -- A price a month and a price a year are not the same thing gone up, so a
  -- change of how often it is paid is not a change of price.
  if new.billing_cycle = old.billing_cycle
     and (new.amount is distinct from old.amount or new.currency is distinct from old.currency) then
    insert into public.price_changes
      (subscription_id, user_id, old_amount, new_amount, old_currency, currency)
    values
      (new.id, new.user_id, old.amount, new.amount, old.currency, new.currency);
  end if;

  return new;
end;
$$;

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
  end if;
  update public.history set undone_at = now() where id = h.id;
end;
$$;
