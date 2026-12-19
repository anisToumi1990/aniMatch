-- Purchase consents: the buyer's agreement to start access right away and lose the 14-day
-- right of withdrawal (EU digital content rule), stored with every Stripe Checkout.
--
--   purchase_consents   one row per Checkout Session (match unlock or coaching subscription):
--                       user, kind, match (for unlocks), the Stripe session id, when the user
--                       ticked the box (accepted_at) and the version of the wording. Users can
--                       read their own rows; only the Edge Functions (service role) write, right
--                       after creating the Checkout Session and before returning its URL.
--   delete_account_data()  re-issued from 20261216100000_delete_account.sql with one more line:
--                       the user's purchase_consents are deleted with the account.
--
-- Run in the Supabase SQL editor after 20261216100000_delete_account.sql.

begin;

create table if not exists public.purchase_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('match_unlock', 'subscription')),
  compatibility_result_id bigint references public.compatibility_results (id) on delete set null,
  stripe_checkout_session_id text not null unique,
  -- Version of the checkbox wording (constants/legal/index.ts, WITHDRAWAL_CONSENT_VERSION).
  consent_version text not null,
  accepted_at timestamptz not null,
  created_at timestamptz not null default now()
);

comment on table public.purchase_consents is
  'Agreement to immediate access and loss of the 14-day withdrawal right, one row per Stripe Checkout Session. Written by the checkout Edge Functions.';

create index if not exists purchase_consents_user_idx on public.purchase_consents (user_id);

alter table public.purchase_consents enable row level security;

drop policy if exists "purchase_consents_select_own" on public.purchase_consents;
create policy "purchase_consents_select_own" on public.purchase_consents
  for select to authenticated using (user_id = auth.uid());

revoke all on public.purchase_consents from anon, authenticated;
grant select on public.purchase_consents to authenticated;
grant all on public.purchase_consents to service_role;

-- delete_account_data(): unchanged except for the purchase_consents line.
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
  delete from public.purchase_consents where user_id = p_user_id;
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

-- Self-check (raises, and so rolls back, if something is off)
do $$
begin
  if has_table_privilege('authenticated', 'public.purchase_consents', 'insert')
     or has_table_privilege('anon', 'public.purchase_consents', 'select') then
    raise exception 'self-check: clients must not write purchase_consents, anon must not read it';
  end if;
  if position('purchase_consents' in (select p.prosrc from pg_proc p
       where p.oid = 'public.delete_account_data(uuid)'::regprocedure)) = 0 then
    raise exception 'self-check: delete_account_data() does not delete purchase_consents';
  end if;
  if not ('search_path=public' = any (select unnest(p.proconfig) from pg_proc p
       where p.oid = 'public.delete_account_data(uuid)'::regprocedure)) then
    raise exception 'self-check: delete_account_data() lost its search_path';
  end if;
end;
$$;

commit;
