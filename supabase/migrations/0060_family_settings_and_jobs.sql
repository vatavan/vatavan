-- 0060 · Shared database, part two: each family's plan and status, the look a signed-out visitor may see, and
-- nightly jobs that run once per family.

-- 1 · plan and status per family (Vatavan's backend keeps billing; this is what the site needs to know)
alter table public.families
  add column if not exists plan text not null default 'free' check (plan in ('free', 'family', 'lifetime')),
  add column if not exists status text not null default 'active' check (status in ('active', 'paused', 'closing')),
  add column if not exists photo_quota_gb int not null default 2 check (photo_quota_gb between 0 and 10000),
  add column if not exists old_slugs text[] not null default '{}';
update public.families set plan = 'family', photo_quota_gb = 10 where plan = 'free' and slug = 'family';   -- an existing site keeps every feature

-- definer code (behind the wall) may read its own family's row, and only that one
create policy families_own on public.families for select to family_owner using (id = (select public.current_family()));

-- what this family's plan allows (members only; used by the site to show or hide paid features)
create or replace function public.family_plan() returns table (plan text, status text, photo_quota_gb int)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.plan, f.status, f.photo_quota_gb from families f where f.id = current_family() and is_member()
$$;
revoke all on function public.family_plan() from public, anon;
grant execute on function public.family_plan() to authenticated;

-- the look of this family's sign-in page: its name, traditions, theme and menu language. Nothing about anyone in it.
create or replace function public.family_public() returns table (slug text, name text, community text, theme text, menu_lang text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.name, i.community, i.theme, i.menu_lang
    from families f left join family_info i on i.family_id = f.id
   where f.id = current_family() and f.status <> 'closing'
$$;
revoke all on function public.family_public() from public;
grant execute on function public.family_public() to anon, authenticated;

-- 2 · nightly jobs, once per family: the old function becomes the per-family step (behind the wall), and the
-- server's single call loops over the families, naming each in turn
alter function public.retention_run() rename to retention_run_one;
alter function public.retention_run_one() owner to family_owner;
revoke all on function public.retention_run_one() from public, anon, authenticated, service_role;
create or replace function public.retention_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; out jsonb := '{}';
begin
  for f in select id, slug from families loop
    perform set_config('fam.family', f.id::text, true);
    out := out || jsonb_build_object(coalesce(f.slug, f.id::text), retention_run_one());
  end loop;
  perform set_config('fam.family', '', true);
  return out;
end $$;
revoke all on function public.retention_run() from public, anon, authenticated;
grant execute on function public.retention_run() to service_role;

alter function public.admin_mfa_run() rename to admin_mfa_run_one;
revoke all on function public.admin_mfa_run_one() from public, anon, authenticated, service_role;
create or replace function public.admin_mfa_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; out jsonb := '{}';
begin
  for f in select id, slug from families where status = 'active' loop
    perform set_config('fam.family', f.id::text, true);
    out := out || jsonb_build_object(coalesce(f.slug, f.id::text), admin_mfa_run_one());
  end loop;
  perform set_config('fam.family', '', true);
  return out;
end $$;
revoke all on function public.admin_mfa_run() from public, anon, authenticated;
grant execute on function public.admin_mfa_run() to service_role;

-- every new security-definer function runs behind the family wall (the guard test checks)
alter function public.family_plan() owner to family_owner;
alter function public.family_public() owner to family_owner;
