-- When a family's admins change its name on their site (shared 0089 set_family_name), Vatavan's own record follows,
-- so vatavan.com's account page, emails and the admin dashboard use the same name.
create or replace function vatavan.sync_family_name() returns trigger
language plpgsql security definer set search_path = vatavan, pg_temp as $$
begin
  update vatavan.families set family_name = new.name, updated_at = now()
   where slug = new.slug and shared and family_name is distinct from new.name;
  return null;
end $$;
revoke all on function vatavan.sync_family_name() from public, anon, authenticated;
drop trigger if exists families_name_to_vatavan on public.families;
create trigger families_name_to_vatavan after update of name on public.families
  for each row when (new.name is distinct from old.name and new.name is not null) execute function vatavan.sync_family_name();
