-- Paid match details: €1.99 per match, per user (Stripe Checkout, test mode for now).
--
-- Until the signed-in user has paid for a match, nothing about it but who / which
-- relationship type is readable by them: no score, level, areas or insights. Enforced here:
--
--   match_unlocks                 one row per payment (Stripe Checkout session). Users read
--                                 their own rows; only the stripe-webhook Edge Function
--                                 (service role, via record_match_unlock) writes.
--   compatibility_results         authenticated loses SELECT on compatibility_score and the
--                                 4 area columns (so they can't be read, filtered or sorted on).
--   get_my_matches()              the list: who, relationship type, is_unlocked; scores only
--                                 for unlocked matches.
--   get_personal_insights()       returns null for locked matches.
--   notify_match_ready()          no score in the notification any more; existing match_ready
--                                 rows are rewritten without it.
--   realtime                      compatibility_results leaves the supabase_realtime
--                                 publication (it would broadcast whole rows).
--
-- Every existing match starts locked, for both people.
--
-- Run in the Supabase SQL editor after 20261205090000_guest_quiz_anon_read.sql.

begin;

-------------------------------------------------------------------------------
-- 1. match_unlocks
-------------------------------------------------------------------------------

create table if not exists public.match_unlocks (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  compatibility_result_id bigint not null references public.compatibility_results (id) on delete cascade,
  stripe_checkout_session_id text not null unique,
  -- Smallest currency unit (cents), as Stripe reports it.
  amount integer not null check (amount > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

comment on table public.match_unlocks is
  'Paid match unlocks (one per Stripe Checkout session). Unlocks the match for user_id only. Written by the stripe-webhook Edge Function.';

create index if not exists match_unlocks_user_result_idx
  on public.match_unlocks (user_id, compatibility_result_id);
create index if not exists match_unlocks_result_idx
  on public.match_unlocks (compatibility_result_id);

alter table public.match_unlocks enable row level security;

drop policy if exists "Users can read their own match unlocks" on public.match_unlocks;
create policy "Users can read their own match unlocks"
  on public.match_unlocks for select
  to authenticated
  using (auth.uid() = user_id);

-- No client writes: no insert / update / delete policies, and no privileges either.
revoke all on public.match_unlocks from public, anon, authenticated;
grant select on public.match_unlocks to authenticated;
grant select, insert on public.match_unlocks to service_role;

-------------------------------------------------------------------------------
-- 2. Helpers (no client access)
-------------------------------------------------------------------------------

create or replace function public.match_is_unlocked(p_result_id bigint, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and exists (
    select 1 from public.match_unlocks u
    where u.compatibility_result_id = p_result_id
      and u.user_id = p_user_id
  );
$$;

revoke execute on function public.match_is_unlocked(bigint, uuid) from public, anon, authenticated;

-- Called by the stripe-webhook Edge Function (service role) on checkout.session.completed.
-- Idempotent on the session id: Stripe retries webhooks. Returns true when a row was added.
create or replace function public.record_match_unlock(
  p_user_id uuid,
  p_result_id bigint,
  p_session_id text,
  p_amount integer,
  p_currency text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer;
begin
  -- Only the two people of the match can unlock it.
  if not exists (
    select 1 from public.compatibility_results r
    where r.id = p_result_id
      and (r.user_a_id = p_user_id or r.user_b_id = p_user_id)
  ) then
    raise exception 'record_match_unlock: user % is not part of match %', p_user_id, p_result_id
      using errcode = '42501';
  end if;

  insert into public.match_unlocks
    (user_id, compatibility_result_id, stripe_checkout_session_id, amount, currency, paid_at)
  values (p_user_id, p_result_id, p_session_id, p_amount, lower(p_currency), now())
  on conflict (stripe_checkout_session_id) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

revoke execute on function public.record_match_unlock(uuid, bigint, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_match_unlock(uuid, bigint, text, integer, text) to service_role;

-------------------------------------------------------------------------------
-- 3. compatibility_results: scores are no longer readable by clients
-------------------------------------------------------------------------------

-- Column privileges: SELECT on every column except the scores. Built from the catalog so
-- columns this repo doesn't know about (the table predates the migrations) keep working.
revoke select on public.compatibility_results from authenticated;

do $$
declare
  v_columns text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_columns
  from pg_attribute a
  where a.attrelid = 'public.compatibility_results'::regclass
    and a.attnum > 0
    and not a.attisdropped
    and a.attname not in (
      'compatibility_score', 'communication_score', 'energy_score', 'conflict_score', 'values_score'
    );
  execute format('grant select (%s) on public.compatibility_results to authenticated', v_columns);
end;
$$;

-- Realtime would send whole rows, scores included: take the table out of the publication.
-- The app refreshes the list on focus instead.
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'compatibility_results'
  ) then
    alter publication supabase_realtime drop table public.compatibility_results;
  end if;
end;
$$;

-------------------------------------------------------------------------------
-- 4. get_my_matches(): the Compatibility list
-------------------------------------------------------------------------------

create or replace function public.get_my_matches()
returns table (
  id bigint,
  user_a_id uuid,
  user_b_id uuid,
  user_a_aura_id bigint,
  user_b_aura_id bigint,
  relationship_type text,
  created_at timestamptz,
  user_a_full_name text,
  user_a_email text,
  user_b_full_name text,
  user_b_email text,
  is_unlocked boolean,
  -- Null unless is_unlocked.
  compatibility_version integer,
  compatibility_score numeric,
  communication_score numeric,
  energy_score numeric,
  conflict_score numeric,
  values_score numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id::bigint,
    r.user_a_id,
    r.user_b_id,
    r.user_a_aura_id::bigint,
    r.user_b_aura_id::bigint,
    r.relationship_type::text,
    r.created_at,
    pa.full_name::text,
    pa.email::text,
    pb.full_name::text,
    pb.email::text,
    unlocked.is_unlocked,
    case when unlocked.is_unlocked then r.compatibility_version::integer end,
    case when unlocked.is_unlocked then r.compatibility_score::numeric end,
    case when unlocked.is_unlocked then r.communication_score::numeric end,
    case when unlocked.is_unlocked then r.energy_score::numeric end,
    case when unlocked.is_unlocked then r.conflict_score::numeric end,
    case when unlocked.is_unlocked then r.values_score::numeric end
  from public.compatibility_results r
  left join public.profiles pa on pa.id = r.user_a_id
  left join public.profiles pb on pb.id = r.user_b_id
  cross join lateral (
    select public.match_is_unlocked(r.id, auth.uid()) as is_unlocked
  ) unlocked
  where auth.uid() is not null
    and (r.user_a_id = auth.uid() or r.user_b_id = auth.uid())
  order by r.created_at desc;
$$;

comment on function public.get_my_matches() is
  'The caller''s matches. Scores and areas only for matches the caller has unlocked (match_unlocks).';

revoke execute on function public.get_my_matches() from public, anon;
grant execute on function public.get_my_matches() to authenticated;

-------------------------------------------------------------------------------
-- 5. get_personal_insights(): nothing for locked matches
-------------------------------------------------------------------------------

-- Same as 20261122120000_personal_insights.sql, plus the unlock check.
create or replace function public.get_personal_insights(p_result_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row record;
  v_other uuid;
  v_me jsonb;
  v_them jsonb;
  v_areas jsonb;
begin
  -- Signed-in callers only, and only for their own matches. A missing row gets the
  -- same error, so the RPC can't be used to probe which result ids exist.
  if v_uid is null then
    raise exception 'Not allowed to read personal insights' using errcode = '42501';
  end if;

  select r.user_a_id, r.user_b_id, r.relationship_type, r.compatibility_version,
         r.communication_score, r.energy_score, r.conflict_score, r.values_score
  into v_row
  from public.compatibility_results r
  where r.id = p_result_id;

  if not found or v_uid is distinct from v_row.user_a_id and v_uid is distinct from v_row.user_b_id then
    raise exception 'Not allowed to read personal insights' using errcode = '42501';
  end if;

  -- Paid feature: nothing until the caller has unlocked this match.
  if not public.match_is_unlocked(p_result_id, v_uid) then
    return null;
  end if;

  v_other := case when v_row.user_a_id = v_uid then v_row.user_b_id else v_row.user_a_id end;

  -- Latest v2 trait_scores, else the animal's profile (same rule as the scores).
  v_me := public.compatibility_v2_traits(v_uid);
  v_them := public.compatibility_v2_traits(v_other);
  if v_me is null or v_them is null then
    return null;
  end if;

  -- v1 rows have no area scores: the "Your pair" area sentence is skipped.
  if v_row.compatibility_version = 2
    and v_row.communication_score is not null and v_row.energy_score is not null
    and v_row.conflict_score is not null and v_row.values_score is not null then
    v_areas := jsonb_build_object(
      'communication', v_row.communication_score,
      'energy', v_row.energy_score,
      'conflict', v_row.conflict_score,
      'values', v_row.values_score
    );
  end if;

  -- Finished texts only: no scores, levels or trait names leave this function.
  return public.personal_insights_build(
    v_me, v_them, v_row.relationship_type, public.notification_first_name(v_other), v_areas
  );
end;
$$;

revoke execute on function public.get_personal_insights(bigint) from public, anon;
grant execute on function public.get_personal_insights(bigint) to authenticated;

-------------------------------------------------------------------------------
-- 6. match_ready notifications without the score
-------------------------------------------------------------------------------

-- Texts: constants/notificationCopy.ts (change both together).
create or replace function public.notify_match_ready()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recipient uuid;
  v_actor uuid;
  v_actor_aura_id bigint;
  v_name text;
  v_animal text;
  v_title text;
  v_body text := 'See how your auras match 👀';
begin
  for v_recipient, v_actor, v_actor_aura_id in
    select new.user_a_id, new.user_b_id, new.user_b_aura_id
    union all
    select new.user_b_id, new.user_a_id, new.user_a_aura_id
  loop
    continue when v_recipient is null;

    v_name := public.notification_first_name(v_actor);
    v_animal := null;
    select a.name into v_animal from public.animal_auras a where a.id = v_actor_aura_id;
    v_title := 'Your match with ' || v_name || ' is ready';

    insert into public.notifications
      (user_id, type, title, body, message, link, actor_id, data)
    values (
      v_recipient,
      'match_ready',
      v_title,
      v_body,
      v_title,
      '/compatibility',
      v_actor,
      jsonb_build_object(
        'actor_name', v_name,
        'actor_animal', v_animal,
        'relationship_type', new.relationship_type,
        'compatibility_result_id', new.id
      )
    );
  end loop;
  return new;
end;
$$;

revoke execute on function public.notify_match_ready() from public, anon, authenticated;

-- Existing rows: drop the score from data and rewrite the texts that contained it.
update public.notifications n
set
  data = coalesce(n.data, '{}'::jsonb) - 'score',
  title = 'Your match with ' || coalesce(nullif(btrim(n.data ->> 'actor_name'), ''), 'Someone') || ' is ready',
  body = 'See how your auras match 👀',
  message = 'Your match with ' || coalesce(nullif(btrim(n.data ->> 'actor_name'), ''), 'Someone') || ' is ready'
where n.type = 'match_ready';

-------------------------------------------------------------------------------
-- 7. Check
-------------------------------------------------------------------------------

do $$
declare
  v_column text;
begin
  foreach v_column in array array[
    'compatibility_score', 'communication_score', 'energy_score', 'conflict_score', 'values_score'
  ] loop
    if has_column_privilege('authenticated', 'public.compatibility_results', v_column, 'SELECT') then
      raise exception 'match unlocks: authenticated can still read compatibility_results.%', v_column;
    end if;
  end loop;

  if not has_column_privilege('authenticated', 'public.compatibility_results', 'relationship_type', 'SELECT') then
    raise exception 'match unlocks: authenticated lost compatibility_results.relationship_type';
  end if;

  if has_table_privilege('authenticated', 'public.match_unlocks', 'INSERT')
    or has_table_privilege('authenticated', 'public.match_unlocks', 'UPDATE')
    or has_table_privilege('authenticated', 'public.match_unlocks', 'DELETE') then
    raise exception 'match unlocks: clients must not write match_unlocks';
  end if;

  if exists (select 1 from public.notifications where type = 'match_ready' and data ? 'score') then
    raise exception 'match unlocks: match_ready notifications still carry a score';
  end if;
end;
$$;

commit;
