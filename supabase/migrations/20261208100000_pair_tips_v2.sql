-- Daily pair tips v2: practical, coach-style one-liners about the OTHER person, based on
-- their traits and the relationship type (replaces the per-animal daily_pair_tips in the app;
-- that table is kept for now but no longer read).
--
-- Free (no unlock needed). Clients never see traits: get_daily_pair_tips(p_local_date) is
-- SECURITY DEFINER and returns finished text only ({ other_user_id, compatibility_result_id,
-- tip } per visible match), with no scores, levels or trait names.
--
-- Selection (same rule as lib/pairTipsV2.ts and scripts/pair-tips-build.js; change all three
-- together, then run `node scripts/pair-tips-build.js` and a new migration replacing the SQL):
--   1. Their traits: compatibility_v2_traits(user) (latest v2 trait_scores, else the
--      animal's profile).
--   2. Standout traits: |score - 50| >= 10 (in tenths: |round(score*10) - 500| >= 100),
--      most standout first, ties in trait order (social, curiosity, organization, kindness,
--      chill). Level: high when the score is above 50, else low.
--   3. Slots: the top 2 standouts; with only one, that one + 'balanced'; with none, 'balanced'.
--      Slots without content for the relationship type are dropped.
--   4. Day = local date - 1970-01-01. Slot = day % slot_count; position in that pool =
--      (day / slot_count + offset) % pool_size. So the two traits alternate daily and each
--      pool moves one tip every slot_count days (30 tips x 2 slots: no repeat for 60 days).
--   5. Offset per match: FNV-1a(other user id) % min pool size, moved to the next free value
--      within the caller's matches that share the same type + slots (processed in user id
--      order), so two same-profile matches don't get the same tip on the same day.
--
-- Content: supabase/content/pair-tips/*.json -> generated seed
-- 20261208100100_pair_tips_v2_seed.sql and check 20261208100200_pair_tips_v2_check.sql.

-------------------------------------------------------------------------------
-- 1. Content table (no client access)
-------------------------------------------------------------------------------

create table if not exists public.pair_tip_texts (
  pool text not null check (pool in (
    'social.high', 'social.low', 'curiosity.high', 'curiosity.low',
    'organization.high', 'organization.low', 'kindness.high', 'kindness.low',
    'chill.high', 'chill.low', 'balanced'
  )),
  relationship_type text not null check (relationship_type in ('lover', 'business_partner', 'family')),
  position integer not null check (position >= 1),
  tip text not null check (char_length(tip) between 1 and 200),
  primary key (pool, relationship_type, position)
);

comment on table public.pair_tip_texts is
  'Daily pair tips v2 content (generated from supabase/content/pair-tips). {name} = the other person''s first name. Read only by get_daily_pair_tips().';

alter table public.pair_tip_texts enable row level security;
revoke all on public.pair_tip_texts from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 2. Pure rule functions (no client execute)
-------------------------------------------------------------------------------

-- 32-bit FNV-1a, same as stableHash() in lib/dailyAuraSchedule.ts (keys are ASCII ids).
create or replace function public.pair_tip_hash(p_key text)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
  v_hash bigint := 2166136261;
  v_index integer;
begin
  for v_index in 1..coalesce(length(p_key), 0) loop
    v_hash := v_hash # ascii(substr(p_key, v_index, 1));
    v_hash := (v_hash * 16777619) % 4294967296;
  end loop;
  return v_hash;
end;
$$;

-- The pools to rotate through for one person: up to 2 standout traits, else 'balanced'.
create or replace function public.pair_tip_slots(p_traits jsonb)
returns text[]
language sql
immutable
set search_path = public
as $$
  with standouts as (
    select t.trait || case when round(v.score * 10) > 500 then '.high' else '.low' end as pool,
           abs(round(v.score * 10) - 500) as deviation,
           t.ord
      from unnest(array['social', 'curiosity', 'organization', 'kindness', 'chill'])
             with ordinality as t(trait, ord)
      cross join lateral (select (p_traits ->> t.trait)::numeric as score) v
     where v.score is not null
       and abs(round(v.score * 10) - 500) >= 100
     order by deviation desc, t.ord
     limit 2
  )
  select case count(*)
           when 0 then array['balanced']
           when 1 then array[min(pool), 'balanced']
           else array_agg(pool order by deviation desc, ord)
         end
    from standouts;
$$;

-- Offsets for a set of matches: [{ key, group, count }] -> { key: offset }.
-- Same as getPairTipOffsets() in lib/dailyAuraSchedule.ts.
create or replace function public.pair_tip_offsets(p_items jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_item record;
  v_used jsonb := '{}'::jsonb;
  v_result jsonb := '{}'::jsonb;
  v_taken integer[];
  v_offset integer;
  v_tries integer;
begin
  for v_item in
    select e ->> 'key' as key, e ->> 'group' as grp, (e ->> 'count')::integer as cnt
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
     order by e ->> 'key' collate "C"
  loop
    if v_item.key is null or v_item.cnt is null or v_item.cnt <= 0 or v_result ? v_item.key then
      continue;
    end if;
    v_taken := coalesce(
      array(select jsonb_array_elements_text(coalesce(v_used -> v_item.grp, '[]'::jsonb))::integer),
      array[]::integer[]
    );
    v_offset := (public.pair_tip_hash(v_item.key) % v_item.cnt)::integer;
    v_tries := 0;
    while v_offset = any (v_taken) and v_tries < v_item.cnt loop
      v_offset := (v_offset + 1) % v_item.cnt;
      v_tries := v_tries + 1;
    end loop;
    v_used := v_used || jsonb_build_object(v_item.grp, to_jsonb(v_taken || v_offset));
    v_result := v_result || jsonb_build_object(v_item.key, v_offset);
  end loop;
  return v_result;
end;
$$;

-- Today's slot (0-based) and position in that slot's pool (0-based).
create or replace function public.pair_tip_choice(p_day integer, p_slot_count integer, p_offset integer, p_pool_size integer)
returns integer[]
language sql
immutable
set search_path = public
as $$
  select case
    when p_slot_count is null or p_slot_count <= 0 or p_pool_size is null or p_pool_size <= 0 or p_day is null then null
    else array[
      mod(p_day, p_slot_count),
      mod(p_day / p_slot_count + coalesce(p_offset, 0), p_pool_size)
    ]
  end;
$$;

revoke execute on function public.pair_tip_hash(text) from public, anon, authenticated;
revoke execute on function public.pair_tip_slots(jsonb) from public, anon, authenticated;
revoke execute on function public.pair_tip_offsets(jsonb) from public, anon, authenticated;
revoke execute on function public.pair_tip_choice(integer, integer, integer, integer) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 3. get_daily_pair_tips(p_local_date): authenticated
-------------------------------------------------------------------------------

create or replace function public.get_daily_pair_tips(p_local_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_date date;
  v_day integer;
  v_match record;
  v_traits jsonb;
  v_slots text[];
  v_usable text[];
  v_sizes integer[];
  v_slot text;
  v_size integer;
  v_slot_count integer;
  v_items jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_offsets jsonb;
  v_row jsonb;
  v_choice integer[];
  v_tip text;
  v_result jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- The client's local date, accepted within a day of the server's (time zones).
  v_date := case
    when p_local_date between current_date - 1 and current_date + 1 then p_local_date
    else current_date
  end;
  v_day := v_date - date '1970-01-01';

  -- The caller's visible matches: newest non-hidden result per person.
  for v_match in
    select distinct on (m.other_user_id) m.id, m.other_user_id, m.relationship_type
      from (
        select cr.id,
               case when cr.user_a_id = v_user_id then cr.user_b_id else cr.user_a_id end as other_user_id,
               cr.relationship_type::text as relationship_type,
               cr.created_at
          from public.compatibility_results cr
         where (cr.user_a_id = v_user_id or cr.user_b_id = v_user_id)
           and not exists (
             select 1 from public.hidden_matches h
              where h.user_id = v_user_id and h.compatibility_result_id = cr.id
           )
      ) m
     where m.other_user_id is not null
     order by m.other_user_id, m.created_at desc, m.id desc
  loop
    v_traits := public.compatibility_v2_traits(v_match.other_user_id);
    v_usable := array[]::text[];
    v_sizes := array[]::integer[];
    if v_traits is not null then
      v_slots := public.pair_tip_slots(v_traits);
      foreach v_slot in array v_slots loop
        select count(*) into v_size
          from public.pair_tip_texts t
         where t.pool = v_slot and t.relationship_type = v_match.relationship_type;
        if v_size > 0 then
          v_usable := v_usable || v_slot;
          v_sizes := v_sizes || v_size;
        end if;
      end loop;
    end if;

    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'id', v_match.id,
      'other', v_match.other_user_id,
      'type', v_match.relationship_type,
      'slots', to_jsonb(v_usable),
      'sizes', to_jsonb(v_sizes)
    ));
    if cardinality(v_usable) > 0 then
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'key', v_match.other_user_id::text,
        'group', v_match.relationship_type || '|' || array_to_string(v_usable, ','),
        'count', (select min(s) from unnest(v_sizes) s)
      ));
    end if;
  end loop;

  v_offsets := public.pair_tip_offsets(v_items);

  for v_row in select value from jsonb_array_elements(v_rows) loop
    v_tip := null;
    if jsonb_array_length(v_row -> 'slots') > 0 then
      v_slot_count := jsonb_array_length(v_row -> 'slots');
      v_slot := (v_row -> 'slots') ->> mod(v_day, v_slot_count);
      v_size := ((v_row -> 'sizes') ->> mod(v_day, v_slot_count))::integer;
      v_choice := public.pair_tip_choice(
        v_day,
        v_slot_count,
        coalesce((v_offsets ->> (v_row ->> 'other'))::integer, 0),
        v_size
      );
      select replace(t.tip, '{name}', public.notification_first_name((v_row ->> 'other')::uuid))
        into v_tip
        from public.pair_tip_texts t
       where t.pool = v_slot and t.relationship_type = v_row ->> 'type'
       order by t.position
       offset v_choice[2]
       limit 1;
    end if;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'other_user_id', v_row ->> 'other',
      'compatibility_result_id', (v_row ->> 'id')::bigint,
      'tip', v_tip
    ));
  end loop;

  return v_result;
end;
$$;

comment on function public.get_daily_pair_tips(date) is
  'RPC: today''s pair tip (finished text) for each of the caller''s visible matches. Free; never returns traits, levels or scores.';

revoke execute on function public.get_daily_pair_tips(date) from public, anon;
grant execute on function public.get_daily_pair_tips(date) to authenticated;

-------------------------------------------------------------------------------
-- 4. Self-check (raises, and so rolls back, if something is off)
-------------------------------------------------------------------------------

do $$
declare
  v_fn text;
  v_config text[];
begin
  foreach v_fn in array array[
    'public.pair_tip_hash(text)',
    'public.pair_tip_slots(jsonb)',
    'public.pair_tip_offsets(jsonb)',
    'public.pair_tip_choice(integer,integer,integer,integer)',
    'public.get_daily_pair_tips(date)'
  ] loop
    select p.proconfig into v_config from pg_proc p where p.oid = v_fn::regprocedure;
    if v_config is null or not ('search_path=public' = any (v_config)) then
      raise exception 'self-check: % has no search_path = public', v_fn;
    end if;
    if v_fn <> 'public.get_daily_pair_tips(date)'
       and (has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute')) then
      raise exception 'self-check: % must not be callable by clients', v_fn;
    end if;
  end loop;

  if not (select p.prosecdef from pg_proc p where p.oid = 'public.get_daily_pair_tips(date)'::regprocedure) then
    raise exception 'self-check: get_daily_pair_tips must be SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public.get_daily_pair_tips(date)', 'execute')
     or not has_function_privilege('authenticated', 'public.get_daily_pair_tips(date)', 'execute') then
    raise exception 'self-check: get_daily_pair_tips must be callable by authenticated only';
  end if;

  if has_table_privilege('anon', 'public.pair_tip_texts', 'select')
     or has_table_privilege('authenticated', 'public.pair_tip_texts', 'select')
     or has_table_privilege('authenticated', 'public.pair_tip_texts', 'insert') then
    raise exception 'self-check: clients must not access pair_tip_texts';
  end if;

  -- Rule sanity (the full cases are in 20261208100200_pair_tips_v2_check.sql).
  if public.pair_tip_hash('') <> 2166136261 or public.pair_tip_hash('a') <> 3826002220 then
    raise exception 'self-check: pair_tip_hash differs from FNV-1a';
  end if;
  if public.pair_tip_slots('{"social":50,"curiosity":50,"organization":50,"kindness":50,"chill":50}') <> array['balanced']
     or public.pair_tip_slots('{"social":90,"curiosity":50,"organization":50,"kindness":50,"chill":50}') <> array['social.high', 'balanced']
     or public.pair_tip_slots('{"social":90,"curiosity":5,"organization":50,"kindness":50,"chill":50}') <> array['curiosity.low', 'social.high'] then
    raise exception 'self-check: pair_tip_slots';
  end if;
  if public.pair_tip_choice(10, 2, 3, 30) <> array[0, 8] then
    raise exception 'self-check: pair_tip_choice';
  end if;

  raise notice 'pair tips v2: self-check passed';
end;
$$;
