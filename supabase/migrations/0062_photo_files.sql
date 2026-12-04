-- 0062 · Photos for the shared database: the files move from Supabase Storage to Cloudflare R2 (no download fees),
-- stored under <family_id>/<path>. The Worker stores and serves them; the database still decides who may do what,
-- with the same rules as the storage policies they replace (0002, 0007, 0034):
--   <person>/…   profile photos: read if you can manage that person or the photo is their visible profile photo; write/delete if you can manage them
--   family/…     the family page banner and slideshow: read for members, write/delete for admins
--   album/…      shared photos: read when the photo itself is visible to you (or it's a child's waiting photo you may see);
--                write for members; delete by whoever uploaded it, or an admin
-- Each family has a photo allowance (families.photo_quota_gb, by plan).

create table if not exists public.photo_files (
  family_id  uuid not null default public.current_family() references public.families(id) on delete cascade,
  path       text not null check (path ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$' and path !~ '\.\.'),
  owner      uuid not null default auth.uid(),
  bytes      bigint not null check (bytes between 1 and 26214400),   -- up to 25 MB a file
  created_at timestamptz not null default now(),
  primary key (family_id, path)
);
alter table public.photo_files enable row level security;
revoke all on public.photo_files from anon, authenticated;
create policy family_wall on public.photo_files as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.photo_files for all to family_owner using (true) with check (true);
grant select, insert, update, delete on public.photo_files to family_owner;

-- files the database removed (a declined or withdrawn child's photo): the Worker deletes them from R2
create table if not exists public.photo_purge (
  family_id uuid not null default public.current_family() references public.families(id) on delete cascade,
  id        bigserial primary key,
  path      text not null,
  queued_at timestamptz not null default now()
);
alter table public.photo_purge enable row level security;
revoke all on public.photo_purge from anon, authenticated;
create policy family_wall on public.photo_purge as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.photo_purge for all to family_owner using (true) with check (true);
grant select, insert, update, delete on public.photo_purge to family_owner;
grant usage, select on sequence public.photo_purge_id_seq to family_owner;

-- who uploaded a file (members can't read photo_files directly)
create or replace function public.photo_files_owner(p text) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select owner from photo_files where path = p and is_member()
$$;
alter function public.photo_files_owner(text) owner to family_owner;
revoke all on function public.photo_files_owner(text) from public, anon;
grant execute on function public.photo_files_owner(text) to authenticated;

-- which of these paths may the signed-in member read / write / delete? Runs as the caller (security invoker), so
-- the photos and profile rules apply exactly as they do on the site; the family wall applies too.
create or replace function public.photo_access(paths text[], action text) returns setof text
language sql stable security invoker set search_path = public, pg_temp as $$
  select p from unnest(paths) p
   where p ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$' and p !~ '\.\.' and is_member()
     and case split_part(p, '/', 1)
       when 'family' then case action when 'read' then true else is_admin() end
       when 'album' then case action
         when 'read' then exists (select 1 from photos ph where ph.path = p)
                       or exists (select 1 from child_drafts d where d.decided_at is null and d.kind = 'photo' and d.payload->>'path' = p)
         when 'write' then not exists (select 1 from photo_files_owner(p))   -- never over someone else's file
         when 'delete' then exists (select 1 from photo_files_owner(p) o where o = auth.uid()) or is_admin()
         else false end
       else case action
         when 'read' then can_manage(split_part(p, '/', 1))
                       or exists (select 1 from profile_fields f where f.person_id = split_part(p, '/', 1) and f.field = 'photo' and f.value = p)
         when 'write' then can_manage(split_part(p, '/', 1))
         when 'delete' then can_manage(split_part(p, '/', 1))
         else false end
     end
$$;
revoke all on function public.photo_access(text[], text) from public, anon;
grant execute on function public.photo_access(text[], text) to authenticated, family_owner;

-- the Worker records a file it stored for the signed-in member (as them), within the family's allowance
create or replace function public.photo_file_put(p text, size bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare used bigint; quota int;
begin
  if not exists (select 1 from photo_access(array[p], 'write')) then raise exception 'You can’t add that photo.' using errcode = '42501'; end if;
  select coalesce(sum(bytes), 0) into used from photo_files;
  select photo_quota_gb into quota from families where id = current_family();
  if used + size > coalesce(quota, 0)::bigint * 1073741824 then
    raise exception 'Your family’s photo space is full. An admin can add more space, or remove some photos.' using errcode = '54000';
  end if;
  insert into photo_files(path, owner, bytes) values (p, auth.uid(), size)
  on conflict (family_id, path) do nothing;
end $$;
alter function public.photo_file_put(text, bigint) owner to family_owner;
revoke all on function public.photo_file_put(text, bigint) from public, anon;
grant execute on function public.photo_file_put(text, bigint) to authenticated;

-- …and forgets files it removed for them (only those they may delete)
create or replace function public.photo_file_drop(paths text[]) returns setof text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
    with ok as (select a from photo_access(paths, 'delete') a)
    delete from photo_files f using ok where f.path = ok.a returning f.path;
end $$;
alter function public.photo_file_drop(text[]) owner to family_owner;
revoke all on function public.photo_file_drop(text[]) from public, anon;
grant execute on function public.photo_file_drop(text[]) to authenticated;

-- how much of the allowance is used (members: for the Photos page)
create or replace function public.photo_space() returns table (used_bytes bigint, quota_gb int)
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(bytes) from photo_files), 0)::bigint, f.photo_quota_gb from families f where f.id = current_family() and is_member()
$$;
alter function public.photo_space() owner to family_owner;
revoke all on function public.photo_space() from public, anon;
grant execute on function public.photo_space() to authenticated;

-- the Worker's purge queue (server key, one family at a time)
create or replace function public.photo_purge_due() returns table (id bigint, path text)
language sql stable security definer set search_path = public, pg_temp as $$ select id, path from photo_purge order by id limit 200 $$;
alter function public.photo_purge_due() owner to family_owner;
revoke all on function public.photo_purge_due() from public, anon, authenticated;
grant execute on function public.photo_purge_due() to service_role;
create or replace function public.photo_purge_done(ids bigint[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from photo_files f using photo_purge q where q.id = any (ids) and f.path = q.path;
  delete from photo_purge where id = any (ids);
$$;
alter function public.photo_purge_done(bigint[]) owner to family_owner;
revoke all on function public.photo_purge_done(bigint[]) from public, anon, authenticated;
grant execute on function public.photo_purge_done(bigint[]) to service_role;

-- a declined or withdrawn child's photo is queued for removal from R2 as well as from Storage
do $$ declare fn text; d text; begin
  foreach fn in array array['public.child_decide(uuid, boolean)', 'public.child_withdraw(uuid)'] loop
    d := pg_get_functiondef(fn::regprocedure);
    d := replace(d, 'delete from storage.objects where bucket_id = ''photos'' and name = d.payload->>''path'';',
                    'insert into photo_purge(path) values (d.payload->>''path''); delete from storage.objects where bucket_id = ''photos'' and name = d.payload->>''path'';');
    execute d;
  end loop;
end $$;

-- the Worker also visits families with files to purge
create or replace function public.families_with_work()
returns table (family_id uuid, push int, emails int)
language sql stable security definer set search_path = public, pg_temp as $$
  with w as (
    select family_id, 1 as push, 0 as emails from push_queue where sent_at is null
    union all select family_id, 0, 1 from welcome_emails where sent_at is null
    union all select family_id, 0, 1 from mention_emails where sent_at is null and queued_at > now() - interval '3 days'
    union all select family_id, 0, 1 from news_emails where queued_at > now() - interval '3 days'
    union all select family_id, 0, 1 from join_requests where status = 'pending' and notified_at is null and created_at > now() - interval '30 days'
    union all select family_id, 0, 1 from invitations where approved_at is null and accepted_at is null and notified_at is null and created_at > now() - interval '30 days'
    union all select family_id, 0, 1 from photo_purge
  )
  select w.family_id, sum(w.push)::int, sum(w.emails)::int from w join families f on f.id = w.family_id and f.status = 'active'
   group by w.family_id
$$;
