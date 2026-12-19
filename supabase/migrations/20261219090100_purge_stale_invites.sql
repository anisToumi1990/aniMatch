-- Invites to people without an account: delete them after 30 days if not accepted.
--
-- An email invite stores the address the inviter typed (invites.recipient_email, plus the
-- queued email in email_queue). The privacy policy promises to keep it only to deliver and
-- track the invite, and to delete it if the invite isn't accepted within 30 days. Nothing did
-- that before, so:
--
--   purge_stale_invites(days)   deletes email invites that are still pending, have no
--                               recipient account and no match, and are older than `days`
--                               (default 30), together with their notifications and the
--                               queued email. Link invites hold no email and expire by
--                               themselves (14 days), so they are left alone. Returns how
--                               many invites were deleted. No client access.
--   pg_cron job                 runs it daily at 03:15 UTC, if the pg_cron extension is
--                               available (Supabase dashboard → Database → Extensions → pg_cron).
--                               If it isn't, the migration only prints a notice: enable it
--                               and run the `cron.schedule` line by hand, or run
--                               `select public.purge_stale_invites();` regularly.
--
-- Run in the Supabase SQL editor. Not retroactive-safe by accident: the first run deletes
-- every pending email invite already older than 30 days.

begin;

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

  select coalesce(array_agg(i.id), '{}') into v_ids
    from public.invites i
   where i.status::text = 'pending'
     and i.recipient_user_id is null
     and i.recipient_email is not null
     and i.token_hash is null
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

-- Daily schedule, when pg_cron can be used.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'purge-stale-invites';
    perform cron.schedule('purge-stale-invites', '15 3 * * *', 'select public.purge_stale_invites(30)');
  else
    raise notice 'pg_cron is not available: schedule public.purge_stale_invites() by hand (see the header of this migration)';
  end if;
exception when others then
  raise notice 'Could not schedule purge-stale-invites (%): enable pg_cron and run cron.schedule by hand', sqlerrm;
end;
$$;

-- Self-check (raises, and so rolls back, if something is off)
do $$
declare
  v_config text[];
begin
  select p.proconfig into v_config from pg_proc p where p.oid = 'public.purge_stale_invites(integer)'::regprocedure;
  if v_config is null or not ('search_path=public' = any (v_config)) then
    raise exception 'self-check: purge_stale_invites has no search_path = public';
  end if;
  if has_function_privilege('anon', 'public.purge_stale_invites(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.purge_stale_invites(integer)', 'execute') then
    raise exception 'self-check: clients must not execute purge_stale_invites';
  end if;
end;
$$;

commit;
