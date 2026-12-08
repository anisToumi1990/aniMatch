-- Compatibility: honest scores. Replaces the stretched scores of 20261122100000_compatibility_v2.sql.
--
--   Area    = the raw area score (weighted sim / both terms), no per-area center / stretch.
--   Overall = the weighted average of the 4 areas (weights per relationship type unchanged),
--             no S-curve. Stored as round(x::numeric), as before.
-- Reference: lib/compatibilityV2.ts and scripts/compatibility-v2-simulation.js (same formulas).
--
-- Raw areas don't sit at the same level by construction (energy is pure similarity, typical 78;
-- handling conflict needs both people kind and calm, typical 54). So "weakest area" compares each
-- area with its typical score: compatibility_area_rank_key() (same as areaRankKey() in
-- lib/compatibilityV2.ts). coaching_suggest_focuses() and personal_insights_build() are replaced
-- with that ordering; nothing else in them changes.
--
-- 1. compatibility_v2_scores(): raw areas, weighted-average overall.
-- 2. compatibility_v2_settings: the calibration columns are dropped (weights stay).
-- 3. compatibility_area_rank_key() (internal).
-- 4. coaching_suggest_focuses() and personal_insights_build(): weakest area by rank key.
-- 5. Recompute every compatibility_results row. Updates only: notify_match_ready fires on
--    insert, so no notifications are sent.
--
-- Run in the Supabase SQL editor, then the read-only checks (all regenerated for this change):
--   20261122100100_compatibility_v2_check.sql
--   20261206100300_coaching_check.sql
--   20261123100200_pair_insights_check.sql
-- One transaction: all or nothing.

begin;

-------------------------------------------------------------------------------
-- 1. compatibility_v2_scores(a, b, type): raw areas, weighted-average overall (unrounded)
--    sim(t)  = 100 - |a.t - b.t|
--    both(t) = 0.5 * (a.t + b.t) / 2 + 0.5 * least(a.t, b.t)
-------------------------------------------------------------------------------

