-- 0066 · Vatavan's admin page (vatavan.com #admin) sees each family's size and photo space as counts only: no names,
-- no emails, nothing from inside a family. Server key only. Cross-family by design (listed in tests/shared/two_family.sql).
create or replace function public.admin_family_counts()
returns table (slug text, people int, living int, joined int, photo_bytes bigint, quota_gb int, plan text, last_seen timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug,
    (select count(*) from persons p where p.family_id = f.id)::int,
    (select count(*) from persons p where p.family_id = f.id and p.is_living)::int,
    (select count(*) from members m where m.family_id = f.id and m.status = 'active')::int,
    coalesce((select sum(x.bytes) from photo_files x where x.family_id = f.id), 0)::bigint,
    f.photo_quota_gb, f.plan,
    (select max(u.last_sign_in_at) from members m join auth.users u on u.id = m.user_id where m.family_id = f.id)
  from families f
$$;
revoke all on function public.admin_family_counts() from public, anon, authenticated;
grant execute on function public.admin_family_counts() to service_role;

-- a family's traditions, chosen by Vatavan on #admin when the sign-up didn't say (family members change it on their site)
create or replace function public.family_set_tradition(p_slug text, p_community text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_community !~ '^[a-z_]{2,30}$' then raise exception 'not a tradition'; end if;
  update family_info i set community = p_community from families f where i.family_id = f.id and f.slug = p_slug;
  return found;
end $$;
revoke all on function public.family_set_tradition(text, text) from public, anon, authenticated;
grant execute on function public.family_set_tradition(text, text) to service_role;
