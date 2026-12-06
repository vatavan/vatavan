-- Moving a family's own Supabase database (a self-hosted copy such as pbvrfamily.com) onto the shared platform.
-- Not a migration: Vatavan runs it by hand on the shared database (Supabase SQL editor or psql as postgres).
-- Plan: project doc "pbvr-onto-vatavan-plan".
--
-- Family data never leaves the two databases: the shared database reads the family's database over dblink, with the
-- connection string kept in the shared project's Vault (Vault → Add secret; Vatavan's owner enters it there, so
-- nobody else handles it). Nothing here prints a name, an email or any value: only counts.
--
--   create extension if not exists dblink schema extensions;
--   \i supabase/move/move_family.sql
--   select mover.run('<vault secret name>', '<slug>', '<family name>', true);    -- rehearsal: does it all, reports, undoes it
--   select mover.run('<vault secret name>', '<slug>', '<family name>', false);   -- the move (one transaction)
--   drop schema mover cascade; drop extension dblink;                           -- afterwards
--
-- What moves: the tree, profiles, consents, members and their logins (same user ids; someone who already has a login
-- on the shared platform with the same email keeps that login, and every reference is pointed at it), invitations,
-- join requests, managers, preferences, notes and replies, reactions, photos and tags (the file list; the files
-- themselves are copied separately), letters, notices, events and replies, children's drafts, support tickets,
-- deletion requests, the weekly-email record and the change log. Admins' 2-step factors move with their logins.
-- What doesn't: dev_docs (DevCenter, dropped), phone-notification subscriptions (made with the old site's key: members
-- turn notifications on again), unsent email/notification queues, presence, writing-help counts.
-- Members who never chose whether to show as online keep the old site's default (shown).
-- New logins go through auth.users' own triggers (owned by Supabase's auth role, so they can't be switched off): the
-- password column is cleared as always, and an invitation waiting for that email in another family is accepted, as a
-- first sign-in would.

create schema if not exists mover;
revoke all on schema mover from public, anon, authenticated, service_role;

-- the columns a table has on the source side
create or replace function mover.src_cols(sch text, tbl text) returns text[] language sql as $$
  select coalesce(array_agg(c), '{}') from dblink('mover_src',
    format('select column_name::text from information_schema.columns where table_schema = %L and table_name = %L', sch, tbl)) as x(c text)
$$;

-- the columns it has here that can be written (not generated), less the ones given
create or replace function mover.dst_cols(sch text, tbl text, skip text[]) returns text[] language sql as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}') from pg_attribute a
   where a.attrelid = format('%I.%I', sch, tbl)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
     and not (a.attname::text = any (skip))
$$;

-- copy one table: every source row (optionally filtered), columns both sides have, family_id set when the table has it
create or replace function mover.copy(fid uuid, sch text, tbl text, src_where text default '', skip text[] default '{}', src_order text default '')
returns int language plpgsql as $$
declare
  sc text[] := mover.src_cols(sch, tbl);
  dc text[] := mover.dst_cols(sch, tbl, skip || array['family_id']);
  has_fam boolean := exists (select 1 from pg_attribute where attrelid = format('%I.%I', sch, tbl)::regclass and attname = 'family_id' and not attisdropped);
  cols text[];
  n int;
