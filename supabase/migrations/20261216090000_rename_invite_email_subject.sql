-- Rename: the app is now called "AniMatch Aura" (display name only; ids, scheme and table
-- names are unchanged). The only trigger text that names the app is the email_queue subject
-- in send_invite_notification(), so this recreates it from 20261207090000_invite_links.sql
-- with only that subject changed. Notification titles / bodies don't mention the app name.
-- Run by hand in the Supabase SQL editor.

begin;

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
      'You have been invited to take the AniMatch Aura quiz',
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

-- Self-check (raises, and so rolls back, if something is off)
do $$
declare
  v_config text[];
  v_src text;
begin
  select p.proconfig, p.prosrc into v_config, v_src
    from pg_proc p where p.oid = 'public.send_invite_notification()'::regprocedure;
  if v_config is null or not ('search_path=public' = any (v_config)) then
    raise exception 'self-check: send_invite_notification() has no search_path = public';
  end if;
  if position('AniMatch Aura quiz' in v_src) = 0 or position('AniMatch Quiz' in v_src) > 0 then
    raise exception 'self-check: send_invite_notification() still has the old email subject';
  end if;
  if has_function_privilege('authenticated', 'public.send_invite_notification()', 'execute')
     or has_function_privilege('anon', 'public.send_invite_notification()', 'execute') then
    raise exception 'self-check: send_invite_notification() must not be executable by clients';
  end if;
end;
$$;

commit;
