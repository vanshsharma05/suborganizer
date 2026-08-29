-- ============================================================================
-- price_changes: record the currency the OLD amount was in
--
-- The bug this fixes, in one sentence: price_changes stores two amounts and one
-- currency, so a row where the currency changed describes two different
-- currencies with one label, and every reader treats the pair as comparable.
--
-- How it fires. The Gmail scan guesses a currency from a receipt and sometimes
-- guesses wrong — a USD receipt read as INR, or the reverse. The user notices
-- "$9.99" on a subscription they pay ₹799 for and corrects it. That edit changes
-- both amount and currency in one update, and the trigger writes:
--
--     old_amount = 9.99      new_amount = 799      currency = 'INR'
--
-- findPriceRises in src/price-watch.ts then computes delta = 789.01 against an
-- old_amount of 9.99, which is a 7898% increase, and reports it as the headline
-- of the price-rise alert: "Netflix went up 7898% — that is ₹9,468 a year."
--
-- Nothing about that is true. It is also the worst possible place for the app to
-- be wrong, because the one thing SubOrganizer sells is being right about money.
--
-- Not yet fired in production: 0 rows in price_changes, though two currencies
-- are already in use across 9 subscriptions. It is waiting, not absent.
--
-- The second, quieter half: the trigger fired `after update of amount`, so a
-- currency correction that left the number alone — ₹649 read as $649, which is
-- an 84x error — logged nothing at all.
--
-- Safe to run more than once. Also folded into schema.sql, which stays the
-- source of truth; this file exists so the change can be reviewed on its own.
-- ============================================================================

-- The currency `old_amount` was denominated in. Nullable because rows written
-- before this migration genuinely do not know, and guessing would be worse than
-- admitting it: a null here means "assume unchanged", which is what those rows
-- were built on.
alter table public.price_changes
  add column if not exists old_currency text;

-- Existing rows predate any currency change being recorded, so the old currency
-- is the same as the new one by construction.
update public.price_changes
   set old_currency = currency
 where old_currency is null;

create or replace function public.log_price_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- `is distinct from` rather than <> so a null on either side still compares.
  --
  -- Currency is now part of the test, not just part of the payload. A change of
  -- currency alone is a real change to what the user pays and used to be
  -- invisible here.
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

-- `of amount, currency` — the trigger has to be woken by either column, or the
-- currency test above can never run.
create trigger subscriptions_log_price_change
  after update of amount, currency on public.subscriptions
  for each row execute function public.log_price_change();
