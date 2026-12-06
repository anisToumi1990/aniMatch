-- Coaching subscription (Stripe Billing, test mode for now): one subscription per user,
-- covering every match. Entitlement = a subscription with status 'active' or 'trialing'.
-- Subscribers get every match unlocked (no €1.99) and the coaching plans
-- (20261206100100_coaching.sql).
--
--   billing_customers            user -> Stripe customer (one each) and whether the 7-day
--                                trial was used. Written by the Edge Functions (service role).
--   subscriptions                one row per Stripe subscription, kept in sync by the
--                                stripe-webhook Edge Function (record_subscription).
--   has_coaching_subscription()  internal: is this user entitled right now?
--   match_is_unlocked()          now also true for subscribers. get_my_matches() and
--                                get_personal_insights() use it, so both unlock every match
--                                for subscribers without changing their signatures.
--   get_my_subscription()        the caller's status for the app (Account menu, paywall).
--
-- Clients can read their own rows and nothing else; there are no client writes.
-- Run in the Supabase SQL editor after 20261205100000_match_unlocks.sql.

begin;

-------------------------------------------------------------------------------
-- 1. Tables
-------------------------------------------------------------------------------

create table if not exists public.billing_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text not null unique,
  -- One free trial per user, ever (set when a subscription with a trial is recorded).
  trial_used boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.billing_customers is
  'Stripe customer per user, and whether the free trial was used. Written by Edge Functions only.';

create table if not exists public.subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  status text not null check (status in (
    'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'
  )),
  price_id text,
  billing_interval text check (billing_interval in ('month', 'year')),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  trial_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.subscriptions is
  'Coaching subscriptions, synced from Stripe by the stripe-webhook Edge Function. Entitled = status active or trialing.';

create index if not exists subscriptions_user_idx on public.subscriptions (user_id);

alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;

drop policy if exists "Users can read their own billing customer" on public.billing_customers;
create policy "Users can read their own billing customer"
  on public.billing_customers for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own subscriptions" on public.subscriptions;
create policy "Users can read their own subscriptions"
  on public.subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

revoke all on public.billing_customers from public, anon, authenticated;
revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.billing_customers to authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert, update on public.billing_customers to service_role;
grant select, insert, update on public.subscriptions to service_role;

-------------------------------------------------------------------------------
-- 2. Entitlement (internal)
-------------------------------------------------------------------------------

