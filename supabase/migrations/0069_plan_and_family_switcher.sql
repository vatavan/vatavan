-- 0069 · Admin → Plan and the profile menu's family switcher (Dec 2026).
-- family_storage(): this family's plan, photo allowance and the space used so far, for its admins only (counts, no names).
-- my_families() now also says each family's plan, so the profile menu can show it beside every family this login
-- belongs to. Still cross-family by design (owned by postgres, listed in tests/shared/two_family.sql): it only ever
-- returns families where the caller is an active member, and only their address, name and plan.

create or replace function public.family_storage() returns table (plan text, status text, quota_gb int, used_bytes bigint, photos int)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.plan, f.status, f.photo_quota_gb,
         coalesce((select sum(x.bytes) from photo_files x), 0)::bigint,
         (select count(*) from photo_files x)::int
    from families f where f.id = current_family() and is_admin()
$$;
alter function public.family_storage() owner to family_owner;
revoke all on function public.family_storage() from public, anon;
grant execute on function public.family_storage() to authenticated;

drop function if exists public.my_families();
create function public.my_families() returns table (slug text, name text, current boolean, plan text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.name, f.id = current_family(), f.plan from families f
   where f.status <> 'closing'
     and exists (select 1 from members m where m.family_id = f.id and m.user_id = auth.uid() and m.status = 'active')
   order by f.name nulls last, f.slug
$$;
revoke all on function public.my_families() from public, anon;
grant execute on function public.my_families() to authenticated;
