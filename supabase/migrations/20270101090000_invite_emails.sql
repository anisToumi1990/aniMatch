-- Invite emails: when someone types an email with no account, the send-invite-email Edge
-- Function emails them the invite (Resend) and the app shows the inviter the link too.
--
-- What this migration does (run by hand in the Supabase SQL editor; it is NOT run by the PR):
--   1. invite_email_log          one row per invite email attempt: inviter, a keyed HASH of the
--                                address (never the address), status, time. Drives the limits.
--      invite_email_suppressions hashes of addresses that opted out (permanent).
--      Both: RLS on, no client access at all (service role only).
--   2. prepare_email_invite()    service role only. In one transaction (advisory locks, so
--                                parallel calls can't pass the limits) it applies the rules and
--                                creates the link invite. Rules:
--                                  - max 10 invite emails per user per 24 h
--                                  - max 30 invite emails in total per 24 h (Resend quota)
--                                  - one email per address per 90 days, from anyone
--                                  - never to an opted-out address
--                                  - never to an address that already has an account
--                                Even when no email is sent, the invite and its link are created
--                                (max 20 links per user per 24 h, as create_invite_link), so the
--                                inviter can share the link by hand. The address is stored on the
--                                invite only when an email is sent.
--   3. send_invite_notification() no longer queues email_queue rows (nothing ever read them).
--      Old rows in email_queue are NOT sent and not touched.
--   4. purge_stale_invites()     also covers email invites with a link, and prunes the log > 90 days
--                                (daily, when pg_cron runs it: see 20261219090100). prepare_email_invite()
--                                prunes it too on every call, so deletion doesn't depend on pg_cron.
--   5. delete_account_data()     also deletes the user's invite_email_log rows.
--
-- Keep the numbers equal to INVITE_EMAIL_LIMITS in supabase/functions/_shared/inviteEmail.ts.

begin;

-------------------------------------------------------------------------------
-- 1. Tables
-------------------------------------------------------------------------------

create table if not exists public.invite_email_log (
  id bigint generated always as identity primary key,
  inviter_user_id uuid not null references auth.users (id) on delete cascade,
  invite_id bigint references public.invites (id) on delete set null,
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists invite_email_log_hash_idx on public.invite_email_log (email_hash, created_at);
create index if not exists invite_email_log_inviter_idx on public.invite_email_log (inviter_user_id, created_at);
create index if not exists invite_email_log_created_idx on public.invite_email_log (created_at);

create table if not exists public.invite_email_suppressions (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

alter table public.invite_email_log enable row level security;
alter table public.invite_email_suppressions enable row level security;
revoke all on table public.invite_email_log from public, anon, authenticated;
revoke all on table public.invite_email_suppressions from public, anon, authenticated;
grant all on table public.invite_email_log to service_role;
grant all on table public.invite_email_suppressions to service_role;

comment on table public.invite_email_log is
  'One row per invite email attempt (keyed hash of the address, never the address). Service role only. Pruned after 90 days.';
comment on table public.invite_email_suppressions is
  'Keyed hashes of addresses that opted out of invite emails. Permanent. Service role only.';

-------------------------------------------------------------------------------
-- 2. prepare_email_invite(): service role only
--    returns { status, emailed, token, invite_id, log_id }
--    status: created | daily_limit | global_limit | not_emailed | has_account | already_invited
--    token / invite_id are null for has_account and already_invited.
--    Raises P0001 with hint 'rate_limited' when the user made 20 links in 24 h.
-------------------------------------------------------------------------------

create or replace function public.prepare_email_invite(
  p_inviter uuid,
  p_email text,
  p_email_hash text,
  p_relationship_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_status text := 'created';
  v_emailed boolean := false;
  v_token text;
  v_invite_id bigint;
  v_log_id bigint;
  v_expires_at timestamptz := now() + interval '14 days';
begin
  if p_inviter is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or p_email_hash is null
     or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'prepare_email_invite: bad arguments' using errcode = '22023';
  end if;
  if p_relationship_type is null or p_relationship_type not in ('lover', 'business_partner', 'family') then
    raise exception 'Unknown relationship type' using errcode = '22023';
  end if;

  -- One at a time overall: the global cap and the per-address rule need a stable count.
  perform pg_advisory_xact_lock(hashtext('prepare_email_invite'));

  -- Hashes older than 90 days are not needed by any rule: delete them here too, so the promise
  -- in the privacy policy holds even when the daily pg_cron purge is not scheduled.
  delete from public.invite_email_log where created_at < now() - interval '90 days';

  if exists (select 1 from public.profiles p where lower(p.email) = v_email) then
    return jsonb_build_object('status', 'has_account', 'emailed', false);
  end if;

  if exists (
    select 1 from public.invites i
     where i.inviter_user_id = p_inviter
       and lower(i.recipient_email) = v_email
       and i.token_hash is not null
  ) then
    return jsonb_build_object('status', 'already_invited', 'emailed', false);
  end if;

  -- Same limit as create_invite_link: 20 links per user per 24 hours.
  if (
    select count(*) from public.invites i
     where i.inviter_user_id = p_inviter
       and i.token_hash is not null
       and i.created_at > now() - interval '24 hours'
  ) >= 20 then
    raise exception 'Too many invite links today' using errcode = 'P0001', hint = 'rate_limited';
  end if;

  -- Should we email? Opted out or emailed in the last 90 days: no, and no hint to the inviter why.
  if exists (select 1 from public.invite_email_suppressions s where s.email_hash = p_email_hash)
     or exists (
       select 1 from public.invite_email_log l
        where l.email_hash = p_email_hash
          and l.status in ('pending', 'sent')
          and l.created_at > now() - interval '90 days'
     ) then
    v_status := 'not_emailed';
  elsif (
    select count(*) from public.invite_email_log l
     where l.inviter_user_id = p_inviter and l.created_at > now() - interval '24 hours'
  ) >= 10 then
    v_status := 'daily_limit';
  elsif (
    select count(*) from public.invite_email_log l where l.created_at > now() - interval '24 hours'
  ) >= 30 then
    v_status := 'global_limit';
  else
    v_emailed := true;
  end if;

  -- 2 x 122 random bits from the CSPRNG behind gen_random_uuid(): 64 hex characters.
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  -- The address goes on the invite only when we email it (status and the 30-day purge need it).
  insert into public.invites (inviter_user_id, recipient_email, recipient_user_id, status,
                              relationship_type, token_hash, expires_at)
  values (
    p_inviter,
    case when v_emailed then v_email else null end,
    null,
    'pending',
    (jsonb_populate_record(null::public.invites,
       jsonb_build_object('relationship_type', p_relationship_type))).relationship_type,
    public.invite_token_hash(v_token),
    v_expires_at
  )
  returning id into v_invite_id;

  if v_emailed then
    insert into public.invite_email_log (inviter_user_id, invite_id, email_hash, status)
    values (p_inviter, v_invite_id, p_email_hash, 'pending')
    returning id into v_log_id;
  end if;

  return jsonb_build_object(
    'status', v_status,
    'emailed', v_emailed,
    'token', v_token,
    'invite_id', v_invite_id,
    'log_id', v_log_id
  );
end;
$$;

comment on function public.prepare_email_invite(uuid, text, text, text) is
  'Service role only (send-invite-email): applies the invite email limits and creates the link invite.';

revoke execute on function public.prepare_email_invite(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.prepare_email_invite(uuid, text, text, text) to service_role;

-------------------------------------------------------------------------------
-- 3. send_invite_notification(): 20261216090000 without the email_queue branch
-------------------------------------------------------------------------------

create or replace function public.send_invite_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first_name text;
  v_animal text;
  v_body text;
begin
  -- In-app notification for a recipient who has an account, once per invite.
  -- On UPDATE this only runs when the recipient is set later.
  if new.recipient_user_id is not null
     and (tg_op = 'INSERT' or old.recipient_user_id is distinct from new.recipient_user_id)
     and coalesce(new.status::text, 'pending') = 'pending'
     and not exists (
       select 1 from public.notifications
        where user_id = new.recipient_user_id
          and invite_id = new.id
          and type = 'invite_received'
     ) then
    v_first_name := public.notification_first_name(new.inviter_user_id);
    v_animal := public.notification_aura_name(new.inviter_user_id);
    v_body := v_first_name || ' wants to know how you two match. Brave. 👀';

    insert into public.notifications
      (user_id, type, title, body, message, link, actor_id, invite_id, data)
    values (
      new.recipient_user_id,
      'invite_received',
      'New invite 👀',
      v_body,
      v_body,
      '/invites',
      new.inviter_user_id,
      new.id,
      jsonb_build_object(
        'actor_name', v_first_name,
        'actor_animal', v_animal,
        'invite_id', new.id,
        'relationship_type', new.relationship_type
      )
    );
    return new;
  end if;

  -- No queued email any more (nothing ever sent those rows). Invites by email are sent by the
  -- send-invite-email Edge Function, which creates the invite itself.

  return new;
end;
$$;

revoke execute on function public.send_invite_notification() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 4. purge_stale_invites(): 20261219090100 + email invites with a link + log pruning
-------------------------------------------------------------------------------

create or replace function public.purge_stale_invites(p_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids bigint[];
  v_count integer;
begin
  if p_days is null or p_days < 1 then
    raise exception 'purge_stale_invites: p_days must be at least 1' using errcode = '22023';
  end if;

  -- Hashes kept for the 90-day repeat rule are not needed after that.
  delete from public.invite_email_log where created_at < now() - interval '90 days';

  select coalesce(array_agg(i.id), '{}') into v_ids
    from public.invites i
   where i.status::text = 'pending'
     and i.recipient_user_id is null
     and i.recipient_email is not null
     and i.created_at < now() - make_interval(days => p_days)
     and not exists (select 1 from public.compatibility_results r where r.invite_id = i.id);

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return 0;
  end if;

  delete from public.notifications n where n.invite_id = any (v_ids);

  -- The queued invite email (its link is animatchaura://invite/<id>).
  if to_regclass('public.email_queue') is not null then
    execute 'delete from public.email_queue where template = ''invite'' and data->>''invite_link'' = any ($1)'
      using (select array_agg('animatchaura://invite/' || id) from unnest(v_ids) as id);
  end if;

  delete from public.invites where id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.purge_stale_invites(integer) from public, anon, authenticated;
grant execute on function public.purge_stale_invites(integer) to service_role;

-------------------------------------------------------------------------------
-- 5. delete_account_data(): 20261219090000 + invite_email_log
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
  delete from public.purchase_consents where user_id = p_user_id;
  delete from public.invite_email_log where inviter_user_id = p_user_id;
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

-------------------------------------------------------------------------------
-- Self-check (raises, and so rolls back, if something is off)
-------------------------------------------------------------------------------

do $$
declare
  v_fn text;
  v_config text[];
begin
  foreach v_fn in array array[
    'public.prepare_email_invite(uuid, text, text, text)',
    'public.send_invite_notification()',
    'public.purge_stale_invites(integer)',
    'public.delete_account_data(uuid)'
  ] loop
    select p.proconfig into v_config from pg_proc p where p.oid = v_fn::regprocedure;
    if v_config is null or not ('search_path=public' = any (v_config)) then
      raise exception 'self-check: % has no search_path = public', v_fn;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.prepare_email_invite(uuid, text, text, text)', 'execute')
     or has_function_privilege('anon', 'public.prepare_email_invite(uuid, text, text, text)', 'execute') then
    raise exception 'self-check: clients must not execute prepare_email_invite';
  end if;

  if has_table_privilege('authenticated', 'public.invite_email_log', 'select')
     or has_table_privilege('authenticated', 'public.invite_email_suppressions', 'select')
     or has_table_privilege('anon', 'public.invite_email_log', 'select')
     or has_table_privilege('anon', 'public.invite_email_suppressions', 'select') then
    raise exception 'self-check: clients must have no access to the invite email tables';
  end if;

  if position('email_queue' in (select p.prosrc from pg_proc p
       where p.oid = 'public.send_invite_notification()'::regprocedure)) > 0 then
    raise exception 'self-check: send_invite_notification() still queues emails';
  end if;

  if position('invite_email_log' in (select p.prosrc from pg_proc p
       where p.oid = 'public.delete_account_data(uuid)'::regprocedure)) = 0 then
    raise exception 'self-check: delete_account_data() does not delete invite_email_log';
  end if;
end;
$$;

commit;