create or replace function public.has_coaching_subscription(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and exists (
    select 1 from public.subscriptions s
    where s.user_id = p_user_id
      and s.status in ('active', 'trialing')
  );
$$;

comment on function public.has_coaching_subscription(uuid) is
  'Internal: true when the user has an active or trialing coaching subscription.';

revoke execute on function public.has_coaching_subscription(uuid) from public, anon, authenticated;
grant execute on function public.has_coaching_subscription(uuid) to service_role;

-- Paid match details: a payment for this match, or a subscription (every match).
create or replace function public.match_is_unlocked(p_result_id bigint, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and (
    exists (
      select 1 from public.match_unlocks u
      where u.compatibility_result_id = p_result_id
        and u.user_id = p_user_id
    )
    or public.has_coaching_subscription(p_user_id)
  );
$$;

revoke execute on function public.match_is_unlocked(bigint, uuid) from public, anon, authenticated;
grant execute on function public.match_is_unlocked(bigint, uuid) to service_role;

comment on function public.get_my_matches() is
  'The caller''s matches. Scores and areas only for matches the caller has unlocked (match_unlocks, or a coaching subscription).';
comment on function public.get_personal_insights(bigint) is
  'Insights for one of the caller''s matches; null unless unlocked (match_unlocks, or a coaching subscription).';

-------------------------------------------------------------------------------
-- 3. Writes from the Edge Functions (service role only)
-------------------------------------------------------------------------------

-- create-subscription-checkout: links the user to their Stripe customer. If the user
-- already has one (a parallel request won), keeps it and returns it.
create or replace function public.record_billing_customer(p_user_id uuid, p_customer_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer text;
begin
  if p_user_id is null or coalesce(p_customer_id, '') !~ '^cus_' then
    raise exception 'record_billing_customer: invalid arguments' using errcode = '22023';
  end if;

  insert into public.billing_customers (user_id, stripe_customer_id)
  values (p_user_id, p_customer_id)
  on conflict (user_id) do nothing;

  select stripe_customer_id into v_customer from public.billing_customers where user_id = p_user_id;
  return v_customer;
end;
$$;

revoke execute on function public.record_billing_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.record_billing_customer(uuid, text) to service_role;

-- stripe-webhook: stores the subscription's current state, as fetched from Stripe (so
-- events arriving out of order can't store an older state). Idempotent.
create or replace function public.record_subscription(
  p_user_id uuid,
  p_customer_id text,
  p_subscription_id text,
  p_status text,
  p_price_id text,
  p_interval text,
  p_current_period_end timestamptz,
  p_cancel_at_period_end boolean,
  p_trial_end timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or coalesce(p_subscription_id, '') !~ '^sub_' or coalesce(p_customer_id, '') !~ '^cus_' then
    raise exception 'record_subscription: invalid arguments' using errcode = '22023';
  end if;

  -- A subscription belongs to the user it was created for, for good.
  if exists (
    select 1 from public.subscriptions s
    where s.stripe_subscription_id = p_subscription_id and s.user_id <> p_user_id
  ) then
    raise exception 'record_subscription: % belongs to another user', p_subscription_id using errcode = '42501';
  end if;

  insert into public.billing_customers (user_id, stripe_customer_id)
  values (p_user_id, p_customer_id)
  on conflict (user_id) do nothing;

  insert into public.subscriptions as s (
    user_id, stripe_customer_id, stripe_subscription_id, status, price_id, billing_interval,
    current_period_end, cancel_at_period_end, trial_end
  )
  values (
    p_user_id, p_customer_id, p_subscription_id, p_status, p_price_id,
    case when p_interval in ('month', 'year') then p_interval end,
    p_current_period_end, coalesce(p_cancel_at_period_end, false), p_trial_end
  )
  on conflict (stripe_subscription_id) do update set
    status = excluded.status,
    price_id = excluded.price_id,
    billing_interval = excluded.billing_interval,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    trial_end = excluded.trial_end,
    updated_at = now();

  if p_trial_end is not null then
    update public.billing_customers
    set trial_used = true, updated_at = now()
    where user_id = p_user_id and not trial_used;
  end if;
end;
$$;

revoke execute on function public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)
  to service_role;

-------------------------------------------------------------------------------
-- 4. get_my_subscription(): the caller's status
-------------------------------------------------------------------------------

create or replace function public.get_my_subscription()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_sub record;
  v_customer record;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.stripe_customer_id, c.trial_used into v_customer
  from public.billing_customers c where c.user_id = v_uid;

  -- The entitled one first, else the most recent.
  select s.status, s.billing_interval, s.current_period_end, s.cancel_at_period_end, s.trial_end
  into v_sub
  from public.subscriptions s
  where s.user_id = v_uid
  order by (s.status in ('active', 'trialing')) desc, s.updated_at desc
  limit 1;

  return jsonb_build_object(
    'is_active', public.has_coaching_subscription(v_uid),
    'status', v_sub.status,
    'interval', v_sub.billing_interval,
    'current_period_end', v_sub.current_period_end,
    'cancel_at_period_end', coalesce(v_sub.cancel_at_period_end, false),
    'trial_end', v_sub.trial_end,
    'has_billing_account', v_customer.stripe_customer_id is not null,
    'trial_used', coalesce(v_customer.trial_used, false) or exists (
      select 1 from public.subscriptions s where s.user_id = v_uid and s.trial_end is not null
    )
  );
end;
$$;

revoke execute on function public.get_my_subscription() from public, anon;
grant execute on function public.get_my_subscription() to authenticated;

-------------------------------------------------------------------------------
-- 5. Check
-------------------------------------------------------------------------------

do $$
declare
  v_table text;
  v_function text;
begin
  foreach v_table in array array['public.billing_customers', 'public.subscriptions'] loop
    if has_table_privilege('authenticated', v_table, 'INSERT')
      or has_table_privilege('authenticated', v_table, 'UPDATE')
      or has_table_privilege('authenticated', v_table, 'DELETE') then
      raise exception 'subscriptions: clients must not write %', v_table;
    end if;
    if has_table_privilege('anon', v_table, 'SELECT') then
      raise exception 'subscriptions: anon must not read %', v_table;
    end if;
    if not (select relrowsecurity from pg_class where oid = v_table::regclass) then
      raise exception 'subscriptions: RLS is off on %', v_table;
    end if;
  end loop;

  foreach v_function in array array[
    'public.has_coaching_subscription(uuid)',
    'public.match_is_unlocked(bigint, uuid)',
    'public.record_billing_customer(uuid, text)',
    'public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)'
  ] loop
    if has_function_privilege('authenticated', v_function, 'EXECUTE')
      or has_function_privilege('anon', v_function, 'EXECUTE') then
      raise exception 'subscriptions: clients must not execute %', v_function;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.get_my_subscription()', 'EXECUTE') then
    raise exception 'subscriptions: anon must not execute get_my_subscription()';
  end if;

  if exists (
    select 1 from pg_proc p
    where p.oid in (
      'public.has_coaching_subscription(uuid)'::regprocedure,
      'public.match_is_unlocked(bigint, uuid)'::regprocedure,
      'public.record_billing_customer(uuid, text)'::regprocedure,
      'public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)'::regprocedure,
      'public.get_my_subscription()'::regprocedure
    )
    and not coalesce(p.proconfig @> array['search_path=public'], false)
  ) then
    raise exception 'subscriptions: a function is missing search_path = public';
  end if;
end;
$$;

commit;