create or replace function public.compatibility_v2_scores(p_a jsonb, p_b jsonb, p_relationship_type text)
returns table (
  out_communication double precision,
  out_energy double precision,
  out_conflict double precision,
  out_values double precision,
  out_overall double precision
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s record;
  a_social double precision := (p_a ->> 'social')::double precision;
  a_curiosity double precision := (p_a ->> 'curiosity')::double precision;
  a_organization double precision := (p_a ->> 'organization')::double precision;
  a_kindness double precision := (p_a ->> 'kindness')::double precision;
  a_chill double precision := (p_a ->> 'chill')::double precision;
  b_social double precision := (p_b ->> 'social')::double precision;
  b_curiosity double precision := (p_b ->> 'curiosity')::double precision;
  b_organization double precision := (p_b ->> 'organization')::double precision;
  b_kindness double precision := (p_b ->> 'kindness')::double precision;
  b_chill double precision := (p_b ->> 'chill')::double precision;
  sim_social double precision;
  sim_curiosity double precision;
  sim_organization double precision;
  sim_kindness double precision;
  sim_chill double precision;
  both_organization double precision;
  both_kindness double precision;
  both_chill double precision;
begin
  -- Unknown relationship type: no score (callers keep the row as it is), never an error.
  select cs.weight_communication, cs.weight_energy, cs.weight_conflict, cs.weight_values
  into s
  from public.compatibility_v2_settings cs
  where cs.relationship_type = p_relationship_type;
  if not found then
    return;
  end if;

  -- Missing traits: no score (callers keep the row as it is).
  if a_social is null or a_curiosity is null or a_organization is null or a_kindness is null or a_chill is null
    or b_social is null or b_curiosity is null or b_organization is null or b_kindness is null or b_chill is null
  then
    return;
  end if;

  sim_social := 100 - abs(a_social - b_social);
  sim_curiosity := 100 - abs(a_curiosity - b_curiosity);
  sim_organization := 100 - abs(a_organization - b_organization);
  sim_kindness := 100 - abs(a_kindness - b_kindness);
  sim_chill := 100 - abs(a_chill - b_chill);
  both_organization := 0.5 * ((a_organization + b_organization) / 2) + 0.5 * least(a_organization, b_organization);
  both_kindness := 0.5 * ((a_kindness + b_kindness) / 2) + 0.5 * least(a_kindness, b_kindness);
  both_chill := 0.5 * ((a_chill + b_chill) / 2) + 0.5 * least(a_chill, b_chill);

  -- Same term order as AREA_TERMS in lib/compatibilityV2.ts (keeps float results identical).
  out_communication := greatest(0, least(100, 0 + 0.35 * sim_social + 0.25 * sim_curiosity + 0.4 * both_kindness));
  out_energy := greatest(0, least(100, 0 + 0.45 * sim_social + 0.35 * sim_curiosity + 0.2 * sim_chill));
  out_conflict := greatest(0, least(100, 0 + 0.4 * both_chill + 0.35 * both_kindness + 0.25 * sim_organization));
  out_values := greatest(0, least(100, 0 + 0.35 * both_organization + 0.2 * sim_organization + 0.25 * sim_curiosity + 0.2 * sim_kindness));

  out_overall := 0 + s.weight_communication * out_communication + s.weight_energy * out_energy
    + s.weight_conflict * out_conflict + s.weight_values * out_values;

  return next;
end;
$$;

comment on function public.compatibility_v2_scores(jsonb, jsonb, text) is
  'Internal (no client execute): compatibility v2 area scores (raw) and overall (weighted average), unrounded. Store with round(x::numeric). Mirrors lib/compatibilityV2.ts.';

revoke execute on function public.compatibility_v2_scores(jsonb, jsonb, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 2. compatibility_v2_settings: weights only
-------------------------------------------------------------------------------

alter table public.compatibility_v2_settings
  drop column if exists area_target,
  drop column if exists communication_center,
  drop column if exists communication_stretch,
  drop column if exists energy_center,
  drop column if exists energy_stretch,
  drop column if exists conflict_center,
  drop column if exists conflict_stretch,
  drop column if exists values_center,
  drop column if exists values_stretch,
  drop column if exists overall_center,
  drop column if exists overall_slope,
  drop column if exists overall_p5,
  drop column if exists overall_p95;

comment on table public.compatibility_v2_settings is
  'Compatibility v2 area weights per relationship type (overall = weighted average of the raw area scores). Read only by compatibility_v2_scores(). Keep lib/compatibilityV2.ts defaults in sync.';

-- The weights don't change; restated so the check below knows what to expect.
update public.compatibility_v2_settings cs
set weight_communication = w.communication, weight_energy = w.energy,
    weight_conflict = w.conflict, weight_values = w.values_area, updated_at = now()
from (values
  ('lover',            0.30::double precision, 0.30::double precision, 0.25::double precision, 0.15::double precision),
  ('business_partner', 0.25, 0.10, 0.20, 0.45),
  ('family',           0.20, 0.05, 0.45, 0.30)
) as w (relationship_type, communication, energy, conflict, values_area)
where cs.relationship_type = w.relationship_type;

-------------------------------------------------------------------------------
-- 3. compatibility_area_rank_key(area, score): tenths above the area's typical score
--    (median of simulated pairs). Same as areaRankKey() in lib/compatibilityV2.ts.
-------------------------------------------------------------------------------

create or replace function public.compatibility_area_rank_key(p_area text, p_score numeric)
returns integer
language sql
immutable
set search_path = public
as $$
  select round(p_score * 10)::integer - case p_area
    when 'communication' then 650
    when 'energy' then 780
    when 'conflict' then 540
    when 'values' then 660
  end;
$$;

comment on function public.compatibility_area_rank_key(text, numeric) is
  'Internal: how far an area score is above its typical score, in tenths (integer). Ranks the weakest area for coaching and personal insights. Same as areaRankKey() in lib/compatibilityV2.ts.';

revoke execute on function public.compatibility_area_rank_key(text, numeric) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 4a. coaching_suggest_focuses(): weakest area by rank key (otherwise unchanged from
--     20261206100100_coaching.sql). Same rules as lib/coaching.ts.
-------------------------------------------------------------------------------

create or replace function public.coaching_suggest_focuses(p_me jsonb, p_them jsonb, p_areas jsonb, p_type text)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_challenges text[];
  v_weakest text;
  v_defaults text[];
  v_result jsonb := '[]'::jsonb;
  v_focus text;
  v_index integer;
begin
  -- Challenges: a gap of 20+ points, or both below 40 on organization / kindness / chill.
  -- In tenths of a point, strongest first, ties in trait order.
  with traits as (
    select t.trait, t.ord,
      round((p_me ->> t.trait)::numeric * 10)::integer as m,
      round((p_them ->> t.trait)::numeric * 10)::integer as th
    from unnest(array['social', 'curiosity', 'organization', 'kindness', 'chill']) with ordinality as t (trait, ord)
  ),
  candidates as (
    select ord,
      case trait
        when 'social' then case when th - m > 0 then 'quality_time' else 'giving_space' end
        when 'curiosity' then 'routine_change'
        when 'organization' then 'planning'
        when 'kindness' then 'appreciation'
        when 'chill' then 'conflict'
      end as focus,
      case
        when abs(th - m) >= 200 then abs(th - m)
        when trait in ('organization', 'kindness', 'chill') and m < 400 and th < 400 then 1000 - (m + th)
      end as weight
    from traits
  )
  select coalesce(array_agg(focus order by weight desc, ord), array[]::text[])
  into v_challenges
  from candidates
  where weight is not null;

  if p_areas is not null then
    select case a.area
        when 'communication' then 'communication'
        when 'energy' then 'quality_time'
        when 'conflict' then 'conflict'
        when 'values' then 'decisions'
      end
    into v_weakest
    from unnest(array['communication', 'energy', 'conflict', 'values']) with ordinality as a (area, ord)
    -- Furthest below the area's typical score (honest scores: areas don't sit at the same level).
    order by public.compatibility_area_rank_key(a.area, (p_areas ->> a.area)::numeric), a.ord
    limit 1;
  end if;

  v_defaults := case p_type
    when 'business_partner' then array['communication', 'decisions', 'planning', 'conflict', 'appreciation', 'routine_change', 'giving_space', 'quality_time']
    when 'family' then array['appreciation', 'communication', 'quality_time', 'conflict', 'planning', 'decisions', 'giving_space', 'routine_change']
    else array['communication', 'appreciation', 'quality_time', 'conflict', 'planning', 'decisions', 'routine_change', 'giving_space']
  end;

  -- Order: top challenge, weakest area, other challenges, defaults. No duplicates, max 3.
  for v_focus, v_index in
    select item.focus, item.n from (
      select v_challenges[1] as focus, 'challenge' as reason, 1 as n
      union all select v_weakest, 'area', 2
      union all select c.focus, 'challenge', 2 + c.ord::integer
        from unnest(v_challenges[2:]) with ordinality as c (focus, ord)
      union all select d.focus, 'default', 100 + d.ord::integer
        from unnest(v_defaults) with ordinality as d (focus, ord)
    ) item
    where item.focus is not null
    order by item.n
  loop
    exit when jsonb_array_length(v_result) >= 3;
    continue when v_result @> jsonb_build_array(jsonb_build_object('focus', v_focus));
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'focus', v_focus,
      'reason', case when v_index = 1 or (v_index > 2 and v_index < 100) then 'challenge'
                     when v_index = 2 then 'area'
                     else 'default' end
    ));
  end loop;

  return v_result;
