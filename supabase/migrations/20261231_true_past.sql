-- The past stays as it was.
--
-- Moving a subscription to another card moved its old payments there too,
-- taking one up again charged the months it was cancelled for, and going from
-- monthly to yearly erased the monthly payments. Every such change is now kept
-- with the price changes, and past payments are worked out from what was true
-- on their day.
--
-- A salary on the 31st that was raised in February moved to the 28th for good,
-- so an income keeps its own day of the month as well.
--
-- An undo that could put nothing back said that it had. It now says why not.
--
-- Adds nullable columns, replaces two functions and touches no rows.

alter table public.price_changes add column if not exists old_method  text;
alter table public.price_changes add column if not exists old_status  text;
alter table public.price_changes add column if not exists old_cycle   text;
alter table public.price_changes add column if not exists old_renewal date;

alter table public.incomes add column if not exists anchor_day smallint
  check (anchor_day between 1 and 31);
grant update (anchor_day) on public.incomes to authenticated;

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
