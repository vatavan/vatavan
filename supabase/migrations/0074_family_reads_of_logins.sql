-- 0074: family code can read its own family's logins again; welcome emails wait for the first sign-in.
--
-- Supabase keeps row-level security on for auth.users and auth.mfa_factors (no policies). Since 0059, family
-- functions are owned by family_owner, which does not bypass row-level security, so every one that read those
-- tables saw nothing: no welcome, mention, notice, weekly, support or admin emails were found to send, Admin →
-- Members showed "Never" for last sign-in, inviting someone who already had a login didn't link them, and
-- has_mfa() was always false (an admin who turned on 2-step would still have lost admin after 7 days).
-- (Tests didn't notice: the stand-in auth tables had row-level security off. They have it on now.)
--
-- Fix: two views owned by postgres (which may read auth) that show family code only the logins of the current
-- family: its members, its join requests and its invitations (plus the caller's own login), and only the columns
-- family code uses. Every family_owner function that named auth.users / auth.mfa_factors is rewritten to read
-- these instead. Writes to auth.users (removing a login) stay with the postgres-owned helpers.

create or replace view private.family_logins with (security_barrier = true) as
  select u.id, u.email, u.last_sign_in_at
    from auth.users u
   where public.current_family() is not null
     and (u.id = auth.uid()
          or exists (select 1 from public.members m where m.user_id = u.id and m.family_id = public.current_family())
          or exists (select 1 from public.join_requests r where r.user_id = u.id and r.family_id = public.current_family())
          or exists (select 1 from public.invitations i where lower(i.email) = lower(u.email) and i.family_id = public.current_family()));

create or replace view private.family_mfa_factors with (security_barrier = true) as
  select f.id, f.user_id, f.factor_type, f.status
    from auth.mfa_factors f
   where public.current_family() is not null
     and (f.user_id = auth.uid()
          or exists (select 1 from public.members m where m.user_id = f.user_id and m.family_id = public.current_family()));

revoke all on private.family_logins, private.family_mfa_factors from public, anon, authenticated;
grant select on private.family_logins, private.family_mfa_factors to family_owner;

-- Point every family function at the views. Safe to run twice (nothing left to replace the second time).
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proowner = 'family_owner'::regrole
              and p.prosrc ~* 'auth\.(users|mfa_factors)'
  loop
    d := pg_get_functiondef(r.oid);
    d := regexp_replace(d, 'auth\.users\M', 'private.family_logins', 'gi');
    d := regexp_replace(d, 'auth\.mfa_factors\M', 'private.family_mfa_factors', 'gi');
    execute d;   -- create or replace keeps the owner (family_owner) and the grants
  end loop;
end $$;

-- Welcome emails go out once the person has actually signed in. A welcome is queued when an account is linked to
-- a person, which happens as soon as a sign-in link is sent (that creates the login), so it now waits for
-- members.first_signin_at (set by note_first_signin when they first sign in) and stays due for 14 days from then.
create or replace function public.welcome_due()
returns table (user_id uuid, email text, given_name text, invited_by_name text, admins text, people int)
language sql stable security definer set search_path = public as $$
  select w.user_id, u.email::text, p.given_name,
         (select trim(ip.given_name || ' ' || ip.surname) from members im join persons ip on ip.id = im.person_id
           where im.user_id = m.invited_by),
         (select string_agg(trim(ap.given_name || ' ' || ap.surname), ', ' order by ap.given_name)
            from members am join persons ap on ap.id = am.person_id
           where am.role = 'admin' and am.status = 'active'),
         (select count(*)::int from persons)
    from welcome_emails w
    join private.family_logins u on u.id = w.user_id
    join members m on m.user_id = w.user_id and m.status = 'active'
    join persons p on p.id = m.person_id
   where w.sent_at is null and m.first_signin_at is not null
     and m.first_signin_at > now() - interval '14 days' and u.email is not null
   order by m.first_signin_at
   limit 20
$$;
alter function public.welcome_due() owner to family_owner;
revoke all on function public.welcome_due() from public, anon, authenticated;
grant execute on function public.welcome_due() to service_role;

-- The health check counts a welcome as stuck only once it is due (signed in more than 30 minutes ago).
create or replace function public.ops_queues()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'welcome_stuck', (select count(*) from welcome_emails w join auth.users u on u.id = w.user_id
                        join members m on m.user_id = w.user_id and m.status = 'active'
                       where w.sent_at is null and u.email is not null and m.first_signin_at is not null
                         and m.first_signin_at < now() - interval '30 minutes' and m.first_signin_at > now() - interval '14 days'),
    'mentions_stuck', (select count(*) from mention_emails q join auth.users u on u.id = q.user_id
                         join members m on m.user_id = q.user_id and m.status = 'active'
                         left join member_prefs mp on mp.user_id = q.user_id
                         left join thread_posts tp on tp.id = q.post_id
                        where q.sent_at is null and u.email is not null and coalesce(mp.email_mentions, true)
                          and (q.post_id is null or tp.id is not null)
                          and q.queued_at < now() - interval '30 minutes' and q.queued_at > now() - interval '3 days'),
    'joins_stuck', (select count(*) from join_requests r
                     where r.status = 'pending' and r.notified_at is null
                       and r.created_at < now() - interval '30 minutes' and r.created_at > now() - interval '30 days'),
    'members', (select count(*) from members where status = 'active'),
    'runs', coalesce((select jsonb_object_agg(job, jsonb_build_object('last_run_at', last_run_at, 'last_ok_at', last_ok_at, 'ok', ok, 'detail', detail)) from ops_runs), '{}'::jsonb)
  )
$$;

-- A member row is checked for an earlier sign-in before it exists (so before the family view can see the login):
-- a yes/no helper owned by postgres answers that one question, for family code only.
create or replace function private.login_signed_in(uid uuid) returns boolean
language sql stable security definer set search_path = pg_temp as $$
  select exists (select 1 from auth.users u where u.id = uid and u.last_sign_in_at is not null)
$$;
revoke all on function private.login_signed_in(uuid) from public, anon, authenticated;
grant execute on function private.login_signed_in(uuid) to family_owner;

create or replace function public.member_first_signin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.first_signin_at is null and private.login_signed_in(new.user_id) then
    new.first_signin_at := now();
  end if;
  return new;
end $$;
