-- GO-LIVE CLEANUP: removes Stripe TEST-mode data before real money is taken.
-- NOT a migration: lives outside supabase/migrations on purpose, so it never runs automatically.
-- Run it by hand, once, AFTER the live Stripe keys / webhook are in place (docs/payments-setup.md).
--
-- What it deletes (all of it is test data today; nothing live exists yet):
--   match_unlocks        rows paid in test mode (session ids "cs_test_…")  -> those users pay again, live
--   purchase_consents    consent rows of test sessions ("cs_test_…")
--   subscriptions        every row (test subscriptions still grant free coaching + all matches)
--   billing_customers    every row (test customer ids make delete-account fail against a live key)
-- It does not touch users, matches, quiz results or any live session ("cs_live_…").
--
-- Safe by default: it ends with ROLLBACK, so the first run is a dry run. Read the counts, then
-- change the last line to COMMIT and run it again.
-- Output: the counts table is the last result. psql prints every result:
--   psql "$DATABASE_URL" -f scripts/sql/go-live-cleanup.sql
-- (The Supabase SQL editor shows only the last statement's result, which here is the counts select.)

begin;

create temp table _go_live_counts (
  tbl text not null,
  step text not null check (step in ('before', 'after')),
  n bigint not null
) on commit drop;

insert into _go_live_counts
select 'match_unlocks (test)', 'before', count(*) from public.match_unlocks where stripe_checkout_session_id like 'cs_test\_%' escape '\'
union all select 'match_unlocks (other)', 'before', count(*) from public.match_unlocks where stripe_checkout_session_id not like 'cs_test\_%' escape '\'
union all select 'purchase_consents (test)', 'before', count(*) from public.purchase_consents where stripe_checkout_session_id like 'cs_test\_%' escape '\'
union all select 'purchase_consents (other)', 'before', count(*) from public.purchase_consents where stripe_checkout_session_id not like 'cs_test\_%' escape '\'
union all select 'subscriptions', 'before', count(*) from public.subscriptions
union all select 'billing_customers', 'before', count(*) from public.billing_customers;

delete from public.match_unlocks     where stripe_checkout_session_id like 'cs_test\_%' escape '\';
delete from public.purchase_consents where stripe_checkout_session_id like 'cs_test\_%' escape '\';
delete from public.subscriptions;
delete from public.billing_customers;

insert into _go_live_counts
select 'match_unlocks (test)', 'after', count(*) from public.match_unlocks where stripe_checkout_session_id like 'cs_test\_%' escape '\'
union all select 'match_unlocks (other)', 'after', count(*) from public.match_unlocks where stripe_checkout_session_id not like 'cs_test\_%' escape '\'
union all select 'purchase_consents (test)', 'after', count(*) from public.purchase_consents where stripe_checkout_session_id like 'cs_test\_%' escape '\'
union all select 'purchase_consents (other)', 'after', count(*) from public.purchase_consents where stripe_checkout_session_id not like 'cs_test\_%' escape '\'
union all select 'subscriptions', 'after', count(*) from public.subscriptions
union all select 'billing_customers', 'after', count(*) from public.billing_customers;

-- Expected after: every "(test)" row, subscriptions and billing_customers at 0; "(other)" unchanged.
select tbl,
       max(n) filter (where step = 'before') as before,
       max(n) filter (where step = 'after')  as after
from _go_live_counts
group by tbl
order by tbl;

rollback;  -- <- change to COMMIT; once the counts look right
