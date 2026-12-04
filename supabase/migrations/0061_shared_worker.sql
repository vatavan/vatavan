-- 0061 · What the shared Worker (one for every family) needs from the database. All server-key only.

-- every family the Worker serves: address, name, state and traditions (no people, no emails)
create or replace function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[])
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;

-- which families have something waiting, so the Worker only visits those (counts only)
create or replace function public.families_with_work()
returns table (family_id uuid, push int, emails int)
language sql stable security definer set search_path = public, pg_temp as $$
  with w as (
    select family_id, 1 as push, 0 as emails from push_queue where sent_at is null
    union all select family_id, 0, 1 from welcome_emails where sent_at is null
    union all select family_id, 0, 1 from mention_emails where sent_at is null and queued_at > now() - interval '3 days'
    union all select family_id, 0, 1 from news_emails where queued_at > now() - interval '3 days'
    union all select family_id, 0, 1 from join_requests where status = 'pending' and notified_at is null and created_at > now() - interval '30 days'
    union all select family_id, 0, 1 from invitations where approved_at is null and accepted_at is null and notified_at is null and created_at > now() - interval '30 days'
  )
  select w.family_id, sum(w.push)::int, sum(w.emails)::int from w join families f on f.id = w.family_id and f.status = 'active'
   group by w.family_id
$$;
revoke all on function public.families_with_work() from public, anon, authenticated;
grant execute on function public.families_with_work() to service_role;

-- the family's admins, for its daily reminder email (one family at a time, behind the wall)
create or replace function public.family_admin_emails() returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct lower(u.email::text) from members m join auth.users u on u.id = m.user_id
   where m.role = 'admin' and m.status = 'active' and u.email is not null
$$;
alter function public.family_admin_emails() owner to family_owner;
revoke all on function public.family_admin_emails() from public, anon, authenticated;
grant execute on function public.family_admin_emails() to service_role;
