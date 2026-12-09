-- 0080 · Switch family goes to each family's real address (Dec 2026). A family on its own domain (0073) is signed in
-- there, not at <slug>.vatavan.com, so the switcher sent people to an address where they had no session. my_families()
-- now also returns the family's own domain (null when it has none). Still cross-family by design (owned by postgres,
-- listed in tests/shared/two_family.sql): only families where the caller is an active member, and only their address,
-- name and plan.
drop function if exists public.my_families();
create function public.my_families() returns table (slug text, name text, current boolean, plan text, domain text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.name, f.id = current_family(), f.plan, f.domain from families f
   where f.status <> 'closing'
     and exists (select 1 from members m where m.family_id = f.id and m.user_id = auth.uid() and m.status = 'active')
   order by f.name nulls last, f.slug
$$;
revoke all on function public.my_families() from public, anon;
grant execute on function public.my_families() to authenticated;