begin
  if cardinality(sc) = 0 then return null; end if;   -- the source has no such table
  select array_agg(c) into cols from unnest(dc) c where c = any (sc);
  execute format(
    'insert into %I.%I (%s%s) select %s%s from dblink(%L, %L) as s(j jsonb) cross join lateral jsonb_populate_record(null::%I.%I, s.j) r',
    sch, tbl,
    (select string_agg(quote_ident(c), ', ') from unnest(cols) c), case when has_fam then ', family_id' else '' end,
    (select string_agg(case
        -- a login the platform already had (same email): point the reference at it as the row goes in (foreign keys are on)
        when c <> 'id' and to_regclass('pg_temp.m_users') is not null and exists (select 1 from pg_attribute a
               where a.attrelid = format('%I.%I', sch, tbl)::regclass and a.attname = c and a.atttypid = 'uuid'::regtype)
          then format('coalesce((select m.dst from m_users m where m.id = r.%1$I and m.existing), r.%1$I)', c)
        else 'r.' || quote_ident(c) end, ', ') from unnest(cols) c), case when has_fam then ', $1' else '' end,
    'mover_src', format('select to_jsonb(t) from %I.%I t %s %s', sch, tbl, src_where, src_order),
    sch, tbl) using fid;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function mover.src_count(sql text) returns bigint language sql as $$
  select n from dblink('mover_src', sql) as x(n bigint)
$$;

create or replace function mover.run(p_secret text, p_slug text, p_name text, p_dry boolean default true)
returns jsonb language plpgsql as $$
declare
  conn text;
  fid uuid := gen_random_uuid();
  rep jsonb := '{}';
  chk jsonb := '{}';
  t text;
  n int;
  rc record;
  remapped int;
  -- in the order their links need; each copied for every row the family's database has
  tables text[] := array['persons', 'parent_links', 'profile_fields', 'members', 'managers', 'consents', 'invitations',
    'join_requests', 'member_prefs', 'threads', 'thread_posts', 'reactions', 'events', 'event_rsvps', 'photos', 'photo_tags',
    'announcements', 'dm_conversations', 'dm_messages', 'child_drafts', 'deletion_requests', 'support_tickets',
    'weekly_emails'];
  quiet text[] := tables || array['family_info', 'partnerships', 'welcome_emails', 'audit_log', 'photo_files'];
