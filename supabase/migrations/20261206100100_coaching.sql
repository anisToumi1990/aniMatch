-- Coaching plans ("daily plan", part of the coaching subscription: 20261206100000_subscriptions.sql).
--
-- Per match, a subscriber picks one focus for 2 weeks and gets one small action a day
-- (Done / Skip, streak), a check-in every 7 days (1-5, keep / switch) and, after 14 days,
-- keep (another 2 weeks), switch or stop. Actions are things the viewer does: the other
-- person doesn't need to subscribe.
--
--   coaching_focuses / coaching_actions / coaching_texts   content (paid): no client access.
--                    Seeded by 20261206100200_coaching_seed.sql (scripts/coaching-build.js).
--   coaching_plans / coaching_action_log / coaching_checkins   the user's own data: clients
--                    read their own rows; every write goes through the RPCs below.
--
-- Rules (same as lib/coaching.ts, checked by 20261206100300_coaching_check.sql):
--   coaching_suggest_focuses()  3 focuses from the pair's challenges + weakest area
--   coaching_action_position()  the day's action: a per-plan permutation of the pool, so
--                               the same day always gives the same action and nothing
--                               repeats until the pool is used
--   coaching_streak_from()      consecutive Done days ending today (or yesterday)
--   coaching_checkin_week()     the check-in due (every 7 days; every 2nd ends a cycle)
--
-- RPCs (authenticated, SECURITY DEFINER, caller checked): get_coaching_overview,
-- start_coaching_plan, log_coaching_action, submit_coaching_checkin, stop_coaching_plan,
-- get_coaching_today. They return finished texts only: never trait scores, and focus
-- suggestions only for matches the caller has unlocked.
--
-- "Today" is the caller's local date (p_today), accepted within a day of the server's date.
--
-- Run in the Supabase SQL editor after 20261206100000_subscriptions.sql.

begin;

-------------------------------------------------------------------------------
-- 1. Content tables (no client access)
-------------------------------------------------------------------------------

create table if not exists public.coaching_focuses (
  key text primary key check (key ~ '^[a-z_]+$'),
  sort_order integer not null,
  label text not null,
  -- Lowercase, used mid-sentence: "How did {focus} go with Sam this week?"
  phrase text not null,
  blurb text not null
);

create table if not exists public.coaching_actions (
  -- "<focus>.<relationship_type>.<nn>"
  id text primary key,
  focus text not null references public.coaching_focuses (key) on update cascade,
  relationship_type text not null check (relationship_type in ('lover', 'business_partner', 'family')),
  position integer not null check (position >= 1),
  action_text text not null,
  why_text text not null,
  unique (focus, relationship_type, position)
);

create table if not exists public.coaching_texts (
  key text primary key,
  text text not null
);

alter table public.coaching_focuses enable row level security;
alter table public.coaching_actions enable row level security;
alter table public.coaching_texts enable row level security;

revoke all on public.coaching_focuses from public, anon, authenticated;
revoke all on public.coaching_actions from public, anon, authenticated;
revoke all on public.coaching_texts from public, anon, authenticated;

-------------------------------------------------------------------------------
-- 2. User tables (read own rows; writes through the RPCs only)
-------------------------------------------------------------------------------

create table if not exists public.coaching_plans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  compatibility_result_id bigint not null references public.compatibility_results (id) on delete cascade,
  focus text not null references public.coaching_focuses (key) on update cascade,
  -- active: running. switched: replaced by a plan with another focus. stopped: ended by the user.
  status text not null default 'active' check (status in ('active', 'switched', 'stopped')),
  -- The user's local date on day 1.
  started_on date not null,
  -- Picks this plan's order of actions (coaching_action_position).
  seed integer not null check (seed >= 0 and seed < 1000000),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

-- One active plan per user and match.
create unique index if not exists coaching_plans_one_active_idx
  on public.coaching_plans (user_id, compatibility_result_id)
  where status = 'active';
create index if not exists coaching_plans_user_idx on public.coaching_plans (user_id, status);

