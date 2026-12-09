-- Family health (Dec 2026): how many relatives have joined, signed in, visited this week and month, and are stuck
-- (never signed in, invitations unopened, requests waiting). Counts only, for admins only: no names, emails or dates
-- of any one person, so members who hide their online status aren't exposed. Visits come from member_presence
-- (heartbeat), which is never recorded for under-18s.
create or replace function public.family_health() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when not is_admin() then null else jsonb_build_object(
    'members', (select count(*) from members m where m.status = 'active' and m.person_id is not null),
    'signed_in', (select count(*) from members m where m.status = 'active' and m.person_id is not null and m.first_signin_at is not null),
    'never_signed_in', (select count(*) from members m where m.status = 'active' and m.person_id is not null and m.first_signin_at is null),
    'active_7d', (select count(*) from member_presence pr join members m on m.family_id = pr.family_id and m.user_id = pr.user_id
                   where m.status = 'active' and pr.last_seen_at > now() - interval '7 days'),
    'active_30d', (select count(*) from member_presence pr join members m on m.family_id = pr.family_id and m.user_id = pr.user_id
                   where m.status = 'active' and pr.last_seen_at > now() - interval '30 days'),
    'invites_waiting', (select count(*) from invitations i where i.accepted_at is null and i.approved_at is not null),
    'invites_to_approve', (select count(*) from invitations i where i.accepted_at is null and i.approved_at is null),
    'requests_waiting', (select count(*) from join_requests j where j.status = 'pending'),
    'living_adults', (select count(*) from persons p where p.is_living and (p.birth_year is null or p.birth_year <= extract(year from now())::int - 18)),
    'not_invited', (select count(*) from persons p
                     where p.is_living and (p.birth_year is null or p.birth_year <= extract(year from now())::int - 18)
                       and not exists (select 1 from members m where m.person_id = p.id)
                       and not exists (select 1 from invitations i where i.person_id = p.id and i.accepted_at is null))
  ) end
$$;
alter function public.family_health() owner to family_owner;
revoke all on function public.family_health() from public, anon;
grant execute on function public.family_health() to authenticated;
