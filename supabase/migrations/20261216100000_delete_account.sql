-- Delete my account (required by Apple).
--
-- The Edge Function delete-account (authenticated caller, service role inside) does:
--   1. cancel the caller's open Stripe subscriptions (before anything is deleted);
--   2. public.delete_account_data(user): everything below, in ONE transaction, so a
--      failure rolls it all back (no half-deleted account);
--   3. auth.admin.deleteUser(user);
--   4. a confirmation email via Resend (a failure there is only logged).
-- A retry after a failure in 3 finds no data left: step 2 deletes nothing and notifies
-- nobody, then 3 runs again.
--
-- This migration:
--   A. switches foreign keys from public tables to auth.users / public.profiles that
--      still block deletes (NO ACTION / RESTRICT) to ON DELETE CASCADE. The base tables
--      (profiles, invites, compatibility_results, user_quiz_results, notifications…)
--      were created in the dashboard, so their constraints are looked up here instead
--      of named. delete_account_data() deletes every row explicitly anyway; the
--      cascades are the safety net for auth.admin.deleteUser.
--   B. public.delete_account_data(uuid): SECURITY DEFINER, search_path = public,
--      service_role only.
--   C. record_subscription(): ignores (22023) users that no longer exist, so the
--      customer.subscription.deleted webhook for a deleted account doesn't fail and
--      get retried by Stripe for days.
--   D. self-check.
--
-- New notification type: account_deleted (actor_id null, data.actor_name), text in
-- constants/notificationCopy.ts. Created only here; clients still can't insert.
--
-- Run in the Supabase SQL editor. Everything is in one transaction.

begin;

-------------------------------------------------------------------------------
-- A. Foreign keys to auth.users / profiles: cascade instead of blocking deletes
-------------------------------------------------------------------------------

do $$
declare
  v_fk record;
  v_def text;
begin
  for v_fk in
    select c.oid, c.conname, c.conrelid::regclass as tbl, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
      join pg_namespace n on n.oid = c.connamespace
     where c.contype = 'f'
       and n.nspname = 'public'
       and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and c.confdeltype in ('a', 'r')  -- NO ACTION, RESTRICT
  loop
    v_def := regexp_replace(v_fk.def, '\s+ON DELETE (RESTRICT|NO ACTION)', '', 'i');
    v_def := regexp_replace(v_def, '(REFERENCES\s+\S+\s*\([^)]*\))', '\1 ON DELETE CASCADE');
    raise notice 'delete_account: %.% → %', v_fk.tbl, v_fk.conname, v_def;
    execute format('alter table %s drop constraint %I', v_fk.tbl, v_fk.conname);
    execute format('alter table %s add constraint %I %s', v_fk.tbl, v_fk.conname, v_def);
  end loop;
end;
$$;

-------------------------------------------------------------------------------
-- B. delete_account_data(user): all of one user's data, in one transaction
-------------------------------------------------------------------------------

