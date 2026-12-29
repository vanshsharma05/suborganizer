-- Changing a spend was refused.
--
-- The app sends every field of a spend when it is edited, the payment number of
-- a screenshot included, and that one could only be set when adding. The
-- "update own" policy still keeps everyone to their own rows.

grant update (message_id) on public.expenses to authenticated;