begin
  select decrypted_secret into conn from vault.decrypted_secrets where name = p_secret;
  if conn is null then raise exception 'There is no Vault secret called %.', p_secret; end if;
  if exists (select 1 from public.families where slug = p_slug or p_slug = any (old_slugs)) then raise exception 'The address % is taken.', p_slug; end if;

  -- the family tables' own triggers stay off for this transaction only (no stamps rewritten, no audit rows doubled, no
  -- notifications sent, no checks meant for members). Supabase's postgres role can't set session_replication_role, so
  -- they're switched off table by table; foreign keys stay on, which is why the tables are copied in link order.
  -- These tables are locked for every family until the transaction ends (seconds).
  foreach t in array quiet loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  perform dblink_connect('mover_src', conn);
  perform dblink_exec('mover_src', 'set default_transaction_read_only = on');   -- never writes to the family's database

  insert into public.families (id, slug, name, plan, status, photo_quota_gb) values (fid, p_slug, p_name, 'lifetime', 'active', 20);

  -- logins: same ids, except where the shared platform already knows the email (then that login is used)
  create temp table m_users on commit drop as
    select s.id, s.email, coalesce(u.id, s.id) as dst, u.id is not null as existing
      from dblink('mover_src', 'select id, lower(email) from auth.users') as s(id uuid, email text)
      left join auth.users u on lower(u.email) = s.email;
  if exists (select 1 from m_users m join auth.users u on u.id = m.id where not m.existing) then
    raise exception 'A login id from the family''s database is already used by someone else here.';
  end if;
  n := mover.copy(fid, 'auth', 'users', format('where id in (%s)',
         coalesce((select string_agg(quote_literal(id), ',') from m_users where not existing), 'null')));
  rep := rep || jsonb_build_object('logins', n, 'logins_already_here', (select count(*) from m_users where existing));
  perform mover.copy(fid, 'auth', 'identities', format('where user_id in (%s)',
         coalesce((select string_agg(quote_literal(id), ',') from m_users where not existing), 'null')));
  rep := rep || jsonb_build_object('two_step_factors', mover.copy(fid, 'auth', 'mfa_factors', format('where status = %L and user_id in (%s)', 'verified',
         coalesce((select string_agg(quote_literal(id), ',') from m_users where not existing), 'null'))));

  -- consent wording versions the family agreed to (shared table)
  insert into public.policy_versions select r.* from dblink('mover_src', 'select to_jsonb(p) from public.policy_versions p') as s(j jsonb)
    cross join lateral jsonb_populate_record(null::public.policy_versions, s.j) r
    where not exists (select 1 from public.policy_versions v where v.version = r.version);

  foreach t in array tables loop
    if t = 'dm_conversations' then
      -- a conversation keeps its two people in order (user_a < user_b); pointing one at a login the platform already
      -- had can swap them, so put them back in order and swap their read marks with them
      insert into public.dm_conversations (id, user_a, user_b, a_read_at, b_read_at, created_at, last_message_at, family_id)
        select r.id, least(x.a, x.b), greatest(x.a, x.b),
               case when x.a < x.b then r.a_read_at else r.b_read_at end, case when x.a < x.b then r.b_read_at else r.a_read_at end,
               r.created_at, r.last_message_at, fid
          from dblink('mover_src', 'select to_jsonb(t) from public.dm_conversations t') as s(j jsonb)
          cross join lateral jsonb_populate_record(null::public.dm_conversations, s.j) r
          cross join lateral (select coalesce((select m.dst from m_users m where m.id = r.user_a and m.existing), r.user_a) as a,
                                     coalesce((select m.dst from m_users m where m.id = r.user_b and m.existing), r.user_b) as b) x;
      get diagnostics n = row_count;
    else
      n := mover.copy(fid, 'public', t);
    end if;
    rep := rep || jsonb_build_object(t, n);
  end loop;

  -- the family's own settings row (it names the founder, so after the people), with its traditions
  n := mover.copy(fid, 'public', 'family_info');
  update public.family_info set community = 'tamil_iyer' where family_id = fid and community is distinct from 'tamil_iyer'
    and p_slug like 'pbvr%';

  -- couples: numbered here, so new numbers; the change log follows them
  create temp table m_pairs on commit drop as
    select s.id as old_id, nextval(pg_get_serial_sequence('public.partnerships', 'id')) as new_id, s.j
      from dblink('mover_src', 'select id, to_jsonb(p) from public.partnerships p order by id') as s(id bigint, j jsonb);
  execute format('insert into public.partnerships (%s, id, family_id) overriding system value select %s, m.new_id, $1 from m_pairs m cross join lateral jsonb_populate_record(null::public.partnerships, m.j) r',
    (select string_agg(quote_ident(c), ', ') from unnest(mover.dst_cols('public', 'partnerships', array['id', 'family_id'])) c where c = any (mover.src_cols('public', 'partnerships'))),
    (select string_agg('r.' || quote_ident(c), ', ') from unnest(mover.dst_cols('public', 'partnerships', array['id', 'family_id'])) c where c = any (mover.src_cols('public', 'partnerships'))))
    using fid;
  get diagnostics n = row_count;
  rep := rep || jsonb_build_object('partnerships', n);

  -- welcome emails already sent (so none is sent twice); unsent ones are left behind
  rep := rep || jsonb_build_object('welcome_emails', mover.copy(fid, 'public', 'welcome_emails', 'where sent_at is not null'));

  -- the change log, in its order, with new numbers
  rep := rep || jsonb_build_object('audit_log', mover.copy(fid, 'public', 'audit_log', '', array['id'], 'order by id'));
  update public.audit_log a set record_key = m.new_id::text from m_pairs m
   where a.family_id = fid and a.table_name = 'partnerships' and a.record_key = m.old_id::text;

  -- photo files: the list (who uploaded, size); the files are copied into <family id>/<path> separately
  insert into public.photo_files (family_id, path, owner, bytes, created_at)
    select fid, s.name, s.owner, greatest(coalesce(s.bytes, 1), 1), coalesce(s.created_at, now())
      from dblink('mover_src', $q$select name, nullif(owner_id, '')::uuid, (metadata->>'size')::bigint, created_at from storage.objects where bucket_id = 'photos'$q$)
        as s(name text, owner uuid, bytes bigint, created_at timestamptz)
     where s.name ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9._-]+$' and s.name !~ '\.\.' and s.owner is not null;
  get diagnostics n = row_count;
  rep := rep || jsonb_build_object('photo_files', n,
    'photo_files_left_out', mover.src_count($q$select count(*) from storage.objects where bucket_id = 'photos'$q$) - n);

  -- point every reference at the login the person has here (only for emails the platform already knew)
  remapped := 0;
  if exists (select 1 from m_users where existing and id <> dst) then
    for rc in select a.attrelid::regclass::text as tbl, a.attname::text as col from pg_attribute a join pg_class k on k.oid = a.attrelid
              join pg_namespace ns on ns.oid = k.relnamespace
             where ns.nspname = 'public' and k.relkind = 'r' and a.atttypid = 'uuid'::regtype and a.attnum > 0 and not a.attisdropped
               and a.attname not in ('family_id', 'id')
               and exists (select 1 from pg_attribute f where f.attrelid = a.attrelid and f.attname = 'family_id')
    loop
      execute format('update %s t set %I = m.dst from m_users m where t.family_id = $1 and t.%I = m.id and m.existing and m.id <> m.dst', rc.tbl, rc.col, rc.col) using fid;
      get diagnostics n = row_count;
      remapped := remapped + n;
    end loop;
  end if;
  rep := rep || jsonb_build_object('references_pointed_at_existing_logins', remapped);

  -- the old site showed members as online unless they said no; keep that for those who never chose
  insert into public.member_prefs (user_id, family_id, show_online)
    select m.user_id, fid, true from public.members m where m.family_id = fid
       and not exists (select 1 from public.member_prefs p where p.family_id = fid and p.user_id = m.user_id)
  on conflict do nothing;

  -- checks (counts only): source rows vs rows here, and nothing left pointing nowhere
  foreach t in array tables || array['partnerships', 'family_info'] loop
    if cardinality(mover.src_cols('public', t)) > 0 then
      execute format('select count(*) from public.%I where family_id = $1', t) into n using fid;
      chk := chk || jsonb_build_object(t, jsonb_build_array(mover.src_count(format('select count(*) from public.%I', t)), n));
    end if;
  end loop;
  rep := rep || jsonb_build_object('source_vs_here', chk, 'orphans', jsonb_build_object(
    'members_without_login', (select count(*) from public.members m where m.family_id = fid and not exists (select 1 from auth.users u where u.id = m.user_id)),
    'links_without_person', (select count(*) from public.parent_links l where l.family_id = fid
        and (not exists (select 1 from public.persons p where p.family_id = fid and p.id = l.child_id)
          or not exists (select 1 from public.persons p where p.family_id = fid and p.id = l.parent_id))),
    'details_without_person', (select count(*) from public.profile_fields f where f.family_id = fid and not exists (select 1 from public.persons p where p.family_id = fid and p.id = f.person_id)),
    'tags_without_photo', (select count(*) from public.photo_tags g where g.family_id = fid and not exists (select 1 from public.photos p where p.family_id = fid and p.id = g.photo_id)),
    'consents_without_wording', (select count(*) from public.consents c where c.family_id = fid and not exists (select 1 from public.policy_versions v where v.version = c.policy_version))),
    'admins', (select count(*) from public.members where family_id = fid and role = 'admin' and status = 'active'),
    'family_id', case when p_dry then null else fid end);

  perform dblink_disconnect('mover_src');
  foreach t in array quiet loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
  if p_dry then
    raise exception 'REHEARSAL (nothing kept): %', rep::text;   -- undoes everything above
  end if;
  return rep;
end $$;
revoke all on all functions in schema mover from public, anon, authenticated, service_role;
