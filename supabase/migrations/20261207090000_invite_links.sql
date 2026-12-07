-- Invite by share link.
--
-- An inviter creates a link for one relationship type; the first person who opens it and
-- signs in claims it (single use, 14 days). The link carries a random token, never the
-- invite id. Only a SHA-256 hash of the token is stored, so a leaked row can't be turned
-- back into a working link.
--
-- Clients never touch the link columns directly. Three SECURITY DEFINER RPCs do:
--   create_invite_link(relationship_type)  authenticated  -> { token, invite_id, expires_at }
--   get_invite_preview(token)              anon + auth    -> { status, inviter_first_name, relationship_type }
--   claim_invite(token)                    authenticated  -> { status, ... }
-- There is no way to list or look up link invites without the token.
--
-- Claiming reuses the existing flow: it sets recipient_user_id + status 'accepted' (so
-- notify_invite_accepted notifies the inviter), then calls create_compatibility_results
-- (match_ready once both people have a quiz result).

-------------------------------------------------------------------------------
-- 1. Columns
-------------------------------------------------------------------------------

alter table public.invites add column if not exists token_hash text;
alter table public.invites add column if not exists expires_at timestamptz;
alter table public.invites add column if not exists used_at timestamptz;
alter table public.invites add column if not exists created_at timestamptz not null default now();

-- Link invites have no email.
alter table public.invites alter column recipient_email drop not null;

create unique index if not exists invites_token_hash_key
  on public.invites (token_hash)
  where token_hash is not null;

-- Used by the per-user rate limit in create_invite_link.
create index if not exists invites_link_inviter_created_idx
  on public.invites (inviter_user_id, created_at)
  where token_hash is not null;

-- An invite is either for an email or a link. NOT VALID: older rows aren't re-checked.
alter table public.invites drop constraint if exists invites_email_or_link_check;
alter table public.invites add constraint invites_email_or_link_check
  check (recipient_email is not null or token_hash is not null) not valid;

comment on column public.invites.token_hash is
  'Link invites only: hex SHA-256 of the share-link token. The token itself is never stored.';
comment on column public.invites.expires_at is 'Link invites only: the link stops working after this.';
comment on column public.invites.used_at is 'Link invites only: when the link was claimed (single use).';

-------------------------------------------------------------------------------
-- 2. Clients can't write the link columns (only the RPCs below can)
--
-- Clients keep their table-level insert/update on invites (email invites, accepting in
-- the Invites tab), so a column revoke wouldn't work. Inside the SECURITY DEFINER RPCs
-- current_user is the function owner, not anon / authenticated.
-------------------------------------------------------------------------------

create or replace function public.invites_guard_link_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.token_hash is not null or new.expires_at is not null or new.used_at is not null then
      raise exception 'Invite links can only be created with create_invite_link()'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.token_hash is distinct from old.token_hash
     or new.expires_at is distinct from old.expires_at
     or new.used_at is distinct from old.used_at then
    raise exception 'Invite link fields can''t be changed'
      using errcode = '42501';
  end if;

  -- A link invite gets its recipient only through claim_invite().
  if old.token_hash is not null
     and (new.recipient_user_id is distinct from old.recipient_user_id
          or new.recipient_email is distinct from old.recipient_email
          or new.relationship_type is distinct from old.relationship_type) then
    raise exception 'Link invites can only be claimed with claim_invite()'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.invites_guard_link_columns() from public, anon, authenticated;

drop trigger if exists invites_guard_link_columns on public.invites;
create trigger invites_guard_link_columns
  before insert or update on public.invites
  for each row execute function public.invites_guard_link_columns();

-------------------------------------------------------------------------------
-- 3. send_invite_notification(): same as 20261116120000_friend_notifications.sql, plus
--    - no invite_received notification when the invite is already answered (a claimed
--      link sets the recipient and 'accepted' at once: the inviter gets invite_accepted,
--      the claimer needs nothing);
--    - no email_queue row without an email (link invites).
-------------------------------------------------------------------------------

