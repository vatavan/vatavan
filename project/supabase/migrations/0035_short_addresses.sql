-- Two-letter addresses, given only by Vatavan (12 Dec 2026, first: kg). New sign-ups still need 3 letters
-- (the Edge Function's newSlugProblem()). A family on the shared platform is renamed in place: its website
-- answers at the new address at once (the shared Worker reads public.families), and the old address sends
-- visitors on with the path kept (old_slugs), so sign-in links and bookmarks still work. Nothing is rebuilt.
alter table families drop constraint if exists families_slug_check;
alter table families add constraint families_slug_check
  check (slug ~ '^[a-z](?:[a-z0-9]|-(?!-)){0,28}[a-z0-9]$' and slug !~ '-api$');

create or replace function rename_family(p_old text, p_new text)
returns boolean language plpgsql security definer set search_path = vatavan, public as $$
declare f vatavan.families;
begin
  if p_new !~ '^[a-z](?:[a-z0-9]|-(?!-)){0,28}[a-z0-9]$' or p_new ~ '-api$' then raise exception 'not a valid address: %', p_new; end if;
  select * into f from vatavan.families where slug = p_old and status not in ('cancelled', 'deleted') for update;
  if not found then return false; end if;
  if exists (select 1 from vatavan.families where slug = p_new or (p_new = any(old_slugs) and id <> f.id)) then
    raise exception 'address % is taken', p_new using errcode = '23505';
  end if;
  update vatavan.families set slug = p_new,
    old_slugs = (select coalesce(array_agg(distinct s), '{}') from unnest(array_append(old_slugs, p_old)) s where s <> p_new),
    site_url = case when site_url is null then null else replace(site_url, '://' || p_old || '.', '://' || p_new || '.') end,
    -- a family of its own (one-family build) is rebuilt at the new address; a shared one needs nothing rebuilt
    status = case when status = 'ready' and not shared then 'queued' else status end, updated_at = now()
   where id = f.id;
  if f.shared then
    if exists (select 1 from public.families where slug = p_new) then raise exception 'address % is taken', p_new using errcode = '23505'; end if;
    update public.families set slug = p_new,
      old_slugs = (select coalesce(array_agg(distinct s), '{}') from unnest(array_append(old_slugs, p_old)) s where s <> p_new)
     where slug = p_old;
    if not found then raise exception 'no shared website at %', p_old; end if;
  end if;
  insert into vatavan.provision_events (family_id, status, message)
    values (f.id, (select status from vatavan.families where id = f.id), 'web address changed by Vatavan: ' || p_old || ' → ' || p_new);
  return true;
end $$;
revoke all on function rename_family(text, text) from public, anon, authenticated;
grant execute on function rename_family(text, text) to service_role;
