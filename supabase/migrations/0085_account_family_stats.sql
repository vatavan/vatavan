-- 0085 · vatavan.com account page (10 Dec 2026): the counts an admin sees about their own family websites on
-- vatavan.com, for the addresses the Edge Function has already matched to their sign-up. Server key only, counts
-- and dates only: never a name, an email or anything anyone wrote.
create or replace function public.account_family_stats(p_slugs text[])
returns table(slug text, plan text, quota_gb integer, domain text, people integer, living integer, people_7d integer,
              members integer, joined integer, joined_7d integer, active_30d integer, invites_open integer,
              photos integer, photo_bytes bigint, notes integer, events_ahead integer, last_seen timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.plan, f.photo_quota_gb, f.domain,
    (select count(*) from persons p where p.family_id = f.id)::int,
    (select count(*) from persons p where p.family_id = f.id and p.is_living)::int,
    (select count(*) from persons p where p.family_id = f.id and p.created_at > now() - interval '7 days')::int,
    (select count(*) from members m where m.family_id = f.id and m.status = 'active')::int,
    (select count(*) from members m where m.family_id = f.id and m.status = 'active' and m.first_signin_at is not null)::int,
    (select count(*) from members m where m.family_id = f.id and m.first_signin_at > now() - interval '7 days')::int,
    (select count(*) from members m join auth.users u on u.id = m.user_id
      where m.family_id = f.id and m.status = 'active' and u.last_sign_in_at > now() - interval '30 days')::int,
    (select count(*) from invitations i where i.family_id = f.id and i.accepted_at is null)::int,
    (select count(*) from photos x where x.family_id = f.id)::int,
    coalesce((select sum(x.bytes) from photo_files x where x.family_id = f.id), 0)::bigint,
    (select count(*) from threads t where t.family_id = f.id)::int,
    (select count(*) from events e where e.family_id = f.id and e.cancelled_at is null and e.starts_at > now())::int,
    (select max(u.last_sign_in_at) from members m join auth.users u on u.id = m.user_id where m.family_id = f.id)
  from families f
  where f.slug = any(p_slugs)
$$;
revoke all on function public.account_family_stats(text[]) from public, anon, authenticated;
grant execute on function public.account_family_stats(text[]) to service_role;