create table if not exists public.coaching_action_log (
  id bigint generated always as identity primary key,
  plan_id bigint not null references public.coaching_plans (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 0 = the plan's first day.
  day_index integer not null check (day_index >= 0),
  action_id text not null references public.coaching_actions (id) on update cascade,
  outcome text not null check (outcome in ('done', 'skipped')),
  logged_at timestamptz not null default now(),
  unique (plan_id, day_index)
);

create table if not exists public.coaching_checkins (
  id bigint generated always as identity primary key,
  plan_id bigint not null references public.coaching_plans (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  week integer not null check (week >= 1),
  rating integer not null check (rating between 1 and 5),
  decision text not null check (decision in ('keep', 'switch', 'stop')),
  created_at timestamptz not null default now(),
  unique (plan_id, week)
);

alter table public.coaching_plans enable row level security;
alter table public.coaching_action_log enable row level security;
alter table public.coaching_checkins enable row level security;

drop policy if exists "Users can read their own coaching plans" on public.coaching_plans;
create policy "Users can read their own coaching plans"
  on public.coaching_plans for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own coaching log" on public.coaching_action_log;
create policy "Users can read their own coaching log"
  on public.coaching_action_log for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own coaching check-ins" on public.coaching_checkins;
create policy "Users can read their own coaching check-ins"
  on public.coaching_checkins for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.coaching_plans from public, anon, authenticated;
revoke all on public.coaching_action_log from public, anon, authenticated;
revoke all on public.coaching_checkins from public, anon, authenticated;
grant select on public.coaching_plans to authenticated;
grant select on public.coaching_action_log to authenticated;
grant select on public.coaching_checkins to authenticated;

-------------------------------------------------------------------------------
-- 3. Rules (pure; same as lib/coaching.ts)
-------------------------------------------------------------------------------

-- [{focus, reason}] x 3. reason: challenge | area | default.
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
    order by round((p_areas ->> a.area)::numeric * 10), a.ord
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

-- 1-based position in a pool of p_n actions for day p_day (0 = start) of a plan.
create or replace function public.coaching_action_position(p_seed integer, p_day integer, p_n integer)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  v_multipliers integer[];
  v_block bigint;
  v_r bigint;
  v_a bigint;
  v_b bigint;
begin
  if p_seed is null or p_seed < 0 or p_day is null or p_day < 0 or p_n is null or p_n < 1 then
    raise exception 'coaching_action_position: invalid arguments' using errcode = '22023';
  end if;
  v_multipliers := array(
    select a from generate_series(1, greatest(p_n - 1, 1)) as a where gcd(a, p_n) = 1 order by a
  );
  v_block := p_day / p_n;
  v_r := p_day % p_n;
  v_a := v_multipliers[((p_seed::bigint + v_block) % cardinality(v_multipliers)) + 1];
  v_b := (p_seed::bigint + 7 * v_block) % p_n;
  return ((v_a * v_r + v_b) % p_n)::integer + 1;
end;
$$;

create or replace function public.coaching_streak_from(p_done integer[], p_day integer)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  v_done integer[] := coalesce(p_done, array[]::integer[]);
  v_day integer;
  v_count integer := 0;
begin
  v_day := case when p_day = any (v_done) then p_day else p_day - 1 end;
  while v_day >= 0 and v_day = any (v_done) loop
    v_count := v_count + 1;
    v_day := v_day - 1;
  end loop;
  return v_count;
end;
$$;

-- {week, is_end_of_cycle} or null.
create or replace function public.coaching_checkin_week(p_day integer, p_answered integer[])
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_week integer := p_day / 7;
begin
  if v_week < 1 or v_week = any (coalesce(p_answered, array[]::integer[])) then
    return null;
  end if;
  return jsonb_build_object('week', v_week, 'is_end_of_cycle', v_week % 2 = 0);
end;
$$;

-------------------------------------------------------------------------------
-- 4. Internal helpers
-------------------------------------------------------------------------------

create or replace function public.coaching_text(p_key text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select t.text from public.coaching_texts t where t.key = p_key), '');
$$;

-- Fills {focus} then {name} (so a name can't inject a placeholder) and capitalizes the start.
create or replace function public.coaching_fill(p_text text, p_name text, p_focus text)
returns text
language sql
immutable
set search_path = public
as $$
  select upper(left(x, 1)) || substr(x, 2)
  from (select replace(replace(coalesce(p_text, ''), '{focus}', coalesce(p_focus, '')), '{name}', coalesce(p_name, '')) as x) filled;
$$;

-- The caller's local date must be within a day of the server's.
create or replace function public.coaching_require_today(p_today date)
returns void
language plpgsql
stable
set search_path = public
as $$
begin
  if p_today is null or p_today < current_date - 1 or p_today > current_date + 1 then
    raise exception 'coaching: invalid date %', p_today using errcode = '22023';
  end if;
end;
$$;

-- Everything the app shows about one plan, on p_today. No access check: callers check.
create or replace function public.coaching_plan_state(p_plan_id bigint, p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan record;
  v_match record;
  v_focus record;
  v_name text;
  v_day integer;
  v_pool integer;
  v_action record;
  v_done integer[];
  v_outcome text;
  v_answered integer[];
  v_ratings jsonb;
  v_cycle_start integer;
  v_due jsonb;
  v_checkin jsonb;
  v_end jsonb;
  v_ended_from integer;
  v_done_ended integer;
begin
  select * into v_plan from public.coaching_plans where id = p_plan_id;
  if not found then
    return null;
  end if;

  select r.user_a_id, r.user_b_id, r.relationship_type::text as relationship_type into v_match
  from public.compatibility_results r where r.id = v_plan.compatibility_result_id;
  if not found then
    return null;
  end if;

  select * into v_focus from public.coaching_focuses where key = v_plan.focus;
  v_name := public.notification_first_name(
    case when v_match.user_a_id = v_plan.user_id then v_match.user_b_id else v_match.user_a_id end
  );
  v_day := greatest(p_today - v_plan.started_on, 0);

  select count(*) into v_pool
  from public.coaching_actions a
  where a.focus = v_plan.focus and a.relationship_type = v_match.relationship_type;
  if v_pool = 0 then
    return null; -- content not seeded
  end if;

  select a.id, a.action_text, a.why_text into v_action
  from public.coaching_actions a
  where a.focus = v_plan.focus and a.relationship_type = v_match.relationship_type
  order by a.position, a.id
  offset public.coaching_action_position(v_plan.seed, v_day, v_pool) - 1
  limit 1;

  select coalesce(array_agg(l.day_index) filter (where l.outcome = 'done'), array[]::integer[])
  into v_done
  from public.coaching_action_log l where l.plan_id = p_plan_id;

  select l.outcome into v_outcome
  from public.coaching_action_log l where l.plan_id = p_plan_id and l.day_index = v_day;

  select coalesce(array_agg(c.week order by c.week), array[]::integer[]),
         coalesce(jsonb_agg(jsonb_build_object('week', c.week, 'rating', c.rating) order by c.week), '[]'::jsonb)
  into v_answered, v_ratings
  from public.coaching_checkins c where c.plan_id = p_plan_id;

  v_cycle_start := (v_day / 14) * 14;
  v_due := public.coaching_checkin_week(v_day, v_answered);

  if v_due is not null then
    if (v_due ->> 'is_end_of_cycle')::boolean then
      -- The cycle that just ended: the 14 days before this check-in's week boundary.
      v_ended_from := ((v_due ->> 'week')::integer - 2) * 7;
      select count(*) into v_done_ended from unnest(v_done) d where d between v_ended_from and v_ended_from + 13;
      v_end := jsonb_build_object(
        'title', public.coaching_fill(public.coaching_text('end.title'), v_name, v_focus.phrase),
        'body', replace(replace(public.coaching_text('end.body'), '{done}', v_done_ended::text), '{days}', '14'),
        'keep', public.coaching_text('end.keep'),
        'keep_hint', public.coaching_fill(public.coaching_text('end.keep_hint'), v_name, v_focus.phrase),
        'switch', public.coaching_text('end.switch'),
        'switch_hint', public.coaching_fill(public.coaching_text('end.switch_hint'), v_name, v_focus.phrase),
        'stop', public.coaching_text('end.stop'),
        'stop_hint', public.coaching_text('end.stop_hint')
      );
    end if;
    v_checkin := jsonb_build_object(
      'week', (v_due ->> 'week')::integer,
      'is_end_of_cycle', (v_due ->> 'is_end_of_cycle')::boolean,
      'question', public.coaching_fill(public.coaching_text('checkin.question'), v_name, v_focus.phrase),
      'scale', jsonb_build_array(
        public.coaching_text('checkin.scale.1'), public.coaching_text('checkin.scale.2'),
        public.coaching_text('checkin.scale.3'), public.coaching_text('checkin.scale.4'),
        public.coaching_text('checkin.scale.5')
      ),
      'keep', public.coaching_text('checkin.keep'),
      'switch', public.coaching_text('checkin.switch'),
      'feedback', jsonb_build_object(
        'low', public.coaching_text('checkin.feedback_low'),
        'mid', public.coaching_text('checkin.feedback_mid'),
        'high', public.coaching_text('checkin.feedback_high')
      ),
      'end', v_end
    );
  end if;

  return jsonb_build_object(
    'plan_id', v_plan.id,
    'result_id', v_plan.compatibility_result_id,
    'name', v_name,
    'relationship_type', v_match.relationship_type,
    'focus', v_plan.focus,
    'focus_label', v_focus.label,
    'started_on', v_plan.started_on,
    'day', (v_day % 14) + 1,
    'cycle', (v_day / 14) + 1,
    'plan_days', 14,
    'action', jsonb_build_object(
      'id', v_action.id,
      'text', public.coaching_fill(v_action.action_text, v_name, v_focus.phrase),
      'why', v_action.why_text
    ),
    'today_outcome', v_outcome,
    'streak', public.coaching_streak_from(v_done, v_day),
    'done_in_cycle', (select count(*) from unnest(v_done) d where d between v_cycle_start and v_cycle_start + 13),
    'ratings', v_ratings,
    'checkin', v_checkin
  );
end;
$$;

-- The caller's active plan by id (raises if it isn't theirs or isn't active).
create or replace function public.coaching_own_active_plan(p_plan_id bigint)
returns public.coaching_plans
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan public.coaching_plans;
begin
  select * into v_plan from public.coaching_plans where id = p_plan_id;
  if not found or auth.uid() is null or v_plan.user_id is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_plan.status <> 'active' then
    raise exception 'coaching: plan is not active' using errcode = '22023';
  end if;
  return v_plan;
end;
$$;

-- Starts a plan (replacing the active one for that match, if any). No checks: callers check.
create or replace function public.coaching_start(p_user_id uuid, p_result_id bigint, p_focus text, p_today date)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  update public.coaching_plans
  set status = 'switched', ended_at = now()
  where user_id = p_user_id and compatibility_result_id = p_result_id and status = 'active';

  insert into public.coaching_plans (user_id, compatibility_result_id, focus, started_on, seed)
  values (p_user_id, p_result_id, p_focus, p_today, floor(random() * 1000000)::integer)
  returning id into v_id;
  return v_id;
end;
$$;

-------------------------------------------------------------------------------
-- 5. RPCs
-------------------------------------------------------------------------------

-- Match detail: suggestions, every focus, and the active plan (subscribers).
create or replace function public.get_coaching_overview(p_result_id bigint, p_today date)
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
  v_is_subscribed boolean;
  v_me jsonb;
  v_them jsonb;
  v_areas jsonb;
  v_neutral jsonb := '{"social":50,"curiosity":50,"organization":50,"kindness":50,"chill":50}'::jsonb;
  v_suggestions jsonb;
  v_focuses jsonb;
  v_plan_id bigint;
begin
  if v_uid is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select r.user_a_id, r.user_b_id, r.relationship_type::text as relationship_type, r.compatibility_version,
         r.communication_score, r.energy_score, r.conflict_score, r.values_score
  into v_row
  from public.compatibility_results r where r.id = p_result_id;
  if not found or (v_uid is distinct from v_row.user_a_id and v_uid is distinct from v_row.user_b_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  v_is_subscribed := public.has_coaching_subscription(v_uid);

  -- Suggestions come from the pair's traits and areas: unlocked matches only.
  if not public.match_is_unlocked(p_result_id, v_uid) then
    return jsonb_build_object('is_subscribed', v_is_subscribed, 'is_unlocked', false,
      'suggestions', '[]'::jsonb, 'focuses', '[]'::jsonb, 'plan', null);
  end if;

  perform public.coaching_require_today(p_today);

  v_other := case when v_row.user_a_id = v_uid then v_row.user_b_id else v_row.user_a_id end;
  v_me := public.compatibility_v2_traits(v_uid);
  v_them := public.compatibility_v2_traits(v_other);
  if v_me is null or v_them is null then
    -- No traits yet: no challenges, the default order only.
    v_me := v_neutral;
    v_them := v_neutral;
  end if;
  if v_row.compatibility_version = 2
    and v_row.communication_score is not null and v_row.energy_score is not null
    and v_row.conflict_score is not null and v_row.values_score is not null then
    v_areas := jsonb_build_object(
      'communication', v_row.communication_score, 'energy', v_row.energy_score,
      'conflict', v_row.conflict_score, 'values', v_row.values_score
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'focus', f.key, 'label', f.label, 'blurb', f.blurb,
      'reason', public.coaching_text('reason.' || (s.item ->> 'reason'))
    ) order by s.ord), '[]'::jsonb)
  into v_suggestions
  from jsonb_array_elements(public.coaching_suggest_focuses(v_me, v_them, v_areas, v_row.relationship_type))
    with ordinality as s (item, ord)
  join public.coaching_focuses f on f.key = s.item ->> 'focus';

  select coalesce(jsonb_agg(jsonb_build_object('focus', f.key, 'label', f.label, 'blurb', f.blurb) order by f.sort_order), '[]'::jsonb)
  into v_focuses
  from public.coaching_focuses f;

  if v_is_subscribed then
    select p.id into v_plan_id from public.coaching_plans p
    where p.user_id = v_uid and p.compatibility_result_id = p_result_id and p.status = 'active';
  end if;

  return jsonb_build_object(
    'is_subscribed', v_is_subscribed,
    'is_unlocked', true,
    'suggestions', v_suggestions,
    'focuses', v_focuses,
    'plan', case when v_plan_id is not null then public.coaching_plan_state(v_plan_id, p_today) end
  );
end;
$$;

create or replace function public.start_coaching_plan(p_result_id bigint, p_focus text, p_today date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id bigint;
begin
  if v_uid is null or not exists (
    select 1 from public.compatibility_results r
    where r.id = p_result_id and (r.user_a_id = v_uid or r.user_b_id = v_uid)
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not public.has_coaching_subscription(v_uid) then
    raise exception 'subscription_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.coaching_focuses f where f.key = p_focus) then
    raise exception 'coaching: unknown focus %', p_focus using errcode = '22023';
  end if;
  perform public.coaching_require_today(p_today);

  v_id := public.coaching_start(v_uid, p_result_id, p_focus, p_today);
  return public.coaching_plan_state(v_id, p_today);
end;
$$;

-- Done / Skip for today's action (can be changed during the day; past days can't).
create or replace function public.log_coaching_action(p_plan_id bigint, p_today date, p_outcome text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.coaching_plans;
  v_state jsonb;
begin
  v_plan := public.coaching_own_active_plan(p_plan_id);
  if not public.has_coaching_subscription(v_plan.user_id) then
    raise exception 'subscription_required' using errcode = '42501';
  end if;
  if p_outcome not in ('done', 'skipped') then
    raise exception 'coaching: invalid outcome' using errcode = '22023';
  end if;
  perform public.coaching_require_today(p_today);
  if p_today < v_plan.started_on then
    raise exception 'coaching: plan has not started' using errcode = '22023';
  end if;

  v_state := public.coaching_plan_state(p_plan_id, p_today);
  insert into public.coaching_action_log (plan_id, user_id, day_index, action_id, outcome)
  values (p_plan_id, v_plan.user_id, p_today - v_plan.started_on, v_state -> 'action' ->> 'id', p_outcome)
  on conflict (plan_id, day_index) do update set outcome = excluded.outcome, logged_at = now();

  return public.coaching_plan_state(p_plan_id, p_today);
end;
$$;

-- Answers the check-in that is due. keep: carry on. switch: new plan with p_new_focus.
-- stop: end the plan. Returns { plan: state | null }.
create or replace function public.submit_coaching_checkin(
  p_plan_id bigint,
  p_today date,
  p_rating integer,
  p_decision text,
  p_new_focus text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.coaching_plans;
  v_answered integer[];
  v_due jsonb;
  v_new_id bigint;
begin
  v_plan := public.coaching_own_active_plan(p_plan_id);
  if not public.has_coaching_subscription(v_plan.user_id) then
    raise exception 'subscription_required' using errcode = '42501';
  end if;
  perform public.coaching_require_today(p_today);
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'coaching: rating must be 1-5' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('keep', 'switch', 'stop') then
    raise exception 'coaching: invalid decision' using errcode = '22023';
  end if;
  if p_decision = 'switch' and (
    p_new_focus is null or p_new_focus = v_plan.focus
    or not exists (select 1 from public.coaching_focuses f where f.key = p_new_focus)
  ) then
    raise exception 'coaching: pick a different focus to switch to' using errcode = '22023';
  end if;

  select coalesce(array_agg(c.week), array[]::integer[]) into v_answered
  from public.coaching_checkins c where c.plan_id = p_plan_id;
  v_due := public.coaching_checkin_week(greatest(p_today - v_plan.started_on, 0), v_answered);
  if v_due is null then
    raise exception 'coaching: no check-in due' using errcode = '22023';
  end if;

  insert into public.coaching_checkins (plan_id, user_id, week, rating, decision)
  values (p_plan_id, v_plan.user_id, (v_due ->> 'week')::integer, p_rating, p_decision);

  if p_decision = 'switch' then
    v_new_id := public.coaching_start(v_plan.user_id, v_plan.compatibility_result_id, p_new_focus, p_today);
    return jsonb_build_object('plan', public.coaching_plan_state(v_new_id, p_today));
  end if;
  if p_decision = 'stop' then
    update public.coaching_plans set status = 'stopped', ended_at = now() where id = p_plan_id;
    return jsonb_build_object('plan', null);
  end if;
  return jsonb_build_object('plan', public.coaching_plan_state(p_plan_id, p_today));
end;
$$;

-- "Stop plan" (works without a subscription too).
create or replace function public.stop_coaching_plan(p_plan_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.coaching_plans;
begin
  v_plan := public.coaching_own_active_plan(p_plan_id);
  update public.coaching_plans set status = 'stopped', ended_at = now() where id = v_plan.id;
end;
$$;

-- Home: today's card for every active plan (subscribers; hidden matches left out).
create or replace function public.get_coaching_today(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_plans jsonb;
begin
  if v_uid is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not public.has_coaching_subscription(v_uid) then
    return jsonb_build_object('is_subscribed', false, 'plans', '[]'::jsonb);
  end if;
  perform public.coaching_require_today(p_today);

  select coalesce(jsonb_agg(state order by created_at), '[]'::jsonb) into v_plans
  from (
    select p.created_at, public.coaching_plan_state(p.id, p_today) as state
    from public.coaching_plans p
    where p.user_id = v_uid
      and p.status = 'active'
      and not exists (
        select 1 from public.hidden_matches h
        where h.user_id = v_uid and h.compatibility_result_id = p.compatibility_result_id
      )
  ) plans
  where state is not null;

  return jsonb_build_object('is_subscribed', true, 'plans', v_plans);
end;
$$;

-------------------------------------------------------------------------------
-- 6. Privileges
-------------------------------------------------------------------------------

revoke execute on function public.coaching_suggest_focuses(jsonb, jsonb, jsonb, text) from public, anon, authenticated;
revoke execute on function public.coaching_action_position(integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.coaching_streak_from(integer[], integer) from public, anon, authenticated;
revoke execute on function public.coaching_checkin_week(integer, integer[]) from public, anon, authenticated;
revoke execute on function public.coaching_text(text) from public, anon, authenticated;
revoke execute on function public.coaching_fill(text, text, text) from public, anon, authenticated;
revoke execute on function public.coaching_require_today(date) from public, anon, authenticated;
revoke execute on function public.coaching_plan_state(bigint, date) from public, anon, authenticated;
revoke execute on function public.coaching_own_active_plan(bigint) from public, anon, authenticated;
revoke execute on function public.coaching_start(uuid, bigint, text, date) from public, anon, authenticated;

revoke execute on function public.get_coaching_overview(bigint, date) from public, anon;
revoke execute on function public.start_coaching_plan(bigint, text, date) from public, anon;
revoke execute on function public.log_coaching_action(bigint, date, text) from public, anon;
revoke execute on function public.submit_coaching_checkin(bigint, date, integer, text, text) from public, anon;
revoke execute on function public.stop_coaching_plan(bigint) from public, anon;
revoke execute on function public.get_coaching_today(date) from public, anon;
grant execute on function public.get_coaching_overview(bigint, date) to authenticated;
grant execute on function public.start_coaching_plan(bigint, text, date) to authenticated;
grant execute on function public.log_coaching_action(bigint, date, text) to authenticated;
grant execute on function public.submit_coaching_checkin(bigint, date, integer, text, text) to authenticated;
grant execute on function public.stop_coaching_plan(bigint) to authenticated;
grant execute on function public.get_coaching_today(date) to authenticated;

-------------------------------------------------------------------------------
-- 7. Check
-------------------------------------------------------------------------------

do $$
declare
  v_table text;
  v_function text;
begin
  -- Content: no client access at all.
  foreach v_table in array array['public.coaching_focuses', 'public.coaching_actions', 'public.coaching_texts'] loop
    if has_table_privilege('authenticated', v_table, 'SELECT') or has_table_privilege('anon', v_table, 'SELECT') then
      raise exception 'coaching: clients must not read %', v_table;
    end if;
  end loop;

  -- User data: RLS on, select only, nothing for anon.
  foreach v_table in array array['public.coaching_plans', 'public.coaching_action_log', 'public.coaching_checkins'] loop
    if not (select relrowsecurity from pg_class where oid = v_table::regclass) then
      raise exception 'coaching: RLS is off on %', v_table;
    end if;
    if has_table_privilege('authenticated', v_table, 'INSERT')
      or has_table_privilege('authenticated', v_table, 'UPDATE')
      or has_table_privilege('authenticated', v_table, 'DELETE') then
      raise exception 'coaching: clients must not write %', v_table;
    end if;
    if has_table_privilege('anon', v_table, 'SELECT') then
      raise exception 'coaching: anon must not read %', v_table;
    end if;
  end loop;

  -- Internal functions: no client execute.
  foreach v_function in array array[
    'public.coaching_suggest_focuses(jsonb, jsonb, jsonb, text)',
    'public.coaching_action_position(integer, integer, integer)',
    'public.coaching_streak_from(integer[], integer)',
    'public.coaching_checkin_week(integer, integer[])',
    'public.coaching_text(text)',
    'public.coaching_fill(text, text, text)',
    'public.coaching_require_today(date)',
    'public.coaching_plan_state(bigint, date)',
    'public.coaching_own_active_plan(bigint)',
    'public.coaching_start(uuid, bigint, text, date)'
  ] loop
    if has_function_privilege('authenticated', v_function, 'EXECUTE')
      or has_function_privilege('anon', v_function, 'EXECUTE') then
      raise exception 'coaching: clients must not execute %', v_function;
    end if;
  end loop;

  -- RPCs: signed-in users only.
  foreach v_function in array array[
    'public.get_coaching_overview(bigint, date)',
    'public.start_coaching_plan(bigint, text, date)',
    'public.log_coaching_action(bigint, date, text)',
    'public.submit_coaching_checkin(bigint, date, integer, text, text)',
    'public.stop_coaching_plan(bigint)',
    'public.get_coaching_today(date)'
  ] loop
    if has_function_privilege('anon', v_function, 'EXECUTE') then
      raise exception 'coaching: anon must not execute %', v_function;
    end if;
    if not has_function_privilege('authenticated', v_function, 'EXECUTE') then
      raise exception 'coaching: authenticated cannot execute %', v_function;
    end if;
  end loop;

  -- Every coaching function pins search_path.
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.proname like 'coaching\_%' or p.proname in (
        'get_coaching_overview', 'start_coaching_plan', 'log_coaching_action',
        'submit_coaching_checkin', 'stop_coaching_plan', 'get_coaching_today'))
      and not coalesce(p.proconfig @> array['search_path=public'], false)
  ) then
    raise exception 'coaching: a function is missing search_path = public';
  end if;
end;
$$;

commit;
