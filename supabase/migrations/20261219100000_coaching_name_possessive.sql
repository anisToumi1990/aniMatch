-- Coaching texts: {name_possessive} ("Bibo's", "James'").
--
--   coaching_possessive(name)   "Bibo" -> "Bibo's", "James" -> "James'" (a name ending in s or S
--                               takes only the apostrophe), '' for an empty name.
--   coaching_fill(text, name, focus)  now also fills {name_possessive}. Same signature and
--                               privileges as before, so every caller keeps working. The name
--                               still goes in last (through two control characters), so a name
--                               like "{focus}" or "{name}" can't inject a placeholder.
--
-- Same rule as possessiveName() / fillCoachingText() in lib/coaching.ts and fillText() in
-- scripts/coaching-build.js (change all together).
--
-- Run in the Supabase SQL editor after 20261206100100_coaching.sql, then the regenerated
-- 20261206100200_coaching_seed.sql (the new action texts) and 20261206100300_coaching_check.sql.

begin;

create or replace function public.coaching_possessive(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(p_name, '') = '' then ''
    when right(p_name, 1) in ('s', 'S') then p_name || ''''
    else p_name || '''s'
  end;
$$;

-- Fills {focus}, {name_possessive} and {name} (the name last) and capitalizes the start.
create or replace function public.coaching_fill(p_text text, p_name text, p_focus text)
returns text
language sql
immutable
set search_path = public
as $$
  select upper(left(x, 1)) || substr(x, 2)
  from (
    select replace(
             replace(
               replace(
                 replace(
                   replace(coalesce(p_text, ''), '{focus}', coalesce(p_focus, '')),
                   '{name_possessive}', chr(1)),
                 '{name}', chr(2)),
               chr(1), public.coaching_possessive(n.person)),
             chr(2), n.person) as x
    from (select translate(coalesce(p_name, ''), chr(1) || chr(2), '') as person) n
  ) filled;
$$;

revoke execute on function public.coaching_possessive(text) from public, anon, authenticated;
revoke execute on function public.coaching_fill(text, text, text) from public, anon, authenticated;

-- Self-check (raises, and so rolls back, if something is off)
do $$
declare
  v_fn text;
  v_config text[];
begin
  foreach v_fn in array array['public.coaching_possessive(text)', 'public.coaching_fill(text, text, text)'] loop
    select p.proconfig into v_config from pg_proc p where p.oid = v_fn::regprocedure;
    if v_config is null or not ('search_path=public' = any (v_config)) then
      raise exception 'self-check: % has no search_path = public', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'self-check: clients must not execute %', v_fn;
    end if;
  end loop;

  if public.coaching_fill('Take a task off {name_possessive} plate.', 'Bibo', 'x') <> 'Take a task off Bibo''s plate.' then
    raise exception 'self-check: possessive of a plain name';
  end if;
  if public.coaching_fill('Respect {name_possessive} privacy.', 'James', 'x') <> 'Respect James'' privacy.' then
    raise exception 'self-check: possessive of a name ending in s';
  end if;
  if public.coaching_fill('Hi {name_possessive} friend.', '{name}', 'x') <> 'Hi {name}''s friend.' then
    raise exception 'self-check: a name must not inject a placeholder';
  end if;
  if public.coaching_fill('ask {name} about {focus}.', 'Ana', 'handling conflict') <> 'Ask Ana about handling conflict.' then
    raise exception 'self-check: name and focus';
  end if;
end;
$$;

commit;