create or replace function public.send_invite_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inviter_email text;
  inviter_name text;
  invite_link text;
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

  -- Unchanged: email invite for non-registered users (skipped for link invites, no email).
  if tg_op = 'INSERT' and new.recipient_user_id is null and new.recipient_email is not null then
    select email, full_name into inviter_email, inviter_name
      from public.profiles
     where id = new.inviter_user_id;

    invite_link := 'animatchaura://invite/' || new.id;

    insert into public.email_queue (to_email, subject, template, data)
    values (
      new.recipient_email,
      'You have been invited to take the AniMatch Quiz',
      'invite',
      jsonb_build_object(
        'inviter_name', inviter_name,
        'inviter_email', inviter_email,
        'invite_link', invite_link,
        'relationship_type', new.relationship_type
      )
    );
  end if;

  return new;
end;
$$;

revoke execute on function public.send_invite_notification() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 4. Helpers (internal, no client execute)
-------------------------------------------------------------------------------

-- Hex SHA-256 of a token, or null when it isn't a well-formed token (64 lowercase hex
-- characters), so garbage never reaches the table.
create or replace function public.invite_token_hash(p_token text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_token ~ '^[0-9a-f]{64}$' then encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    else null
  end;
$$;

revoke execute on function public.invite_token_hash(text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 5. create_invite_link(relationship_type): authenticated
-------------------------------------------------------------------------------

create or replace function public.create_invite_link(p_relationship_type text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_token text;
  v_expires_at timestamptz := now() + interval '14 days';
  v_invite_id bigint;
begin
  if v_user_id is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  if p_relationship_type is null or p_relationship_type not in ('lover', 'business_partner', 'family') then
    raise exception 'Unknown relationship type' using errcode = '22023';
  end if;

  -- Rate limit: 20 links per user per 24 hours.
  if (
    select count(*) from public.invites i
    where i.inviter_user_id = v_user_id
      and i.token_hash is not null
      and i.created_at > now() - interval '24 hours'
  ) >= 20 then
    raise exception 'Too many invite links today' using errcode = 'P0001', hint = 'rate_limited';
  end if;

  -- 2 x 122 random bits from the CSPRNG behind gen_random_uuid(): 64 hex characters.
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  -- jsonb_populate_record gives the value the column's own type (text or enum).
  insert into public.invites (inviter_user_id, recipient_email, recipient_user_id, status,
                              relationship_type, token_hash, expires_at)
  values (
    v_user_id,
    null,
    null,
    'pending',
    (jsonb_populate_record(null::public.invites,
       jsonb_build_object('relationship_type', p_relationship_type))).relationship_type,
    public.invite_token_hash(v_token),
    v_expires_at
  )
  returning id into v_invite_id;

  return jsonb_build_object(
    'token', v_token,
    'invite_id', v_invite_id,
    'expires_at', v_expires_at
  );
end;
$$;

comment on function public.create_invite_link(text) is
  'RPC: creates a single-use, 14-day invite link for the caller. Returns the token once; only its hash is stored.';

revoke execute on function public.create_invite_link(text) from public, anon;
grant execute on function public.create_invite_link(text) to authenticated;

-------------------------------------------------------------------------------
-- 6. get_invite_preview(token): anon + authenticated
--    status: valid | expired | used | not_found. Name + type only when the token matches.
-------------------------------------------------------------------------------

create or replace function public.get_invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hash text := public.invite_token_hash(p_token);
  v_invite record;
  v_status text;
begin
  if v_hash is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  select i.inviter_user_id, i.relationship_type::text as relationship_type, i.status::text as status,
         i.expires_at, i.used_at
    into v_invite
    from public.invites i
   where i.token_hash = v_hash;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_status := case
    when v_invite.used_at is not null or v_invite.status is distinct from 'pending' then 'used'
    when v_invite.expires_at is null or v_invite.expires_at <= now() then 'expired'
    else 'valid'
  end;

  return jsonb_build_object(
    'status', v_status,
    'inviter_first_name', public.notification_first_name(v_invite.inviter_user_id),
    'relationship_type', v_invite.relationship_type
  );
end;
$$;

comment on function public.get_invite_preview(text) is
  'RPC (anon too): status of an invite link + the inviter''s first name and the relationship type. Nothing else.';

revoke execute on function public.get_invite_preview(text) from public;
grant execute on function public.get_invite_preview(text) to anon, authenticated;

-------------------------------------------------------------------------------
-- 7. claim_invite(token): authenticated
--    status: claimed | expired | used | not_found | own_invite | already_matched | email_not_confirmed
--    claimed also returns inviter_user_id, relationship_type, compatibility_result_id
--    (null until both have a quiz result) and has_quiz_result (the caller's).
--    Claiming again as the same user returns claimed (safe to retry).
-------------------------------------------------------------------------------

create or replace function public.claim_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_hash text := public.invite_token_hash(p_token);
  v_invite record;
  v_result_id bigint;
  v_inviter_name text;
begin
  if v_user_id is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  if not exists (select 1 from auth.users u where u.id = v_user_id and u.email_confirmed_at is not null) then
    return jsonb_build_object('status', 'email_not_confirmed');
  end if;

  if v_hash is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Row lock: two people opening the same link at once can't both claim it.
  select i.id, i.inviter_user_id, i.recipient_user_id, i.relationship_type::text as relationship_type,
         i.status::text as status, i.expires_at, i.used_at
    into v_invite
    from public.invites i
   where i.token_hash = v_hash
   for update;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_inviter_name := public.notification_first_name(v_invite.inviter_user_id);

  if v_invite.inviter_user_id = v_user_id then
    return jsonb_build_object('status', 'own_invite', 'inviter_first_name', v_inviter_name);
  end if;

  -- Already claimed by this user (e.g. the first response got lost): same answer again.
  if v_invite.used_at is not null and v_invite.recipient_user_id = v_user_id then
    null; -- falls through to the success response below
  elsif v_invite.used_at is not null or v_invite.status is distinct from 'pending' then
    return jsonb_build_object('status', 'used', 'inviter_first_name', v_inviter_name);
  elsif v_invite.expires_at is null or v_invite.expires_at <= now() then
    return jsonb_build_object('status', 'expired', 'inviter_first_name', v_inviter_name);
  elsif exists (
    -- Same rule as the email invite form: one accepted invite per pair, either direction.
    select 1 from public.invites o
    where o.status::text = 'accepted'
      and ((o.inviter_user_id = v_invite.inviter_user_id and o.recipient_user_id = v_user_id)
        or (o.inviter_user_id = v_user_id and o.recipient_user_id = v_invite.inviter_user_id))
  ) then
    return jsonb_build_object(
      'status', 'already_matched',
      'inviter_first_name', v_inviter_name,
      'inviter_user_id', v_invite.inviter_user_id
    );
  else
    -- notify_invite_accepted (after update of status) notifies the inviter.
    update public.invites
       set recipient_user_id = v_user_id,
           status = 'accepted',
           accepted_at = now(),
           used_at = now()
     where id = v_invite.id;

    -- Existing flow: inserts the result once both have a quiz result (match_ready), else
    -- the quiz flow (updateUserCompatibilityResults) does it later.
    perform public.create_compatibility_results(v_invite.id::integer);
  end if;

  select cr.id into v_result_id
    from public.compatibility_results cr
   where cr.relationship_type::text = v_invite.relationship_type
     and ((cr.user_a_id = v_invite.inviter_user_id and cr.user_b_id = v_user_id)
       or (cr.user_a_id = v_user_id and cr.user_b_id = v_invite.inviter_user_id))
   order by cr.id desc
   limit 1;

  return jsonb_build_object(
    'status', 'claimed',
    'inviter_first_name', v_inviter_name,
    'inviter_user_id', v_invite.inviter_user_id,
    'relationship_type', v_invite.relationship_type,
    'compatibility_result_id', v_result_id,
    'has_quiz_result', exists (select 1 from public.user_quiz_results r where r.user_id = v_user_id)
  );
end;
$$;

comment on function public.claim_invite(text) is
  'RPC: claims an invite link for the caller (single use, not expired, not their own, pair not already matched), then creates the compatibility result.';

revoke execute on function public.claim_invite(text) from public, anon;
grant execute on function public.claim_invite(text) to authenticated;

-------------------------------------------------------------------------------
-- 8. Self-check (raises, and so rolls back, if something is off)
-------------------------------------------------------------------------------

do $$
declare
  v_fn text;
  v_config text[];
begin
  -- search_path pinned on every function this migration defines
  foreach v_fn in array array[
    'public.invites_guard_link_columns()',
    'public.send_invite_notification()',
    'public.invite_token_hash(text)',
    'public.create_invite_link(text)',
    'public.get_invite_preview(text)',
    'public.claim_invite(text)'
  ] loop
    select p.proconfig into v_config from pg_proc p where p.oid = v_fn::regprocedure;
    if v_config is null or not ('search_path=public' = any (v_config)) then
      raise exception 'self-check: % has no search_path = public', v_fn;
    end if;
  end loop;

  -- RPCs are SECURITY DEFINER
  if exists (
    select 1 from pg_proc p
    where p.oid in ('public.create_invite_link(text)'::regprocedure,
                    'public.get_invite_preview(text)'::regprocedure,
                    'public.claim_invite(text)'::regprocedure)
      and not p.prosecdef
  ) then
    raise exception 'self-check: invite RPCs must be SECURITY DEFINER';
  end if;

  -- Execute grants: anon only gets the preview
  if not has_function_privilege('anon', 'public.get_invite_preview(text)', 'execute') then
    raise exception 'self-check: anon must be able to call get_invite_preview';
  end if;
  if has_function_privilege('anon', 'public.claim_invite(text)', 'execute')
     or has_function_privilege('anon', 'public.create_invite_link(text)', 'execute')
     or has_function_privilege('anon', 'public.invite_token_hash(text)', 'execute')
     or has_function_privilege('authenticated', 'public.invite_token_hash(text)', 'execute') then
    raise exception 'self-check: claim / create / hash must not be callable by anon (hash: by clients)';
  end if;
  if not has_function_privilege('authenticated', 'public.claim_invite(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.create_invite_link(text)', 'execute') then
    raise exception 'self-check: authenticated must be able to call claim_invite / create_invite_link';
  end if;

  -- anon still has no table access to invites
  if has_table_privilege('anon', 'public.invites', 'select')
     or has_table_privilege('anon', 'public.invites', 'insert')
     or has_table_privilege('anon', 'public.invites', 'update') then
    raise exception 'self-check: anon must not have access to public.invites';
  end if;

  -- Token handling
  if public.invite_token_hash('not-a-token') is not null
     or public.invite_token_hash(repeat('a', 64)) is null
     or length(public.invite_token_hash(repeat('a', 64))) <> 64 then
    raise exception 'self-check: invite_token_hash';
  end if;
  if public.get_invite_preview('not-a-token') <> '{"status": "not_found"}'::jsonb
     or public.get_invite_preview(repeat('0', 64)) <> '{"status": "not_found"}'::jsonb
     or public.get_invite_preview(null) <> '{"status": "not_found"}'::jsonb then
    raise exception 'self-check: get_invite_preview must say not_found for unknown tokens';
  end if;

  -- Guard trigger is installed
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.invites'::regclass
      and t.tgname = 'invites_guard_link_columns'
      and not t.tgisinternal
  ) then
    raise exception 'self-check: invites_guard_link_columns trigger missing';
  end if;

  raise notice 'invite links: self-check passed';
end;
$$;