end;
$$;

revoke execute on function public.coaching_suggest_focuses(jsonb, jsonb, jsonb, text) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 4b. personal_insights_build(): weakest-area fallback by rank key (otherwise unchanged from
--     20261123100000_pair_insights.sql). Same rules as lib/personalInsights.ts.
-------------------------------------------------------------------------------

create or replace function public.personal_insights_build(
  p_me jsonb,
  p_them jsonb,
  p_relationship_type text,
  p_name text,
  p_areas jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c_version constant integer := 2; -- library.json "version"
  c_traits constant text[] := array['social', 'curiosity', 'organization', 'kindness', 'chill'];
  c_areas constant text[] := array['communication', 'energy', 'conflict', 'values'];
  -- Overlaps that lean challenge when both are low.
  c_overlap_risks constant text[] := array['organization', 'kindness', 'chill'];
  -- Cross-trait pairs (a + b), in tie-break order.
  c_cross_a constant integer[] := array[1, 1, 1, 1, 2, 2, 2, 3, 3, 4];
  c_cross_b constant integer[] := array[2, 3, 4, 5, 3, 4, 5, 4, 5, 5];
  -- Thresholds in tenths of a point (library.json levels + PERSONAL_INSIGHTS_RULES).
  c_level_high constant integer := 600;
  c_level_low constant integer := 400;
  c_stand_out constant integer := 100;
  c_big_gap constant integer := 200;
  c_extra_challenge constant integer[] := array[300, 400]; -- 2nd, 3rd challenge
  c_cross_gap constant integer := 100;

  v_me integer[] := array[]::integer[];
  v_them integer[] := array[]::integer[];
  v_combo text[] := array[null, null, null, null, null]::text[];
  v_weight integer[] := array[0, 0, 0, 0, 0];
  v_lean text[] := array[null, null, null, null, null]::text[];
  v_gap integer;
  i integer;
  k integer;
  t integer;
  v_free integer;

  v_candidates integer[];
  v_challenge_traits integer[] := array[]::integer[];
  v_strength_traits integer[];
  v_similar_traits integer[] := array[]::integer[];
  v_used integer[];
  v_tip_traits integer[] := array[]::integer[];
  v_ordered integer[];
  v_by_gap integer[];
  v_closest integer[];
  v_card integer[];

  v_cross_key text;
  v_cross_direction text;
  v_cross_value integer;
  v_best_key text;
  v_best_direction text;
  v_best_value integer;
  a integer;
  b integer;

  v_level text;
  v_label text;
  v_their_who text;
  v_your_who text;
  v_strengths text[] := array[]::text[];
  v_challenges text[] := array[]::text[];
  v_tips text[] := array[]::text[];
  v_weak_area text;
begin
  if p_me is null or p_them is null or p_name is null
    or p_relationship_type is null or p_relationship_type not in ('lover', 'business_partner', 'family') then
    return null;
  end if;
  if exists (
    select 1 from unnest(c_traits) as u (trait)
    where coalesce(jsonb_typeof(p_me -> u.trait), '') <> 'number'
       or coalesce(jsonb_typeof(p_them -> u.trait), '') <> 'number'
  ) then
    return null;
  end if;

  -- Scores in tenths, by trait index 1..5.
  for i in 1..5 loop
    v_me := v_me || round((p_me ->> c_traits[i])::numeric * 10)::integer;
    v_them := v_them || round((p_them ->> c_traits[i])::numeric * 10)::integer;
  end loop;

  -- 1. Combo, weight and lean per trait.
  for i in 1..5 loop
    v_gap := v_them[i] - v_me[i];
    if abs(v_gap) >= c_big_gap then
      v_combo[i] := case when v_gap > 0 then 'they_higher' else 'you_higher' end;
      v_weight[i] := abs(v_gap);
    elsif v_me[i] >= c_level_high and v_them[i] >= c_level_high then
      v_combo[i] := 'both_high';
      v_weight[i] := abs(v_me[i] + v_them[i] - 1000);
    elsif v_me[i] < c_level_low and v_them[i] < c_level_low then
      v_combo[i] := 'both_low';
      v_weight[i] := abs(v_me[i] + v_them[i] - 1000);
    end if;
    if v_combo[i] in ('they_higher', 'you_higher')
      or (v_combo[i] = 'both_low' and c_traits[i] = any (c_overlap_risks)) then
      v_lean[i] := 'challenge';
    elsif v_combo[i] is not null then
      v_lean[i] := 'strength';
    end if;
  end loop;

  -- 2. Challenges: challenge-leaning combos by weight. An extra one needs its threshold and
  -- as many combo traits still free for strengths as there are challenges.
  select coalesce(array_agg(g.i order by v_weight[g.i] desc, g.i), array[]::integer[])
  into v_candidates
  from generate_series(1, 5) as g (i)
  where v_lean[g.i] = 'challenge';

  if cardinality(v_candidates) >= 1 then
    v_challenge_traits := array[v_candidates[1]];
  end if;
  for k in 2..3 loop
    exit when k > cardinality(v_candidates);
    t := v_candidates[k];
    exit when v_weight[t] < c_extra_challenge[k - 1];
    select count(*) into v_free
    from generate_series(1, 5) as g (i)
    where v_combo[g.i] is not null and g.i <> t and not (g.i = any (v_challenge_traits));
    exit when v_free < cardinality(v_challenge_traits) + 1;
    v_challenge_traits := v_challenge_traits || t;
  end loop;

  if cardinality(v_challenge_traits) > 0 then
    foreach t in array v_challenge_traits loop
      v_challenges := v_challenges || public.personal_insights_capitalize(replace(
        public.personal_insights_pair_text('pair_challenge', c_traits[t], v_combo[t], p_relationship_type), '{name}', p_name));
    end loop;
  elsif p_areas is not null and jsonb_typeof(p_areas) = 'object' and not exists (
    select 1 from unnest(c_areas) as u (area) where coalesce(jsonb_typeof(p_areas -> u.area), '') <> 'number'
  ) then
    -- No challenge found: the weakest area's advice (relative to its typical score).
    select u.area into v_weak_area
    from unnest(c_areas) with ordinality as u (area, idx)
    -- Furthest below the area's typical score (honest scores: areas don't sit at the same level).
    order by public.compatibility_area_rank_key(u.area, (p_areas ->> u.area)::numeric) asc, u.idx
    limit 1;
    v_challenges := array[public.personal_insights_pair_text('area', v_weak_area, 'weak', p_relationship_type)];
  else
    -- v1 row (no areas): the generic challenge.
    v_challenges := array[public.personal_insights_pair_text('generic', 'challenge', '', p_relationship_type)];
  end if;

  -- 3. Strengths: strength-leaning shared combos, then gap combos, then overlap risks; max 3.
  select coalesce(array_agg(s.i order by s.grp, s.w desc, s.i), array[]::integer[])
  into v_strength_traits
  from (
    select g.i, v_weight[g.i] as w,
           case when v_lean[g.i] = 'strength' then 1
                when v_combo[g.i] in ('they_higher', 'you_higher') then 2
                else 3 end as grp
    from generate_series(1, 5) as g (i)
    where v_combo[g.i] is not null and not (g.i = any (v_challenge_traits))
  ) s;
  v_strength_traits := coalesce(v_strength_traits[1:3], array[]::integer[]);
  v_used := v_challenge_traits || v_strength_traits;

  if cardinality(v_strength_traits) > 0 then
    foreach t in array v_strength_traits loop
      v_strengths := v_strengths || public.personal_insights_capitalize(replace(
        public.personal_insights_pair_text('pair_strength', c_traits[t], v_combo[t], p_relationship_type), '{name}', p_name));
    end loop;
  end if;

  -- Fewer than 2: the "similar" text of the closest unused traits.
  select array_agg(g.i order by abs(v_them[g.i] - v_me[g.i]), g.i) into v_closest
  from generate_series(1, 5) as g (i);
  foreach t in array v_closest loop
    exit when cardinality(v_strengths) >= 2;
    if not (t = any (v_used)) then
      v_strengths := v_strengths || public.personal_insights_capitalize(replace(
        public.personal_insights_pair_text('similar', c_traits[t], '', ''), '{name}', p_name));
      v_used := v_used || t;
    end if;
  end loop;

  -- 4. Cross-trait complement: optional 3rd strength, on two traits not used yet.
  if cardinality(v_strengths) = 2 then
    for k in 1..cardinality(c_cross_a) loop
      a := c_cross_a[k];
      b := c_cross_b[k];
      continue when a = any (v_used) or b = any (v_used);
      v_cross_direction := null;
      if v_them[a] >= c_level_high and v_me[a] < c_level_high and v_them[a] - v_me[a] >= c_cross_gap
        and v_me[b] >= c_level_high and v_them[b] < c_level_high and v_me[b] - v_them[b] >= c_cross_gap then
        v_cross_direction := 'they_first';
        v_cross_value := v_them[a] - v_me[a] + v_me[b] - v_them[b];
      elsif v_me[a] >= c_level_high and v_them[a] < c_level_high and v_me[a] - v_them[a] >= c_cross_gap
        and v_them[b] >= c_level_high and v_me[b] < c_level_high and v_them[b] - v_me[b] >= c_cross_gap then
        v_cross_direction := 'you_first';
        v_cross_value := v_me[a] - v_them[a] + v_them[b] - v_me[b];
      end if;
      if v_cross_direction is not null and (v_best_key is null or v_cross_value > v_best_value) then
        v_best_key := c_traits[a] || '+' || c_traits[b];
        v_best_direction := v_cross_direction;
        v_best_value := v_cross_value;
      end if;
    end loop;
    if v_best_key is not null then
      v_strengths := v_strengths || public.personal_insights_capitalize(replace(
        public.personal_insights_pair_text('cross', v_best_key, v_best_direction, p_relationship_type), '{name}', p_name));
    end if;
  end if;

  -- 5. Tips (about them): top trait, biggest gap, then by stand-out; challenge traits skipped
  -- unless fewer than 3 traits are left.
  select array_agg(g.i order by abs(v_them[g.i] - 500) desc, g.i) into v_ordered
  from generate_series(1, 5) as g (i);
  select array_agg(g.i order by abs(v_them[g.i] - v_me[g.i]) desc, g.i) into v_by_gap
  from generate_series(1, 5) as g (i);

  foreach t in array v_ordered loop
    if not (t = any (v_challenge_traits)) then
      v_tip_traits := v_tip_traits || t;
      exit;
    end if;
  end loop;
  foreach t in array v_by_gap loop
    if not (t = any (v_challenge_traits)) and not (t = any (v_tip_traits)) then
      v_tip_traits := v_tip_traits || t;
      exit;
    end if;
  end loop;
  foreach t in array v_ordered loop
    exit when cardinality(v_tip_traits) >= 3;
    if not (t = any (v_challenge_traits)) and not (t = any (v_tip_traits)) then
      v_tip_traits := v_tip_traits || t;
    end if;
  end loop;
  foreach t in array v_ordered loop
    exit when cardinality(v_tip_traits) >= 3;
    if not (t = any (v_tip_traits)) then
      v_tip_traits := v_tip_traits || t;
    end if;
  end loop;
  foreach t in array v_tip_traits loop
    v_level := case when v_them[t] >= c_level_high then 'high' when v_them[t] < c_level_low then 'low' else 'medium' end;
    v_tips := v_tips || public.personal_insights_capitalize(replace(
      public.personal_insights_trait_text(c_traits[t], v_level, p_relationship_type, 'tip'), '{name}', p_name));
  end loop;

  -- 6. Card 1 (them): their 1-2 stand-out traits.
  v_label := public.personal_insights_capitalize(
    replace(public.personal_insights_pair_text('label', '', '', p_relationship_type), '{name}', p_name)
  );
  select array_agg(s.i order by s.n) into v_card
  from (
    select g.i, row_number() over (order by abs(v_them[g.i] - 500) desc, g.i) as n
    from generate_series(1, 5) as g (i)
  ) s
  where s.n <= 2 and abs(v_them[s.i] - 500) >= c_stand_out;

  if v_card is null then
    v_their_who := v_label || ' ' || public.personal_insights_pair_text('balanced', '', '', p_relationship_type) || '.';
  else
    t := v_card[1];
    v_level := case when v_them[t] >= c_level_high then 'high' when v_them[t] < c_level_low then 'low' else 'medium' end;
    v_their_who := v_label || ' ' || public.personal_insights_trait_text(c_traits[t], v_level, p_relationship_type, 'who') || '.';
    if cardinality(v_card) > 1 then
      t := v_card[2];
      v_level := case when v_them[t] >= c_level_high then 'high' when v_them[t] < c_level_low then 'low' else 'medium' end;
      -- Sentence 2 starts with "They" (plural form), so the name isn't repeated.
      v_their_who := v_their_who || ' ' || public.personal_insights_trait_text(c_traits[t], v_level, p_relationship_type, 'who_they') || '.';
    end if;
  end if;

  -- 7. Card 2 (you): your 1-2 stand-out traits.
  select array_agg(s.i order by s.n) into v_card
  from (
    select g.i, row_number() over (order by abs(v_me[g.i] - 500) desc, g.i) as n
    from generate_series(1, 5) as g (i)
  ) s
  where s.n <= 2 and abs(v_me[s.i] - 500) >= c_stand_out;

  if v_card is null then
    v_your_who := public.personal_insights_pair_text('you_balanced', '', '', p_relationship_type);
  else
    t := v_card[1];
    v_level := case when v_me[t] >= c_level_high then 'high' when v_me[t] < c_level_low then 'low' else 'medium' end;
    v_your_who := public.personal_insights_trait_text(c_traits[t], v_level, p_relationship_type, 'you');
    if cardinality(v_card) > 1 then
      t := v_card[2];
      v_level := case when v_me[t] >= c_level_high then 'high' when v_me[t] < c_level_low then 'low' else 'medium' end;
      v_your_who := v_your_who || ' ' || public.personal_insights_trait_text(c_traits[t], v_level, p_relationship_type, 'you_also');
    end if;
  end if;

  return jsonb_build_object(
    'version', c_version,
    'them', jsonb_build_object('name', p_name, 'who', v_their_who),
    'you', jsonb_build_object('who', v_your_who),
    'strengths', to_jsonb(v_strengths),
    'challenges', to_jsonb(v_challenges),
    'tips', to_jsonb(v_tips)
  );
