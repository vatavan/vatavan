-- 0063 · A family is born and closed in seconds on the shared database (Vatavan's backend calls these with the
-- server key). Closing deletes every row of that family (everything cascades from families) and queues its photo
-- folder for the Worker to empty in R2. Logins that no longer belong to any family are deleted too.

create table if not exists public.closed_families (
  id        uuid primary key,          -- the family's id (its R2 folder)
  slug      text not null,
  closed_at timestamptz not null default now(),
  purged_at timestamptz
);
alter table public.closed_families enable row level security;
revoke all on public.closed_families from anon, authenticated;

-- closing a whole family is the one time its last admin may go (fam.closing is set only inside close_family)
create or replace function public.keep_one_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('fam.closing', true) = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if old.role = 'admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'active')
     and not exists (select 1 from members m where m.user_id <> old.user_id and m.role = 'admin' and m.status = 'active')
  then
    raise exception 'The family needs at least one admin. Make someone else an admin first.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
alter function public.keep_one_admin() owner to family_owner;

create or replace function public.create_family(p_slug text, p_name text, p_community text, p_admin_email text,
  p_plan text default 'free', p_quota_gb int default 2) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare fid uuid; e text := lower(trim(p_admin_email));
begin
  if p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then raise exception 'That web address isn''t allowed.'; end if;
  if exists (select 1 from families where slug = p_slug or p_slug = any (old_slugs)) then raise exception 'That web address is taken.'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or blocked_email(e) then raise exception 'Please use your usual email address.'; end if;
  insert into families (slug, name, plan, photo_quota_gb) values (p_slug, nullif(trim(p_name), ''), p_plan, p_quota_gb) returning id into fid;
  perform set_config('fam.family', fid::text, true);   -- everything below (and every trigger) belongs to this family
  insert into family_info (family_id, community) values (fid, nullif(p_community, ''));
  -- the first admin, approved at once (0051); a login that already exists (one account, many families) joins now
  insert into invitations (family_id, email, role) values (fid, e, 'admin');
  perform set_config('fam.family', '', true);
  return fid;
end $$;
revoke all on function public.create_family(text, text, text, text, text, int) from public, anon, authenticated;
grant execute on function public.create_family(text, text, text, text, text, int) to service_role;

create or replace function public.close_family(p_slug text) returns jsonb
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare f families; users uuid[]; gone int := 0;
begin
  select * into f from families where slug = p_slug;
  if not found then return jsonb_build_object('closed', false); end if;
  select array_agg(distinct user_id) into users from members where family_id = f.id;
  perform set_config('fam.retention', 'on', true);   -- no audit copy of what is removed (0023)
  perform set_config('fam.closing', 'on', true);
  perform set_config('fam.family', f.id::text, true);
  delete from families where id = f.id;               -- every family table cascades
  perform set_config('fam.closing', 'off', true);
  perform set_config('fam.family', '', true);
  perform set_config('fam.retention', 'off', true);
  insert into closed_families (id, slug) values (f.id, f.slug) on conflict (id) do nothing;
  -- logins that belonged only to this family go too (no copy kept)
  delete from auth.users u where u.id = any (coalesce(users, '{}')) and not exists (select 1 from members m where m.user_id = u.id);
  get diagnostics gone = row_count;
  return jsonb_build_object('closed', true, 'id', f.id, 'logins_deleted', gone);
end $$;
revoke all on function public.close_family(text) from public, anon, authenticated;
grant execute on function public.close_family(text) to service_role;

-- the Worker empties closed families' photo folders
create or replace function public.closed_photo_folders() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$ select id from closed_families where purged_at is null limit 20 $$;
revoke all on function public.closed_photo_folders() from public, anon, authenticated;
grant execute on function public.closed_photo_folders() to service_role;
create or replace function public.closed_photo_folder_done(fid uuid) returns void
language sql security definer set search_path = public, pg_temp as $$ update closed_families set purged_at = now() where id = fid $$;
revoke all on function public.closed_photo_folder_done(uuid) from public, anon, authenticated;
grant execute on function public.closed_photo_folder_done(uuid) to service_role;

-- plan changes from Vatavan's billing (server key)
create or replace function public.family_set_plan(p_slug text, p_plan text, p_quota_gb int, p_status text default 'active') returns void
language sql security definer set search_path = public, pg_temp as $$
  update families set plan = p_plan, photo_quota_gb = p_quota_gb, status = p_status where slug = p_slug
$$;
revoke all on function public.family_set_plan(text, text, int, text) from public, anon, authenticated;
grant execute on function public.family_set_plan(text, text, int, text) to service_role;