create or replace function public.delete_account_data(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_name text;
  v_partners uuid[];
  v_invite_ids bigint[];
  v_notified integer := 0;
  v_title text;
  v_body text;
begin
  if p_user_id is null then
    raise exception 'delete_account_data: user id required' using errcode = '22023';
  end if;

  -- Two calls for the same user run one after the other.
  perform pg_advisory_xact_lock(hashtext('delete_account_data'), hashtext(p_user_id::text));

  select u.email into v_email from auth.users u where u.id = p_user_id;
  v_email := coalesce(v_email, (select p.email from public.profiles p where p.id = p_user_id));
  v_name := public.notification_first_name(p_user_id);

  -- People to tell: everyone with a match (hidden ones too) or an accepted invite.
  select coalesce(array_agg(distinct other_id), '{}') into v_partners
    from (
      select case when r.user_a_id = p_user_id then r.user_b_id else r.user_a_id end as other_id
        from public.compatibility_results r
       where r.user_a_id = p_user_id or r.user_b_id = p_user_id
      union
      select case when i.inviter_user_id = p_user_id then i.recipient_user_id else i.inviter_user_id end
        from public.invites i
       where (i.inviter_user_id = p_user_id or i.recipient_user_id = p_user_id)
         and i.status::text = 'accepted'
    ) people
   where other_id is not null and other_id <> p_user_id;

  -- Invites sent or received (also ones sent to their email before they had an account).
  select coalesce(array_agg(i.id), '{}') into v_invite_ids
    from public.invites i
   where i.inviter_user_id = p_user_id
      or i.recipient_user_id = p_user_id
      or (v_email is not null and lower(i.recipient_email) = lower(v_email));

  -- Their own rows on matches (the match deletes below cascade the other person's).
  delete from public.hidden_matches where user_id = p_user_id;
  delete from public.match_unlocks where user_id = p_user_id;
  delete from public.coaching_action_log where user_id = p_user_id;
  delete from public.coaching_checkins where user_id = p_user_id;
  delete from public.coaching_plans where user_id = p_user_id;

  -- Matches: gone for the other person too (their hidden_matches, match_unlocks and
  -- coaching plans for these matches cascade).
  delete from public.compatibility_results r
   where r.user_a_id = p_user_id
      or r.user_b_id = p_user_id
      or r.invite_id = any (v_invite_ids);

  -- Notifications to or from them, and the ones about their invites.
  delete from public.notifications n
   where n.user_id = p_user_id
      or n.actor_id = p_user_id
      or n.invite_id = any (v_invite_ids);

  delete from public.invites where id = any (v_invite_ids);

  -- Queued (unsent) invite emails to or from them.
  if v_email is not null and to_regclass('public.email_queue') is not null then
    execute 'delete from public.email_queue
              where lower(to_email) = lower($1) or lower(data->>''inviter_email'') = lower($1)'
      using v_email;
  end if;

  delete from public.user_quiz_results where user_id = p_user_id;
  delete from public.premium_interest where user_id = p_user_id;
  -- Our copies only: Stripe keeps its own customer / subscription / invoice records.
  delete from public.subscriptions where user_id = p_user_id;
  delete from public.billing_customers where user_id = p_user_id;
  delete from public.profiles where id = p_user_id;

  -- Tell the people they matched with. Same text as constants/notificationCopy.ts.
  v_title := v_name || ' is no longer on AniMatch Aura';
  v_body := 'Their account was deleted, so your match with them is gone too.';
  insert into public.notifications (user_id, type, title, body, message, link, actor_id, data)
  select partner, 'account_deleted', v_title, v_body, v_title || '. ' || v_body, null, null,
         jsonb_build_object('actor_name', v_name)
    from unnest(v_partners) as partner
   where exists (select 1 from auth.users u where u.id = partner);
  get diagnostics v_notified = row_count;

  return jsonb_build_object('first_name', v_name, 'email', v_email, 'partners_notified', v_notified);
end;
$$;

revoke execute on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;

-------------------------------------------------------------------------------
-- C. record_subscription(): same as 20261206100000_subscriptions.sql, plus a check
--    that the user still exists
-------------------------------------------------------------------------------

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

  -- Deleted account (delete-account cancels the subscription, then Stripe's
  -- customer.subscription.deleted arrives after the user is gone): nothing to store.
  -- 22023 makes stripe-webhook answer 200 "ignored", so Stripe doesn't retry.
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'record_subscription: user % no longer exists', p_user_id using errcode = '22023';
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
-- D. Self-check (raises, and so rolls back, if something is off)
-------------------------------------------------------------------------------

do $$
declare
  v_fn text;
  v_config text[];
  v_blocking text;
begin
  foreach v_fn in array array[
    'public.delete_account_data(uuid)',
    'public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)'
  ] loop
    select p.proconfig into v_config from pg_proc p where p.oid = v_fn::regprocedure;
    if v_config is null or not ('search_path=public' = any (v_config)) then
      raise exception 'self-check: % has no search_path = public', v_fn;
    end if;
    if not (select p.prosecdef from pg_proc p where p.oid = v_fn::regprocedure) then
      raise exception 'self-check: % must be SECURITY DEFINER', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute')
       or has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'self-check: clients must not execute %', v_fn;
    end if;
    if not has_function_privilege('service_role', v_fn, 'execute') then
      raise exception 'self-check: service_role must execute %', v_fn;
    end if;
  end loop;

  if position('no longer exists' in (select p.prosrc from pg_proc p
       where p.oid = 'public.record_subscription(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz)'::regprocedure)) = 0 then
    raise exception 'self-check: record_subscription() has no deleted-user check';
  end if;

  select string_agg(c.conrelid::regclass || '.' || c.conname, ', ') into v_blocking
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
   where c.contype = 'f' and n.nspname = 'public'
     and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
     and c.confdeltype in ('a', 'r');
  if v_blocking is not null then
    raise exception 'self-check: foreign keys still block account deletion: %', v_blocking;
  end if;

  -- Clients still can't insert notifications (account_deleted rows are server-side only).
  if has_table_privilege('authenticated', 'public.notifications', 'insert')
     and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notifications'
                 and cmd in ('INSERT', 'ALL')) then
    raise exception 'self-check: clients can insert notifications';
  end if;
end;
$$;

commit;
