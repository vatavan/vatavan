-- A family's web address can be changed by Vatavan (never by the family: the address is permanent for them,
-- see #refunds). The build keeps the family's own database, helper and website: they are named once, at the
-- first build (build_name, e.g. vatavan-sharma), and keep that name whatever the address becomes.
-- Old addresses stay with the family (old_slugs): nobody else can take them, and the site sends anyone who
-- opens one to the new address.

alter table public.families add column if not exists build_name text;
alter table public.families add column if not exists old_slugs text[] not null default '{}';
update public.families set build_name = 'vatavan-' || slug where build_name is null;

create or replace function public.families_build_name()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.build_name is null then new.build_name := 'vatavan-' || new.slug; end if;
  -- an address someone else used before stays theirs
  if tg_op = 'INSERT' or new.slug is distinct from old.slug then
    if exists (select 1 from families f where new.slug = any(f.old_slugs) and f.id <> new.id) then
      raise exception 'slug % belongs to another family', new.slug using errcode = '23505';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists families_build_name on public.families;
create trigger families_build_name before insert or update on public.families
  for each row execute function public.families_build_name();
revoke all on function public.families_build_name() from public, anon, authenticated;

-- Vatavan only (service role): give a family a new address and rebuild its site at that address.
create or replace function public.rename_family(p_old text, p_new text)
returns boolean language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  if p_new !~ '^[a-z](?:[a-z0-9]|-(?!-)){1,28}[a-z0-9]$' or p_new ~ '-api$' then raise exception 'not a valid address: %', p_new; end if;
  select * into f from families where slug = p_old and status not in ('cancelled', 'deleted') for update;
  if not found then return false; end if;
  if exists (select 1 from families where slug = p_new) then raise exception 'address % is taken', p_new using errcode = '23505'; end if;
  update families set slug = p_new,
    old_slugs = (select array_agg(distinct s) from unnest(array_append(old_slugs, p_old)) s where s <> p_new),
    site_url = case when site_url is null then null else replace(site_url, '://' || p_old || '.', '://' || p_new || '.') end,
    status = case when status = 'ready' then 'queued' else status end, updated_at = now()
   where id = f.id;
  insert into provision_events (family_id, status, message) values (f.id, 'queued', 'web address changed by Vatavan; rebuilding');
  return true;
end $$;
revoke all on function public.rename_family(text, text) from public, anon, authenticated;
grant execute on function public.rename_family(text, text) to service_role;

-- the build learns the family's lasting name and its former addresses
create or replace function public.claim_next_family()
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.families; s public.signups;
begin
  select * into f from families
   where (status = 'queued')
      or (status = 'provisioning' and attempts < 3 and coalesce(
            (select max(at) from provision_events e where e.family_id = families.id), claimed_at) < now() - interval '40 minutes')
   order by created_at limit 1 for update skip locked;
  if not found then return null; end if;
  update families set status = 'provisioning', claimed_at = now(), attempts = attempts + 1, updated_at = now() where id = f.id;
  insert into provision_events (family_id, status, step, message) values (f.id, 'working', 0, 'build started');
  select * into s from signups where id = f.signup_id;
  return jsonb_build_object('slug', f.slug, 'family_name', f.family_name, 'community', coalesce(f.community, s.community, 'english'),
    'admin_email', f.admin_email, 'admin_name', coalesce(nullif(s.name, ''), split_part(f.admin_email, '@', 1)),
    'build_name', coalesce(f.build_name, 'vatavan-' || f.slug), 'old_slugs', to_jsonb(f.old_slugs));
end $$;
revoke all on function public.claim_next_family() from public, anon, authenticated;
grant execute on function public.claim_next_family() to service_role;