end;
$$;

revoke execute on function public.personal_insights_build(jsonb, jsonb, text, text, jsonb) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 5. Recompute every compatibility_results row (updates only: no notifications)
-------------------------------------------------------------------------------

do $$
declare
  v_pair record;
  v_updated integer := 0;
  v_total integer;
  v_still_v1 integer;
begin
  for v_pair in
    select distinct least(cr.user_a_id, cr.user_b_id) as user_x, greatest(cr.user_a_id, cr.user_b_id) as user_y, cr.relationship_type
    from public.compatibility_results cr
    where cr.relationship_type is not null
  loop
    v_updated := v_updated + public.compatibility_v2_refresh_pair(v_pair.user_x, v_pair.user_y, v_pair.relationship_type::text);
  end loop;

  select count(*) into v_total from public.compatibility_results;
  select count(*) into v_still_v1 from public.compatibility_results where compatibility_version = 1;
  raise notice 'Honest compatibility scores: % of % rows recomputed, % still v1 (missing quiz result, profile or relationship type).',
    v_updated, v_total, v_still_v1;
end;
$$;

-------------------------------------------------------------------------------
-- 6. Self-check: identical people score 100 everywhere when kind, calm and organized
-------------------------------------------------------------------------------

do $$
declare
  s record;
  v_max constant jsonb := '{"social": 50, "curiosity": 50, "organization": 100, "kindness": 100, "chill": 100}';
begin
  select * into s from public.compatibility_v2_scores(v_max, v_max, 'lover');
  if s.out_overall is null or abs(s.out_overall - 100) > 0.0001 then
    raise exception 'compatibility_v2_scores() self-check failed: expected 100, got %', s.out_overall;
  end if;
  if public.compatibility_area_rank_key('conflict', 54) <> 0 or public.compatibility_area_rank_key('energy', 85) <> 70 then
    raise exception 'compatibility_area_rank_key() self-check failed';
  end if;
end;
$$;

commit;
