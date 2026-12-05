-- Guest quiz (take the quiz before signing in): what the anon role may read.
--
-- Signed out, the app only needs the quiz itself:
--   quiz_v2_questions, quiz_v2_options   the questions and answers
--   animal_trait_profiles                to score the answers (lib/quizV2Scoring.ts)
--   animal_auras                         the aura's name, to pick the teaser silhouette image
-- The guest's answers and result stay on the device (lib/guestQuiz.ts) until sign-in,
-- then go through the normal signed-in path. So anon gets SELECT on those 4 tables and
-- nothing else in public: no user data, no writes. The v1 quiz tables stay closed.
--
-- Functions: the client RPCs were already revoked from public / anon
-- (20261121090000_security_hardening.sql and later), nothing to change.
--
-- Ends with a check that fails (and rolls everything back) if anon can still reach any
-- other table, or can do anything but read the 4 quiz tables.
--
-- Run in the Supabase SQL editor.

begin;

-------------------------------------------------------------------------------
-- 1. anon: nothing in public by default
-------------------------------------------------------------------------------

-- Supabase grants anon everything on public tables and relies on RLS alone. Take that away,
-- so a table without RLS (or with a loose policy) can't leak to signed-out clients.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Same for tables / sequences created later by this role (the SQL editor's).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-------------------------------------------------------------------------------
-- 2. Quiz v2 tables: read-only for anon (authenticated keeps its existing policies)
-------------------------------------------------------------------------------

grant select on public.quiz_v2_questions to anon;
drop policy if exists "Guests can read quiz v2 questions" on public.quiz_v2_questions;
create policy "Guests can read quiz v2 questions"
  on public.quiz_v2_questions for select
  to anon
  using (true);

grant select on public.quiz_v2_options to anon;
drop policy if exists "Guests can read quiz v2 options" on public.quiz_v2_options;
create policy "Guests can read quiz v2 options"
  on public.quiz_v2_options for select
  to anon
  using (true);

grant select on public.animal_trait_profiles to anon;
drop policy if exists "Guests can read animal trait profiles" on public.animal_trait_profiles;
create policy "Guests can read animal trait profiles"
  on public.animal_trait_profiles for select
  to anon
  using (true);

-------------------------------------------------------------------------------
-- 3. animal_auras: read-only for everyone
-------------------------------------------------------------------------------

-- Created outside the migrations, so make its RLS explicit: anyone can read the 15 auras,
-- no client can write them (the app never does; definer functions run as the owner).
alter table public.animal_auras enable row level security;

drop policy if exists "Anyone can read animal auras" on public.animal_auras;
create policy "Anyone can read animal auras"
  on public.animal_auras for select
  to anon, authenticated
  using (true);

revoke insert, update, delete, truncate, references, trigger on public.animal_auras from anon, authenticated;
grant select on public.animal_auras to anon, authenticated;

-------------------------------------------------------------------------------
-- 4. Check
-------------------------------------------------------------------------------

do $$
declare
  v_allowed text[] := array['quiz_v2_questions', 'quiz_v2_options', 'animal_trait_profiles', 'animal_auras'];
  v_list text;
begin
  -- Any privilege on any other table, view or sequence (includes grants to PUBLIC).
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    and not (c.relname = any (v_allowed))
    and (
      (c.relkind = 'S' and (has_sequence_privilege('anon', c.oid, 'USAGE')
                            or has_sequence_privilege('anon', c.oid, 'SELECT')
                            or has_sequence_privilege('anon', c.oid, 'UPDATE')))
      or (c.relkind <> 'S' and (has_any_column_privilege('anon', c.oid, 'SELECT')
                                or has_any_column_privilege('anon', c.oid, 'INSERT')
                                or has_any_column_privilege('anon', c.oid, 'UPDATE')
                                or has_table_privilege('anon', c.oid, 'DELETE')
                                or has_table_privilege('anon', c.oid, 'TRUNCATE')))
    );
  if v_list is not null then
    raise exception 'guest quiz: anon still has access to: %', v_list;
  end if;

  -- The 4 quiz tables: select only, with RLS on.
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = any (v_allowed)
    and (
      not c.relrowsecurity
      or not has_table_privilege('anon', c.oid, 'SELECT')
      or has_any_column_privilege('anon', c.oid, 'INSERT')
      or has_any_column_privilege('anon', c.oid, 'UPDATE')
      or has_table_privilege('anon', c.oid, 'DELETE')
      or has_table_privilege('anon', c.oid, 'TRUNCATE')
    );
  if v_list is not null then
    raise exception 'guest quiz: expected anon select-only with RLS on: %', v_list;
  end if;
end;
$$;

commit;
