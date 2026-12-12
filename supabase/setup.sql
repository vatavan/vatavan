-- The whole family website database: privacy rules, tables and functions (90 steps).
-- Paste all of this into Supabase → SQL Editor → New query, and press Run. Run it once, on a new project.
-- Made by: npm run sql (from supabase/migrations/). Don't edit this file; edit the migrations.

-- ===================================================== 0001_schema.sql
begin;
-- Family website: core schema, privacy rules and audit trail.
-- Every table has row-level security. The website never decides who sees what:
-- these policies do, so a bug in the website cannot leak private details.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.visibility as enum ('family', 'close', 'private');
create type public.member_role as enum ('admin', 'member');
create type public.member_status as enum ('active', 'suspended');
create type public.manage_kind as enum ('guardian', 'steward');

-- ---------------------------------------------------------------------------
-- The tree: people and how they connect (visible to every signed-in member)
-- ---------------------------------------------------------------------------
create table public.persons (
  id            text primary key default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  given_name    text not null check (length(given_name) between 1 and 120),
  surname       text not null default '' check (length(surname) <= 120),
  birth_surname text not null default '' check (length(birth_surname) <= 120),
  gender        text not null default '' check (gender in ('m', 'f', 'o', '')),
  birth_year    int check (birth_year between 1000 and 2200),
  is_living     boolean not null default true,
  death_date    text check (death_date ~ '^[0-9]{8}$'),   -- YYYYMMDD, 00 for unknown parts
  death_place   text check (length(death_place) <= 200),
  sort_key      text,                                    -- birth order among siblings
  created_at    timestamptz not null default now(),
  created_by    uuid
);
comment on table public.persons is 'One row per individual. Only name, relationships and birth year live here; everything personal is in profile_fields with its own visibility.';

create table public.parent_links (
  child_id  text not null references public.persons(id) on delete cascade,
  parent_id text not null references public.persons(id) on delete cascade,
  kind      text not null default 'biological' check (kind in ('biological', 'adopted', 'step', 'guardian', 'foster', 'other')),
  primary key (child_id, parent_id),
  check (child_id <> parent_id)
);
create index on public.parent_links(parent_id);

create table public.partnerships (
  id         bigint generated always as identity primary key,
  person_a   text not null references public.persons(id) on delete cascade,
  person_b   text not null references public.persons(id) on delete cascade,
  kind       text not null default 'married' check (kind in ('married', 'partner', 'engaged', 'separated', 'divorced', 'other')),
  is_current boolean not null default true,
  start_date text check (start_date ~ '^[0-9]{8}$'),
  place      text check (length(place) <= 200),
  check (person_a <> person_b)
);
create unique index partnerships_pair on public.partnerships (least(person_a, person_b), greatest(person_a, person_b));

-- ---------------------------------------------------------------------------
-- Personal details, each with its own visibility
-- ---------------------------------------------------------------------------
create table public.profile_fields (
  person_id  text not null references public.persons(id) on delete cascade,
  field      text not null check (field in (
               'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
               'interests', 'about', 'photo', 'phone', 'email', 'address')),
  value      text not null check (length(value) between 1 and 4000),
  visibility public.visibility not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (person_id, field)
);
comment on column public.profile_fields.value is 'For photo: the storage path inside the private "photos" bucket.';

-- Contact fields are the sensitive ones: never shown for children, default to close family.
create function public.is_contact_field(f text) returns boolean
language sql immutable as $$ select f in ('phone', 'email', 'address') $$;

create function public.default_visibility(f text) returns public.visibility
language sql immutable as $$
  select case
    when f = 'address' then 'private'::public.visibility
    when f in ('phone', 'email', 'birth_date') then 'close'::public.visibility
    else 'family'::public.visibility end
$$;

-- ---------------------------------------------------------------------------
-- Accounts, invitations, consent, stewardship
-- ---------------------------------------------------------------------------
create table public.members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  person_id  text unique references public.persons(id) on delete set null,
  role       public.member_role not null default 'member',
  status     public.member_status not null default 'active',
  invited_by uuid,
  created_at timestamptz not null default now()
);

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(email) and email like '%@%'),
  person_id   text references public.persons(id) on delete cascade,
  role        public.member_role not null default 'member',
  invited_by  uuid,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz
);
create unique index invitations_open_email on public.invitations(email) where accepted_at is null;

create table public.policy_versions (
  version        int primary key,
  body           text not null,
  effective_from timestamptz not null default now()
);

create table public.consents (
  id                 uuid primary key default gen_random_uuid(),
  person_id          text not null references public.persons(id) on delete cascade,
  given_by           uuid not null,
  relation           text not null check (relation in ('self', 'guardian', 'steward')),
  policy_version     int not null references public.policy_versions(version),
  show_photo         boolean not null default true,
  allow_tags         boolean not null default true,
  include_in_exports boolean not null default true,
  granted_at         timestamptz not null default now(),
  withdrawn_at       timestamptz,
  user_agent         text check (length(user_agent) <= 400)
);
create index on public.consents(person_id) where withdrawn_at is null;

create table public.managers (
  manager_person_id text not null references public.persons(id) on delete cascade,
  person_id         text not null references public.persons(id) on delete cascade,
  kind              public.manage_kind not null,
  primary key (manager_person_id, person_id)
);

create table public.deletion_requests (
  id           uuid primary key default gen_random_uuid(),
  person_id    text not null references public.persons(id) on delete cascade,
  requested_by uuid not null,
  reason       text check (length(reason) <= 1000),
  status       text not null default 'open' check (status in ('open', 'done', 'declined')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  actor      uuid,
  action     text not null,
  table_name text not null,
  record_key text,
  before     jsonb,
  after      jsonb,
  at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helper functions used by the policies. SECURITY DEFINER so they can look
-- across tables without recursive policy checks; each returns only a yes/no
-- or ids, never private values.
-- ---------------------------------------------------------------------------
create function public.my_person_id() returns text
language sql stable security definer set search_path = public as $$
  select person_id from members where user_id = auth.uid() and status = 'active'
$$;

create function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and status = 'active')
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and status = 'active' and role = 'admin')
$$;

-- Under 18, judged by birth year (the tree rarely has full dates for everyone).
-- Someone with no birth year is treated as an adult only if they have a member account.
create function public.is_minor(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_living and birth_year is not null
                     and birth_year > extract(year from now())::int - 18
                   from persons where id = p), false)
$$;

create function public.has_consent(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from consents where person_id = p and withdrawn_at is null)
$$;

-- A person plus their current partners.
create function public.household(p text) returns setof text
language sql stable security definer set search_path = public as $$
  select p
  union
  select case when person_a = p then person_b else person_a end
  from partnerships
  where (person_a = p or person_b = p) and is_current and kind in ('married', 'partner', 'engaged')
$$;

-- Close family = parents, children, siblings and spouse, and their households.
-- Two people are close if anyone in one's household is the same as, a parent or
-- child of, or a sibling of anyone in the other's household.
create function public.is_close(a text, b text) returns boolean
language sql stable security definer set search_path = public as $$
  with ha as (select household(a) as x), hb as (select household(b) as y)
  select a is not null and b is not null and exists (
    select 1 from ha, hb
    where ha.x = hb.y
       or exists (select 1 from parent_links l where (l.child_id = ha.x and l.parent_id = hb.y)
                                                 or (l.child_id = hb.y and l.parent_id = ha.x))
       or exists (select 1 from parent_links l1 join parent_links l2 on l1.parent_id = l2.parent_id
                  where l1.child_id = ha.x and l2.child_id = hb.y)
  )
$$;

-- Who may edit a person's profile: themselves; a parent while they are a minor;
-- a child (or named steward) once they have passed away; a named guardian; an admin.
create function public.can_manage(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or (
    is_member() and (
      my_person_id() = p
      or (is_minor(p) and exists (select 1 from parent_links where child_id = p and parent_id = my_person_id()))
      or (exists (select 1 from persons where id = p and not is_living)
          and exists (select 1 from parent_links where parent_id = p and child_id = my_person_id()))
      or exists (select 1 from managers where person_id = p and manager_person_id = my_person_id())
    )
  )
$$;

-- Whether the viewer may see a detail of person p at the given visibility.
-- Living people's details are shown to others only after they (or a guardian) consent.
create function public.can_see(p text, vis public.visibility) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when can_manage(p) then true
    when not is_member() then false
    when exists (select 1 from persons where id = p and is_living) and not has_consent(p) then false
    when vis = 'family' then true
    when vis = 'close' then is_close(my_person_id(), p)
    else false
  end
$$;

-- A photo is shown only if its consent allows photos (guardians switch this on for children).
create function public.photo_allowed(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select can_manage(p)
      or exists (select 1 from persons where id = p and not is_living)
      or exists (select 1 from consents where person_id = p and withdrawn_at is null and show_photo)
$$;

-- Which people have joined (a yes/no per person, for the "invite" buttons).
create function public.joined_people() returns setof text
language sql stable security definer set search_path = public as $$
  select person_id from members where status = 'active' and person_id is not null and is_member()
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.persons           enable row level security;
alter table public.parent_links      enable row level security;
alter table public.partnerships      enable row level security;
alter table public.profile_fields    enable row level security;
alter table public.members           enable row level security;
alter table public.invitations       enable row level security;
alter table public.policy_versions   enable row level security;
alter table public.consents          enable row level security;
alter table public.managers          enable row level security;
alter table public.deletion_requests enable row level security;
alter table public.audit_log         enable row level security;

-- Signed-out visitors get nothing at all.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;

-- The tree: every member reads; only admins change its structure.
create policy persons_read  on public.persons for select to authenticated using (is_member());
create policy persons_admin on public.persons for all    to authenticated using (is_admin()) with check (is_admin());
create policy links_read    on public.parent_links for select to authenticated using (is_member());
create policy links_admin   on public.parent_links for all    to authenticated using (is_admin()) with check (is_admin());
create policy partners_read on public.partnerships for select to authenticated using (is_member());
create policy partners_admin on public.partnerships for all   to authenticated using (is_admin()) with check (is_admin());

-- Personal details.
create policy fields_read on public.profile_fields for select to authenticated
  using (can_see(person_id, visibility) and (field <> 'photo' or photo_allowed(person_id)));
create policy fields_insert on public.profile_fields for insert to authenticated
  with check (can_manage(person_id) and not (is_contact_field(field) and is_minor(person_id)));
create policy fields_update on public.profile_fields for update to authenticated
  using (can_manage(person_id))
  with check (can_manage(person_id) and not (is_contact_field(field) and is_minor(person_id)));
create policy fields_delete on public.profile_fields for delete to authenticated using (can_manage(person_id));

-- Accounts: you see your own; admins see and manage all.
create policy members_self  on public.members for select to authenticated using (user_id = auth.uid() or is_admin());
create policy members_admin on public.members for all    to authenticated using (is_admin()) with check (is_admin());
create policy invites_admin on public.invitations for all to authenticated using (is_admin()) with check (is_admin());

-- Consent wording is readable by anyone signed in (they must read it before agreeing).
create policy policy_read  on public.policy_versions for select to authenticated using (true);
create policy policy_admin on public.policy_versions for all to authenticated using (is_admin()) with check (is_admin());

-- Consent: given and withdrawn by the person (or their guardian/steward); never deleted.
create policy consents_read   on public.consents for select to authenticated using (can_manage(person_id));
create policy consents_insert on public.consents for insert to authenticated
  with check (can_manage(person_id) and given_by = auth.uid() and withdrawn_at is null);
create policy consents_withdraw on public.consents for update to authenticated
  using (can_manage(person_id)) with check (can_manage(person_id));
revoke delete on public.consents from authenticated;

create policy managers_read  on public.managers for select to authenticated using (is_member());
create policy managers_admin on public.managers for all    to authenticated using (is_admin()) with check (is_admin());

create policy deletions_insert on public.deletion_requests for insert to authenticated
  with check (can_manage(person_id) and requested_by = auth.uid() and status = 'open');
create policy deletions_read   on public.deletion_requests for select to authenticated using (can_manage(person_id));
create policy deletions_admin  on public.deletion_requests for update to authenticated using (is_admin()) with check (is_admin());

create policy audit_read on public.audit_log for select to authenticated using (is_admin());
revoke insert, update, delete on public.audit_log from authenticated;

-- Consent rows can only be withdrawn, never rewritten: lock every column except withdrawn_at.
create function public.consents_guard() returns trigger
language plpgsql as $$
begin
  if new.person_id is distinct from old.person_id or new.given_by is distinct from old.given_by
     or new.relation is distinct from old.relation or new.policy_version is distinct from old.policy_version
     or new.show_photo is distinct from old.show_photo or new.allow_tags is distinct from old.allow_tags
     or new.include_in_exports is distinct from old.include_in_exports or new.granted_at is distinct from old.granted_at
     or old.withdrawn_at is not null then
    raise exception 'A consent can only be withdrawn. Give a new consent to change your choices.';
  end if;
  return new;
end $$;
create trigger consents_guard before update on public.consents for each row execute function public.consents_guard();

-- Stamp who changed a detail and when.
create function public.stamp_field() returns trigger
language plpgsql as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
create trigger profile_fields_stamp before insert or update on public.profile_fields
  for each row execute function public.stamp_field();

-- ---------------------------------------------------------------------------
-- Audit trail: every change to these tables is recorded
-- ---------------------------------------------------------------------------
create function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  k text;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  k := case tg_table_name
         when 'profile_fields' then (r->>'person_id') || '/' || (r->>'field')
         when 'persons' then r->>'id'
         when 'parent_links' then (r->>'child_id') || '<' || (r->>'parent_id')
         when 'consents' then r->>'person_id'
         when 'members' then r->>'person_id'
         when 'invitations' then r->>'email'
         when 'deletion_requests' then r->>'person_id'
         else r->>'id' end;
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, k,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger audit_persons        after insert or update or delete on public.persons        for each row execute function public.audit();
create trigger audit_parent_links   after insert or update or delete on public.parent_links   for each row execute function public.audit();
create trigger audit_partnerships   after insert or update or delete on public.partnerships   for each row execute function public.audit();
create trigger audit_profile_fields after insert or update or delete on public.profile_fields for each row execute function public.audit();
create trigger audit_consents       after insert or update           on public.consents       for each row execute function public.audit();
create trigger audit_members        after insert or update or delete on public.members        for each row execute function public.audit();
create trigger audit_invitations    after insert or update or delete on public.invitations    for each row execute function public.audit();
create trigger audit_deletions      after insert or update           on public.deletion_requests for each row execute function public.audit();

-- ---------------------------------------------------------------------------
-- Invitations become accounts automatically
-- ---------------------------------------------------------------------------
-- Anyone can create a login, but a login with no invitation sees nothing.
-- When an invited email signs in (or is invited after signing in), the account
-- is linked to the person chosen by the admin.
create function public.accept_invitation(uid uuid, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare
  inv invitations%rowtype;
begin
  select * into inv from invitations where email = lower(addr) and accepted_at is null limit 1;
  if not found then return; end if;
  insert into members(user_id, person_id, role, invited_by)
  values (uid, inv.person_id, inv.role, inv.invited_by)
  on conflict (user_id) do update set person_id = coalesce(members.person_id, excluded.person_id),
                                       role = case when members.role = 'admin' or excluded.role = 'admin'
                                                   then 'admin'::member_role else 'member'::member_role end;
  update invitations set accepted_at = now() where id = inv.id;
end $$;
revoke all on function public.accept_invitation(uuid, text) from public, anon, authenticated;

create function public.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform accept_invitation(new.id, new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.on_auth_user_created();

create function public.on_invitation_created() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  select id into uid from auth.users where lower(email) = new.email limit 1;
  if uid is not null then perform accept_invitation(uid, new.email); end if;
  return new;
end $$;
create trigger on_invitation_created after insert on public.invitations
  for each row execute function public.on_invitation_created();

-- ---------------------------------------------------------------------------
-- Withdrawing everything at once (used by "Delete my information")
-- ---------------------------------------------------------------------------
-- Hides the person immediately: consent withdrawn and personal details removed.
-- An admin later completes the request (and removes photos from storage).
create function public.request_deletion(p text, why text default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  rid uuid;
begin
  if not can_manage(p) then raise exception 'You can only request deletion for your own profile or one you manage.'; end if;
  update consents set withdrawn_at = now() where person_id = p and withdrawn_at is null;
  delete from profile_fields where person_id = p and field <> 'photo';
  insert into deletion_requests(person_id, requested_by, reason) values (p, auth.uid(), why) returning id into rid;
  return rid;
end $$;
grant execute on function public.request_deletion(text, text) to authenticated;

grant execute on function public.my_person_id(), public.is_member(), public.is_admin(), public.is_minor(text),
  public.has_consent(text), public.is_close(text, text), public.can_manage(text), public.can_see(text, public.visibility),
  public.photo_allowed(text), public.joined_people(), public.default_visibility(text), public.is_contact_field(text)
  to authenticated;
commit;

-- ===================================================== 0002_storage.sql
begin;
-- Private photo storage. Files live at photos/<person_id>/<random>.jpg.
-- No public URLs: the website asks for short-lived signed links, and only
-- people allowed to see that person's photo can get one.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy photos_read on storage.objects for select to authenticated
  using (
    bucket_id = 'photos' and (
      public.can_manage((storage.foldername(name))[1])
      -- profile_fields is itself protected, so this only matches photos the viewer may see
      or exists (select 1 from public.profile_fields f
                 where f.person_id = (storage.foldername(name))[1] and f.field = 'photo' and f.value = name)
    )
  );

create policy photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_manage((storage.foldername(name))[1]));
create policy photos_update on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.can_manage((storage.foldername(name))[1]));
create policy photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.can_manage((storage.foldername(name))[1]));
commit;

-- ===================================================== 0003_consent_policy_v1.sql
begin;
-- Version 1 of the consent declaration. To change the wording, add a new
-- version in a new migration: everyone is then asked to agree again.
insert into public.policy_versions (version, body) values (1, $txt$
This site is private. Only invited family members who sign in can see it.

By continuing, I confirm that:

1. I am the person named on this profile, or their parent or guardian.
2. I'm happy for my name and relationships to be shown to signed-in family members, and my photo if I choose to show it.
3. Anything else I add will be shown only at the visibility I choose. I can change or remove it at any time.
4. I will only upload photos and stories about other people that I have the right to share.
5. The family admins can see my details to keep the site running. They will not share them outside the family or use them for anything else.
6. I can withdraw this consent and ask for my information to be deleted at any time from My privacy.
$txt$);
commit;

-- ===================================================== 0004_connected_families_traditions.sql
begin;
-- Connected families (in-laws' families, no depth limit) and Iyer traditions.
--
-- 1. New personal details, each a profile_fields row with its own visibility:
--    gothram, sutram, vedam, native_place, kuladeivam            → default: family
--    janma_nakshatram ("Avani|Moolam", for Tamil birthdays)       → default: close family
--    horoscope (rasi, lagnam, jathagam notes)                     → default: only me
--    shraddha_tithi ("Aippasi|Krishna Dasami", for late relatives) → default: family
--    upanayanam, sashtiabdapoorthi, bhimaratha_shanti, sathabhishekam (dates) → default: family
-- 2. add_relative(): one call an admin uses to add a parent, child, spouse or
--    sibling to anyone in the tree, including people in a married-in family.
-- 3. Privacy fix: persons.sort_key held full birth dates, visible to every member.
--    It now holds only the year and a birth-order rank ("1983.002").

-- ---------------------------------------------------------------------------
-- 1. New fields
-- ---------------------------------------------------------------------------
alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam'));

-- Star and tithi are stored as "Month|Value" so they can be read without the website.
alter table public.profile_fields add constraint profile_fields_star_format check (
  field not in ('janma_nakshatram', 'shraddha_tithi') or value ~ '^[A-Za-z]+\|[A-Za-z ]+$');
-- Milestone dates follow the tree's YYYYMMDD convention (00 for unknown parts).
alter table public.profile_fields add constraint profile_fields_milestone_format check (
  field not in ('upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam') or value ~ '^[0-9]{8}$');

create or replace function public.default_visibility(f text) returns public.visibility
language sql immutable as $$
  select case
    when f in ('address', 'horoscope') then 'private'::public.visibility
    when f in ('phone', 'email', 'birth_date', 'janma_nakshatram') then 'close'::public.visibility
    else 'family'::public.visibility end
$$;

-- ---------------------------------------------------------------------------
-- 2. Adding relatives (admins only: the inserts below run under the caller's
--    own row-level security, and only admins may write the tree)
-- ---------------------------------------------------------------------------
create or replace function public.add_relative(
  anchor text,          -- the person the new relative is added to
  kind text,            -- 'parent' | 'child' | 'spouse' | 'sibling'
  given_name text,
  surname text default '',
  birth_surname text default '',
  gender text default '',
  birth_year int default null,
  is_living boolean default true,
  death_date text default null,
  other_parent text default null  -- for 'child': the anchor's partner, if they are the other parent
) returns text
language plpgsql security invoker set search_path = public as $$
declare
  new_id text;
  n int;
begin
  if not is_admin() then raise exception 'Only a family admin can add people to the tree.'; end if;
  if kind not in ('parent', 'child', 'spouse', 'sibling') then raise exception 'Unknown relationship: %', kind; end if;
  if not exists (select 1 from persons where id = anchor) then raise exception 'That person is not in the tree.'; end if;
  if kind = 'parent' then
    select count(*) into n from parent_links where child_id = anchor and parent_links.kind = 'biological';
    if n >= 2 then raise exception 'Both parents are already recorded.'; end if;
  end if;
  if kind = 'sibling' and not exists (select 1 from parent_links where child_id = anchor) then
    raise exception 'Add their parents first, then add brothers and sisters to the parents.';
  end if;

  insert into persons (given_name, surname, birth_surname, gender, birth_year, is_living, death_date, sort_key)
  values (trim(add_relative.given_name), coalesce(trim(add_relative.surname), ''),
          coalesce(trim(add_relative.birth_surname), ''), coalesce(add_relative.gender, ''),
          add_relative.birth_year, add_relative.is_living,
          case when add_relative.is_living then null else add_relative.death_date end,
          case when add_relative.birth_year is null then null else add_relative.birth_year::text || '.500' end)
  returning id into new_id;

  if kind = 'parent' then
    insert into parent_links (child_id, parent_id) values (anchor, new_id);
    -- the anchor's other parent becomes this person's partner, if there is one and no partnership yet
    insert into partnerships (person_a, person_b)
      select new_id, pl.parent_id from parent_links pl
      where pl.child_id = anchor and pl.parent_id <> new_id
        and not exists (select 1 from partnerships pp where least(pp.person_a, pp.person_b) = least(new_id, pl.parent_id)
                                                        and greatest(pp.person_a, pp.person_b) = greatest(new_id, pl.parent_id))
      limit 1;
  elsif kind = 'child' then
    insert into parent_links (child_id, parent_id) values (new_id, anchor);
    if other_parent is not null and other_parent <> anchor then
      insert into parent_links (child_id, parent_id) values (new_id, other_parent);
    end if;
  elsif kind = 'spouse' then
    insert into partnerships (person_a, person_b) values (anchor, new_id);
  else -- sibling: same parents as the anchor
    insert into parent_links (child_id, parent_id, kind)
      select new_id, parent_id, parent_links.kind from parent_links where child_id = anchor;
  end if;
  return new_id;
end $$;
revoke all on function public.add_relative(text, text, text, text, text, text, int, boolean, text, text) from public, anon;
grant execute on function public.add_relative(text, text, text, text, text, text, int, boolean, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Birth order without birth dates
-- ---------------------------------------------------------------------------
with ranked as (
  select id, birth_year,
         row_number() over (partition by birth_year order by coalesce(sort_key, '99999999'), id) as n
  from persons where birth_year is not null
)
update persons p
   set sort_key = r.birth_year::text || '.' || lpad(r.n::text, 3, '0')
  from ranked r where r.id = p.id;
update persons set sort_key = null where birth_year is null;

-- sort_key may no longer carry a full date
alter table public.persons add constraint persons_sort_key_no_date check (sort_key is null or sort_key ~ '^[0-9]{4}\.[0-9]{3}$');
commit;

-- ===================================================== 0005_reminder_feed.sql
begin;
-- Birthday and remembrance reminders.
--
-- A small scheduled service (reminders/, a Cloudflare Worker) sends the family admin a
-- WhatsApp message on the 1st of each month and on each day with an occasion, ready to
-- forward to the family group. It reads only this one function, with the server key.
-- Nobody signed in to the website can call it.
--
-- Each row says whether the person's birth date is shared with the whole family
-- (birth_shared), so the message can mark the others with a lock: the admin asks
-- before forwarding those.

create or replace function public.reminder_feed()
returns table (
  id text,
  name text,
  given_name text,
  gender text,
  is_living boolean,
  birth_year int,
  birth_date text,        -- YYYYMMDD from profile_fields, if recorded
  birth_shared boolean,   -- visible to the whole family (family visibility and, if living, an active consent)
  death_date text,        -- YYYYMMDD, 00 for unknown parts
  janma_nakshatram text,  -- "Month|Star"
  shraddha_tithi text,    -- "Month|Tithi"
  parents text,           -- "Ramanathan & Kamala"
  partner text            -- current partner's given name
)
language sql stable security definer set search_path = public as $$
  select p.id,
         trim(p.given_name || ' ' || p.surname),
         p.given_name, p.gender, p.is_living, p.birth_year,
         bd.value,
         coalesce(bd.visibility = 'family' and (not p.is_living or has_consent(p.id)), false),
         p.death_date,
         js.value,
         st.value,
         (select string_agg(pp.given_name, ' & ' order by pp.gender desc, pp.given_name)
            from parent_links pl join persons pp on pp.id = pl.parent_id where pl.child_id = p.id),
         (select q.given_name from partnerships pt
            join persons q on q.id = case when pt.person_a = p.id then pt.person_b else pt.person_a end
           where (pt.person_a = p.id or pt.person_b = p.id) and pt.is_current limit 1)
    from persons p
    left join profile_fields bd on bd.person_id = p.id and bd.field = 'birth_date'
    left join profile_fields js on js.person_id = p.id and js.field = 'janma_nakshatram'
    left join profile_fields st on st.person_id = p.id and st.field = 'shraddha_tithi'
   where bd.value is not null or p.death_date is not null or js.value is not null or st.value is not null
$$;

revoke all on function public.reminder_feed() from public, anon, authenticated;
grant execute on function public.reminder_feed() to service_role;
comment on function public.reminder_feed() is
  'Server-only feed for the reminders worker (birthdays, remembrance days, Tamil birthdays, shraddhams).';
commit;

-- ===================================================== 0006_keep_one_admin.sql
begin;
-- The family must always have at least one active admin.
-- On 12 Nov 2026 the only admin switched their own role to member from the Admin page,
-- leaving nobody able to invite people or change the tree. This stops that happening:
-- demoting, suspending or removing the last active admin is refused.

create or replace function public.keep_one_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'active')
     and not exists (select 1 from members m where m.user_id <> old.user_id and m.role = 'admin' and m.status = 'active')
  then
    raise exception 'The family needs at least one admin. Make someone else an admin first.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists keep_one_admin on public.members;
create trigger keep_one_admin before update or delete on public.members
  for each row execute function public.keep_one_admin();
commit;

-- ===================================================== 0007_family_page_photos_updates.sql
begin;
-- Family page (story, banner, tradition roots), shared photos with tags, and the
-- notification bell. Family-specific values (the story, gothram etc.) are entered on the
-- website by an admin, never in this file.

-- ---------------------------------------------------------------------------
-- Family page: one row, readable by members, editable by admins
-- ---------------------------------------------------------------------------
create table public.family_info (
  id              boolean primary key default true check (id),
  about           text check (length(about) <= 8000),
  banner_path     text check (banner_path ~ '^family/[A-Za-z0-9-]+\.jpg$'),
  roots_person_id text references public.persons(id) on delete set null,  -- the couple the traditions come from
  gothram         text check (length(gothram) <= 80),
  sutram          text check (length(sutram) <= 80),
  vedam           text check (length(vedam) <= 80),
  kuladeivam      text check (length(kuladeivam) <= 200),
  updated_by      uuid,
  updated_at      timestamptz not null default now()
);
insert into public.family_info default values;
alter table public.family_info enable row level security;
revoke all on public.family_info from anon;
revoke insert, delete on public.family_info from authenticated;
create policy family_info_read  on public.family_info for select to authenticated using (is_member());
create policy family_info_admin on public.family_info for update to authenticated using (is_admin()) with check (is_admin());
create trigger family_info_stamp before update on public.family_info for each row execute function public.stamp_field();
create trigger audit_family_info after update on public.family_info for each row execute function public.audit();

-- ---------------------------------------------------------------------------
-- Photos: any member can share; tags of living people need their say
-- ---------------------------------------------------------------------------
create table public.photos (
  id          uuid primary key default gen_random_uuid(),
  path        text not null unique check (path ~ '^album/[A-Za-z0-9-]+\.jpg$'),
  caption     text check (length(caption) <= 500),
  taken_year  int check (taken_year between 1850 and 2200),
  uploaded_by uuid not null default auth.uid(),
  created_at  timestamptz not null default now()
);
create table public.photo_tags (
  photo_id   uuid not null references public.photos(id) on delete cascade,
  person_id  text not null references public.persons(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  tagged_by  uuid not null default auth.uid(),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (photo_id, person_id)
);
create index on public.photo_tags(person_id);

-- A photo someone pictured in it has declined is hidden from the family.
create function public.photo_declined(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from photo_tags where photo_id = pid and status = 'declined')
$$;
-- The viewer looks after someone tagged in the photo (so they can approve or decline it).
create function public.photo_tags_me(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from photo_tags where photo_id = pid and can_manage(person_id))
$$;
create function public.photo_uploader(pid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select uploaded_by from photos where id = pid
$$;
-- A tag names a person in a photo, so a living person's tag shows only while their
-- consent allows photos and tags.
create function public.tag_allowed(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select can_manage(p)
      or exists (select 1 from persons where id = p and not is_living)
      or exists (select 1 from consents where person_id = p and withdrawn_at is null and show_photo and allow_tags)
$$;

-- The person's current consent says no tags.
create function public.tags_refused(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from consents where person_id = p and withdrawn_at is null and not allow_tags)
$$;

alter table public.photos     enable row level security;
alter table public.photo_tags enable row level security;
revoke all on public.photos, public.photo_tags from anon;

create policy photos_read on public.photos for select to authenticated using (
  is_admin() or uploaded_by = auth.uid() or (is_member() and (not photo_declined(id) or photo_tags_me(id))));
create policy photos_insert on public.photos for insert to authenticated with check (is_member() and uploaded_by = auth.uid());
create policy photos_update on public.photos for update to authenticated
  using (uploaded_by = auth.uid() or is_admin()) with check (uploaded_by = auth.uid() or is_admin());
create policy photos_delete on public.photos for delete to authenticated using (uploaded_by = auth.uid() or is_admin());

create policy tags_read on public.photo_tags for select to authenticated using (
  is_member() and exists (select 1 from photos ph where ph.id = photo_id) and (
    (status = 'approved' and tag_allowed(person_id))
    or can_manage(person_id) or tagged_by = auth.uid() or photo_uploader(photo_id) = auth.uid() or is_admin()));
create policy tags_insert on public.photo_tags for insert to authenticated with check (
  is_member() and tagged_by = auth.uid() and exists (select 1 from photos ph where ph.id = photo_id)
  and (can_manage(person_id) or not tags_refused(person_id)));
create policy tags_decide on public.photo_tags for update to authenticated
  using (can_manage(person_id)) with check (can_manage(person_id));
create policy tags_delete on public.photo_tags for delete to authenticated using (
  tagged_by = auth.uid() or can_manage(person_id) or photo_uploader(photo_id) = auth.uid() or is_admin());

-- New tags: approved straight away when there is no one else to ask (you tagged yourself,
-- your child, someone who has passed away, or an admin tagged someone who hasn't joined).
-- Otherwise the person tagged is asked.
create function public.photo_tags_new() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := my_person_id();
begin
  new.tagged_by := auth.uid();
  new.created_at := now();
  if new.person_id = me
     or exists (select 1 from persons where id = new.person_id and not is_living)
     or (is_minor(new.person_id) and exists (select 1 from parent_links where child_id = new.person_id and parent_id = me))
     or (is_admin() and not exists (select 1 from members where person_id = new.person_id and status = 'active'))
  then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
  else new.status := 'pending'; new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end $$;
create trigger photo_tags_new before insert on public.photo_tags for each row execute function public.photo_tags_new();

-- Deciding a tag only changes its status.
create function public.photo_tags_guard() returns trigger
language plpgsql as $$
begin
  if new.photo_id is distinct from old.photo_id or new.person_id is distinct from old.person_id
     or new.tagged_by is distinct from old.tagged_by or new.created_at is distinct from old.created_at then
    raise exception 'Only the tag''s approval can be changed.';
  end if;
  new.decided_by := auth.uid();
  new.decided_at := now();
  return new;
end $$;
create trigger photo_tags_guard before update on public.photo_tags for each row execute function public.photo_tags_guard();

create function public.photos_stamp() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.uploaded_by := auth.uid(); new.created_at := now();
  else new.uploaded_by := old.uploaded_by; new.created_at := old.created_at; new.path := old.path; end if;
  return new;
end $$;
create trigger photos_stamp before insert or update on public.photos for each row execute function public.photos_stamp();

create trigger audit_photos     after insert or update or delete on public.photos     for each row execute function public.audit();
create trigger audit_photo_tags after insert or update or delete on public.photo_tags for each row execute function public.audit();

-- Storage: the banner lives in photos/family/, shared photos in photos/album/.
create policy family_banner_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = 'family' and public.is_member());
create policy family_banner_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = 'family' and public.is_admin());
create policy family_banner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = 'family' and public.is_admin());
create policy album_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = 'album'
         and exists (select 1 from public.photos p where p.path = name));   -- photos' own rules decide
create policy album_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = 'album' and public.is_member());
create policy album_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = 'album'
         and (owner_id = auth.uid()::text or public.is_admin()));

-- ---------------------------------------------------------------------------
-- Per-person settings: colour theme and when the bell was last opened
-- ---------------------------------------------------------------------------
create table public.member_prefs (
  user_id         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  theme           text not null default 'blue' check (theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus')),
  updates_seen_at timestamptz
);
alter table public.member_prefs enable row level security;
revoke all on public.member_prefs from anon;
create policy prefs_own on public.member_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member());
create trigger audit_member_prefs after insert or update or delete on public.member_prefs for each row execute function public.audit();

-- Who joined recently, for the bell. Only person and date, never the email.
create function public.recent_joins() returns table (person_id text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select person_id, created_at from members
  where status = 'active' and person_id is not null and is_member() and created_at > now() - interval '60 days'
$$;

revoke all on function public.photo_declined(uuid), public.photo_tags_me(uuid), public.photo_uploader(uuid),
  public.tag_allowed(text), public.tags_refused(text), public.recent_joins() from public, anon;
grant execute on function public.photo_declined(uuid), public.photo_tags_me(uuid), public.photo_uploader(uuid),
  public.tag_allowed(text), public.tags_refused(text), public.recent_joins() to authenticated;
grant select, insert, update, delete on public.photos, public.photo_tags, public.member_prefs to authenticated;
grant select, update on public.family_info to authenticated;
commit;

-- ===================================================== 0008_members_invite.sql
begin;
-- Any family member can invite a relative by email, within limits:
--  - always as a member (only admins can make admins);
--  - only for a living adult already in the tree who hasn't joined and has no open invitation;
--  - members see and cancel only the invitations they sent; admins see all;
--  - at most 25 open invitations per member.

create or replace function public.invitations_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.invited_by := auth.uid();
  new.created_at := now();
  new.accepted_at := null;
  if is_admin() then return new; end if;
  if not is_member() then raise exception 'Only family members can invite.'; end if;
  if new.role <> 'member' then raise exception 'Only a family admin can invite another admin.'; end if;
  if new.person_id is null then raise exception 'Choose who you are inviting from the family tree.'; end if;
  if not exists (select 1 from persons where id = new.person_id and is_living) then
    raise exception 'You can only invite living relatives.'; end if;
  if is_minor(new.person_id) then raise exception 'Children under 18 can''t be invited. Their parents look after their profile.'; end if;
  if exists (select 1 from members where person_id = new.person_id) then raise exception 'They have already joined.'; end if;
  if exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'Someone has already invited them.'; end if;
  if (select count(*) from invitations where invited_by = auth.uid() and accepted_at is null) >= 25 then
    raise exception 'You have 25 invitations waiting. Please wait for some to be accepted first.'; end if;
  return new;
end $$;
create trigger invitations_new before insert on public.invitations for each row execute function public.invitations_new();

-- (invites_admin from 0001 still lets admins do everything)
create policy invites_read   on public.invitations for select to authenticated using (is_member() and invited_by = auth.uid());
create policy invites_insert on public.invitations for insert to authenticated with check (is_member() and role = 'member');
create policy invites_cancel on public.invitations for delete to authenticated
  using (is_member() and invited_by = auth.uid() and accepted_at is null);

-- Who already has an invitation waiting (person only, never the email), so nobody is invited twice.
create function public.invited_people() returns setof text
language sql stable security definer set search_path = public as $$
  select person_id from invitations where accepted_at is null and person_id is not null and is_member()
$$;
revoke all on function public.invited_people() from public, anon;
grant execute on function public.invited_people() to authenticated;
commit;

-- ===================================================== 0009_conversations.sql
begin;
-- Talk: conversation threads, replies and reactions. Everything here is visible to every
-- family member (and nobody else). Who wrote what is stamped by the server.

create table public.threads (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(btrim(title)) between 3 and 140),
  body             text not null check (length(body) between 1 and 10000),
  category         text not null default 'general'
                   check (category in ('traditions', 'recipes', 'festivals', 'calendar', 'news', 'general')),
  author           uuid not null default auth.uid(),
  author_person    text references public.persons(id) on delete set null,
  pinned           boolean not null default false,
  locked           boolean not null default false,
  reply_count      int not null default 0,
  created_at       timestamptz not null default now(),
  edited_at        timestamptz,
  last_activity_at timestamptz not null default now()
);
create index on public.threads(last_activity_at desc);

create table public.thread_posts (
  id            uuid primary key default gen_random_uuid(),
  thread_id     uuid not null references public.threads(id) on delete cascade,
  reply_to      uuid references public.thread_posts(id) on delete set null,
  body          text not null check (length(body) between 1 and 5000),
  author        uuid not null default auth.uid(),
  author_person text references public.persons(id) on delete set null,
  created_at    timestamptz not null default now(),
  edited_at     timestamptz
);
create index on public.thread_posts(thread_id, created_at);
create index on public.thread_posts(created_at desc);

create table public.reactions (
  target_id   uuid not null,   -- a thread or a reply
  target_kind text not null check (target_kind in ('thread', 'post')),
  thread_id   uuid not null references public.threads(id) on delete cascade,
  emoji       text not null check (emoji in ('👍', '❤️', '🙏', '😂', '😮', '👏')),
  user_id     uuid not null default auth.uid(),
  person_id   text references public.persons(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (target_id, user_id, emoji)
);
create index on public.reactions(thread_id);

-- who wrote it, when, and what only admins may change
create function public.threads_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.author := auth.uid(); new.author_person := my_person_id(); new.created_at := now();
    new.last_activity_at := now(); new.edited_at := null; new.reply_count := 0;
    if not is_admin() then new.pinned := false; new.locked := false; end if;
  else
    new.author := old.author; new.author_person := old.author_person; new.created_at := old.created_at;
    if current_setting('talk.internal', true) is distinct from 'on' then
      new.reply_count := old.reply_count; new.last_activity_at := old.last_activity_at;
      if not is_admin() then new.pinned := old.pinned; new.locked := old.locked; end if;
      if new.title is distinct from old.title or new.body is distinct from old.body or new.category is distinct from old.category then
        new.edited_at := now();
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger threads_stamp before insert or update on public.threads for each row execute function public.threads_stamp();

create function public.posts_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from threads where id = new.thread_id and locked) and not is_admin() then
      raise exception 'This conversation is closed for replies.';
    end if;
    if new.reply_to is not null and not exists (select 1 from thread_posts where id = new.reply_to and thread_id = new.thread_id) then
      new.reply_to := null;
    end if;
    new.author := auth.uid(); new.author_person := my_person_id(); new.created_at := now(); new.edited_at := null;
  else
    new.author := old.author; new.author_person := old.author_person; new.created_at := old.created_at;
    new.thread_id := old.thread_id; new.reply_to := old.reply_to;
    if new.body is distinct from old.body then new.edited_at := now(); end if;
  end if;
  return new;
end $$;
create trigger posts_stamp before insert or update on public.thread_posts for each row execute function public.posts_stamp();

-- keep the reply count and "last activity" up to date
create function public.posts_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare t uuid := coalesce(new.thread_id, old.thread_id);
begin
  perform set_config('talk.internal', 'on', true);
  update threads set reply_count = (select count(*) from thread_posts where thread_id = t),
    last_activity_at = case when tg_op = 'INSERT' then now() else last_activity_at end
  where id = t;
  perform set_config('talk.internal', 'off', true);
  if tg_op = 'DELETE' then delete from reactions where target_id = old.id; end if;  -- reactions go with the reply
  return null;
end $$;
create trigger posts_count after insert or delete on public.thread_posts for each row execute function public.posts_count();

create function public.reactions_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid(); new.person_id := my_person_id(); new.created_at := now();
  if new.target_kind = 'thread' then
    if not exists (select 1 from threads where id = new.target_id) then raise exception 'That conversation no longer exists.'; end if;
    new.thread_id := new.target_id;
  else
    select thread_id into new.thread_id from thread_posts where id = new.target_id;
    if new.thread_id is null then raise exception 'That reply no longer exists.'; end if;
  end if;
  return new;
end $$;
create trigger reactions_stamp before insert on public.reactions for each row execute function public.reactions_stamp();

alter table public.threads      enable row level security;
alter table public.thread_posts enable row level security;
alter table public.reactions    enable row level security;
revoke all on public.threads, public.thread_posts, public.reactions from anon;

create policy threads_read   on public.threads for select to authenticated using (is_member());
create policy threads_insert on public.threads for insert to authenticated with check (is_member());
create policy threads_update on public.threads for update to authenticated
  using (is_member() and (author = auth.uid() or is_admin())) with check (is_member());
create policy threads_delete on public.threads for delete to authenticated using (is_member() and (author = auth.uid() or is_admin()));

create policy posts_read   on public.thread_posts for select to authenticated using (is_member());
create policy posts_insert on public.thread_posts for insert to authenticated with check (is_member());
create policy posts_update on public.thread_posts for update to authenticated
  using (is_member() and author = auth.uid()) with check (is_member());
create policy posts_delete on public.thread_posts for delete to authenticated using (is_member() and (author = auth.uid() or is_admin()));

create policy reactions_read   on public.reactions for select to authenticated using (is_member());
create policy reactions_insert on public.reactions for insert to authenticated with check (is_member());
create policy reactions_delete on public.reactions for delete to authenticated using (user_id = auth.uid());

create trigger audit_threads      after insert or update or delete on public.threads      for each row execute function public.audit();
create trigger audit_thread_posts after insert or update or delete on public.thread_posts for each row execute function public.audit();
create trigger audit_reactions    after insert or delete on public.reactions for each row execute function public.audit();

grant select, insert, update, delete on public.threads, public.thread_posts to authenticated;
grant select, insert, delete on public.reactions to authenticated;
commit;

-- ===================================================== 0010_wedding_dates.sql
begin;
-- Wedding dates for the family calendar. The tree stays admin-only, but either partner
-- (or whoever looks after their profile) may record when and where they married.
create function public.set_wedding(a text, b text, wedding_date text, wedding_place text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member() or not (can_manage(a) or can_manage(b)) then
    raise exception 'Only the couple (or someone who looks after their profile) can set their wedding date.';
  end if;
  if wedding_date is not null and wedding_date !~ '^[0-9]{4}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' then
    raise exception 'Please give the wedding date as a full date.';
  end if;
  update partnerships set start_date = wedding_date, place = nullif(btrim(left(wedding_place, 120)), '')
  where least(person_a, person_b) = least(a, b) and greatest(person_a, person_b) = greatest(a, b) and kind = 'married';
  if not found then raise exception 'They aren’t recorded as married in the tree. Ask an admin to add the marriage first.'; end if;
end $$;
revoke all on function public.set_wedding(text, text, text, text) from public, anon;
grant execute on function public.set_wedding(text, text, text, text) to authenticated;
commit;

-- ===================================================== 0011_welcome_emails.sql
begin;
-- Welcome emails.
--
-- When someone joins (their login is linked to their person in the tree), they are queued
-- here. The reminders Worker (reminders/, server key) checks the queue every few minutes,
-- sends a welcome email from the family email address and marks it sent.
--
-- Nobody signed in to the website can read the queue or call these functions: they return
-- email addresses, which members never see (invariant 15).

create table public.welcome_emails (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  queued_at timestamptz not null default now(),
  sent_at   timestamptz
);
alter table public.welcome_emails enable row level security;
revoke all on public.welcome_emails from anon, authenticated;
-- no policies: only the server key (and these security definer functions) touch it
create trigger audit_welcome_emails after insert or update or delete on public.welcome_emails
  for each row execute function public.audit();

-- Queue a welcome when a member is first linked to a person (on joining, or when an admin links them later).
create function public.queue_welcome() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.person_id is not null and new.status = 'active'
     and (tg_op = 'INSERT' or old.person_id is null) then
    insert into welcome_emails(user_id) values (new.user_id) on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.queue_welcome() from public, anon, authenticated;
create trigger members_queue_welcome after insert or update of person_id on public.members
  for each row execute function public.queue_welcome();

-- What the Worker needs for each unsent welcome (queued in the last 14 days; older ones are skipped).
create function public.welcome_due()
returns table (user_id uuid, email text, given_name text, invited_by_name text, admins text, people int)
language sql stable security definer set search_path = public as $$
  select w.user_id, u.email::text, p.given_name,
         (select trim(ip.given_name || ' ' || ip.surname) from members im join persons ip on ip.id = im.person_id
           where im.user_id = m.invited_by),
         (select string_agg(trim(ap.given_name || ' ' || ap.surname), ', ' order by ap.given_name)
            from members am join persons ap on ap.id = am.person_id
           where am.role = 'admin' and am.status = 'active'),
         (select count(*)::int from persons)
    from welcome_emails w
    join auth.users u on u.id = w.user_id
    join members m on m.user_id = w.user_id and m.status = 'active'
    join persons p on p.id = m.person_id
   where w.sent_at is null and w.queued_at > now() - interval '14 days' and u.email is not null
   order by w.queued_at
   limit 20
$$;

create function public.welcome_sent(uid uuid) returns void
language sql security definer set search_path = public as $$
  update welcome_emails set sent_at = now() where user_id = uid and sent_at is null
$$;

revoke all on function public.welcome_due(), public.welcome_sent(uuid) from public, anon, authenticated;
grant execute on function public.welcome_due(), public.welcome_sent(uuid) to service_role;
commit;

-- ===================================================== 0012_steward_role.sql
begin;
-- A third role between member and admin. (Its own migration: a new enum value must be
-- committed before functions can use it.)
alter type public.member_role add value if not exists 'steward';
commit;

-- ===================================================== 0013_roles_and_join_requests.sql
begin;
-- Roles and joining by request.
--
--  member   edits their own profile, and close family who haven't joined yet (or have passed away)
--  steward  edits anyone who hasn't joined yet (or has passed away), adds and corrects people and
--           relationships in the tree, and approves requests to join
--  admin    everything, plus roles, settings and removing people from the tree
--
-- Once someone has joined, their details are theirs: only they (and admins, and a parent while
-- they're under 18) edit them. Giving or withdrawing consent stays with the person themselves,
-- their guardian or an admin (can_consent), so what others edit stays hidden from the wider
-- family until the person agrees.

create function public.is_steward() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and status = 'active' and role in ('steward', 'admin'))
$$;

create function public.has_joined(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where person_id = p and status = 'active')
$$;

-- The old can_manage: themselves, a parent of a minor, a child of someone who has passed away,
-- a named guardian, an admin. These people may also give or withdraw consent.
create function public.can_consent(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or (
    is_member() and (
      my_person_id() = p
      or (is_minor(p) and exists (select 1 from parent_links where child_id = p and parent_id = my_person_id()))
      or (exists (select 1 from persons where id = p and not is_living)
          and exists (select 1 from parent_links where parent_id = p and child_id = my_person_id()))
      or exists (select 1 from managers where person_id = p and manager_person_id = my_person_id())
    )
  )
$$;

-- Who may edit a person's details (and see what has been recorded for them).
create or replace function public.can_manage(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select can_consent(p) or (
    is_member() and p is not null and not has_joined(p)
    and exists (select 1 from persons where id = p)
    and (is_steward() or is_close(my_person_id(), p))
  )
$$;

revoke all on function public.is_steward(), public.has_joined(text), public.can_consent(text) from public, anon;
grant execute on function public.is_steward(), public.has_joined(text), public.can_consent(text) to authenticated;

-- Consent stays with the person, their guardian, or an admin.
alter policy consents_read on public.consents using (can_consent(person_id));
alter policy consents_insert on public.consents with check (can_consent(person_id) and given_by = auth.uid() and withdrawn_at is null);
alter policy consents_withdraw on public.consents using (can_consent(person_id)) with check (can_consent(person_id));

-- The tree: stewards add and correct; only admins remove.
alter policy persons_admin on public.persons using (is_steward()) with check (is_steward());
alter policy links_admin on public.parent_links using (is_steward()) with check (is_steward());
alter policy partners_admin on public.partnerships using (is_steward()) with check (is_steward());

create function public.tree_delete_admin_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() then
    raise exception 'Only a family admin can remove people or relationships from the tree.';
  end if;
  return old;
end $$;
revoke all on function public.tree_delete_admin_only() from public, anon, authenticated;
create trigger persons_delete_admin before delete on public.persons for each row execute function public.tree_delete_admin_only();
create trigger links_delete_admin before delete on public.parent_links for each row execute function public.tree_delete_admin_only();
create trigger partners_delete_admin before delete on public.partnerships for each row execute function public.tree_delete_admin_only();

-- Adding relatives: stewards too.
create or replace function public.add_relative(
  anchor text,          -- the person the new relative is added to
  kind text,            -- 'parent' | 'child' | 'spouse' | 'sibling'
  given_name text,
  surname text default '',
  birth_surname text default '',
  gender text default '',
  birth_year int default null,
  is_living boolean default true,
  death_date text default null,
  other_parent text default null  -- for 'child': the anchor's partner, if they are the other parent
) returns text
language plpgsql security invoker set search_path = public as $$
declare
  new_id text;
  n int;
begin
  if not is_steward() then raise exception 'Only a family steward or admin can add people to the tree.'; end if;
  if kind not in ('parent', 'child', 'spouse', 'sibling') then raise exception 'Unknown relationship: %', kind; end if;
  if not exists (select 1 from persons where id = anchor) then raise exception 'That person is not in the tree.'; end if;
  if kind = 'parent' then
    select count(*) into n from parent_links where child_id = anchor and parent_links.kind = 'biological';
    if n >= 2 then raise exception 'Both parents are already recorded.'; end if;
  end if;
  if kind = 'sibling' and not exists (select 1 from parent_links where child_id = anchor) then
    raise exception 'Add their parents first, then add brothers and sisters to the parents.';
  end if;

  insert into persons (given_name, surname, birth_surname, gender, birth_year, is_living, death_date, sort_key)
  values (trim(add_relative.given_name), coalesce(trim(add_relative.surname), ''),
          coalesce(trim(add_relative.birth_surname), ''), coalesce(add_relative.gender, ''),
          add_relative.birth_year, add_relative.is_living,
          case when add_relative.is_living then null else add_relative.death_date end,
          case when add_relative.birth_year is null then null else add_relative.birth_year::text || '.500' end)
  returning id into new_id;

  if kind = 'parent' then
    insert into parent_links (child_id, parent_id) values (anchor, new_id);
    -- the anchor's other parent becomes this person's partner, if there is one and no partnership yet
    insert into partnerships (person_a, person_b)
      select new_id, pl.parent_id from parent_links pl
      where pl.child_id = anchor and pl.parent_id <> new_id
        and not exists (select 1 from partnerships pp where least(pp.person_a, pp.person_b) = least(new_id, pl.parent_id)
                                                        and greatest(pp.person_a, pp.person_b) = greatest(new_id, pl.parent_id))
      limit 1;
  elsif kind = 'child' then
    insert into parent_links (child_id, parent_id) values (new_id, anchor);
    if other_parent is not null and other_parent <> anchor then
      insert into parent_links (child_id, parent_id) values (new_id, other_parent);
    end if;
  elsif kind = 'spouse' then
    insert into partnerships (person_a, person_b) values (anchor, new_id);
  else -- sibling: same parents as the anchor
    insert into parent_links (child_id, parent_id, kind)
      select new_id, parent_id, parent_links.kind from parent_links where child_id = anchor;
  end if;
  return new_id;
end $$;

-- ---------------------------------------------------------------------------
-- Requests to join
-- ---------------------------------------------------------------------------
-- Anyone who signs in without an invitation can ask to join. They see nothing of the family,
-- only their own request. A steward or admin matches them to their place in the tree and
-- approves (which links their account) or declines. The phone number is deleted once decided.

create type public.request_status as enum ('pending', 'approved', 'declined');

create table public.join_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  email        text not null default '',
  full_name    text not null check (length(trim(full_name)) between 2 and 120),
  father_name  text not null default '' check (length(father_name) <= 120),
  mother_name  text not null default '' check (length(mother_name) <= 120),
  spouse_name  text not null default '' check (length(spouse_name) <= 120),
  city         text not null default '' check (length(city) <= 80),
  phone        text check (phone is null or length(phone) <= 30),
  note         text not null default '' check (length(note) <= 500),
  status       public.request_status not null default 'pending',
  person_id    text references public.persons(id) on delete set null,
  decided_by   uuid,
  decided_at   timestamptz,
  decline_note text,
  notified_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index join_requests_one_open on public.join_requests(user_id) where status = 'pending';
alter table public.join_requests enable row level security;
revoke all on public.join_requests from anon;
revoke update, delete on public.join_requests from authenticated;
grant select, insert on public.join_requests to authenticated;

create function public.join_requests_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if is_member() then raise exception 'You''re already a member of the family website.'; end if;
  if (select count(*) from join_requests where user_id = auth.uid()) >= 5 then
    raise exception 'You''ve sent several requests already. Please contact the family admin.'; end if;
  new.user_id := auth.uid();
  new.email := coalesce((select lower(email) from auth.users where id = auth.uid()), '');
  new.full_name := trim(new.full_name);
  new.father_name := trim(coalesce(new.father_name, ''));
  new.mother_name := trim(coalesce(new.mother_name, ''));
  new.spouse_name := trim(coalesce(new.spouse_name, ''));
  new.city := trim(coalesce(new.city, ''));
  new.phone := nullif(trim(coalesce(new.phone, '')), '');
  new.note := trim(coalesce(new.note, ''));
  new.status := 'pending';
  new.person_id := null; new.decided_by := null; new.decided_at := null; new.decline_note := null; new.notified_at := null;
  new.created_at := now();
  return new;
end $$;
revoke all on function public.join_requests_new() from public, anon, authenticated;
create trigger join_requests_new before insert on public.join_requests for each row execute function public.join_requests_new();

create policy jr_read   on public.join_requests for select to authenticated using (user_id = auth.uid() or is_steward());
create policy jr_insert on public.join_requests for insert to authenticated with check (user_id = auth.uid());
-- no update or delete policies: decisions go through approve_join() / decline_join()
create trigger audit_join_requests after insert or update or delete on public.join_requests for each row execute function public.audit();

create function public.approve_join(req uuid, person text) returns void
language plpgsql security definer set search_path = public as $$
declare r join_requests%rowtype;
begin
  if not is_steward() then raise exception 'Only a family steward or admin can approve requests.'; end if;
  select * into r from join_requests where id = req for update;
  if not found or r.status <> 'pending' then raise exception 'This request has already been handled.'; end if;
  if not exists (select 1 from persons where id = person and is_living) then raise exception 'Choose a living relative from the tree.'; end if;
  if is_minor(person) then raise exception 'Children under 18 can''t have their own account. Their parents look after their profile.'; end if;
  if exists (select 1 from members where person_id = person) then raise exception 'Someone has already joined as this person.'; end if;
  if exists (select 1 from members where user_id = r.user_id) then raise exception 'They have already joined.'; end if;
  if r.email = '' then raise exception 'This request has no email address.'; end if;
  delete from invitations where accepted_at is null and (person_id = person or email = r.email);
  insert into invitations (email, person_id, role) values (r.email, person, 'member');
  perform accept_invitation(r.user_id, r.email);
  update join_requests set status = 'approved', person_id = person, decided_by = auth.uid(), decided_at = now(), phone = null where id = req;
end $$;

create function public.decline_join(req uuid, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_steward() then raise exception 'Only a family steward or admin can decline requests.'; end if;
  update join_requests set status = 'declined', decline_note = left(nullif(trim(coalesce(decline_join.note, '')), ''), 300),
         decided_by = auth.uid(), decided_at = now(), phone = null
   where id = req and status = 'pending';
  if not found then raise exception 'This request has already been handled.'; end if;
end $$;

revoke all on function public.approve_join(uuid, text), public.decline_join(uuid, text) from public, anon;
grant execute on function public.approve_join(uuid, text), public.decline_join(uuid, text) to authenticated;

-- For the reminders Worker (server key): new requests to tell the stewards and admins about.
create function public.join_requests_due()
returns table (id uuid, full_name text, father_name text, mother_name text, spouse_name text, city text, note text, approvers text)
language sql stable security definer set search_path = public as $$
  select r.id, r.full_name, r.father_name, r.mother_name, r.spouse_name, r.city, r.note,
         (select string_agg(distinct lower(u.email), ',') from members m join auth.users u on u.id = m.user_id
           where m.status = 'active' and m.role in ('admin', 'steward') and u.email is not null)
    from join_requests r
   where r.status = 'pending' and r.notified_at is null and r.created_at > now() - interval '30 days'
   order by r.created_at limit 20
$$;
create function public.join_request_notified(rid uuid) returns void
language sql security definer set search_path = public as $$
  update join_requests set notified_at = now() where id = rid and notified_at is null
$$;
revoke all on function public.join_requests_due(), public.join_request_notified(uuid) from public, anon, authenticated;
grant execute on function public.join_requests_due(), public.join_request_notified(uuid) to service_role;
commit;

-- ===================================================== 0014_delete_person.sql
begin;
-- 0014: admins remove a person from the tree.
-- Deletes the person and, through the existing cascades, their parent links, partnerships, details,
-- consents, manager links, photo tags and open invitations. Everything is written to audit_log by the
-- existing triggers. Only admins (tree_delete_admin_only from 0013 still applies underneath).
-- Refused for someone who has joined (their login would be left without a place; suspend them instead)
-- and for the admin's own profile. Returns the storage paths of their profile photos so the app can
-- remove the files too.

create function public.delete_person(person text) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  paths text[];
  who text;
begin
  if not is_admin() then
    raise exception 'Only a family admin can remove people from the tree.';
  end if;
  select trim(given_name || ' ' || coalesce(surname, '')) into who from persons where id = person;
  if who is null then
    raise exception 'This person is no longer in the tree.';
  end if;
  if exists (select 1 from members m where m.person_id = person and m.user_id = auth.uid()) then
    raise exception 'You can’t remove your own profile.';
  end if;
  if exists (select 1 from members m where m.person_id = person) then
    raise exception '% has joined the site, so they can’t be removed from the tree. To stop their access, suspend their account in Admin → Members & roles.', who;
  end if;
  select coalesce(array_agg(value), '{}') into paths
    from profile_fields where person_id = person and field = 'photo' and value like person || '/%';
  delete from persons where id = person;
  return paths;
end $$;
revoke all on function public.delete_person(text) from public, anon;
grant execute on function public.delete_person(text) to authenticated;
commit;

-- ===================================================== 0015_change_logs.sql
begin;
-- 0015: who decided each join request, and a per-profile change log every member can read.

-- ---------------------------------------------------------------------------
-- 1. Join requests: stamp the deciding steward/admin's place in the tree, so everyone who reviews
--    requests sees "Approved by <name>" (decided_by is an account id; stewards can't read members).
-- ---------------------------------------------------------------------------
alter table public.join_requests add column decided_by_person text references public.persons(id) on delete set null;

create function public.join_requests_stamp_decider() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.decided_by is distinct from old.decided_by then
    new.decided_by_person := (select person_id from members where user_id = new.decided_by);
  end if;
  return new;
end $$;
revoke all on function public.join_requests_stamp_decider() from public, anon, authenticated;
create trigger join_requests_stamp_decider before update on public.join_requests
  for each row execute function public.join_requests_stamp_decider();

update public.join_requests r set decided_by_person = m.person_id
  from public.members m where m.user_id = r.decided_by and r.decided_by_person is null;

-- ---------------------------------------------------------------------------
-- 2. profile_log(person): the history of one person's page, for any member.
--    Built from audit_log (still admin-only to read directly). A value is returned only if the viewer
--    could see that version of the detail today (can_see on its visibility; photos never as values).
--    A detail the viewer can't see appears as a change with no field name and no value.
--    Wedding dates and consent appear without values. Who made it: their place in the tree, never an email.
-- ---------------------------------------------------------------------------
create function public.profile_log(person text)
returns table (at timestamptz, action text, kind text, field text, old_value text, new_value text, other text, by_person text, by_role text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_member() then
    raise exception 'Only family members can see change logs.';
  end if;
  return query
  with raw as (
    select a.at, a.action, a.table_name, a.before, a.after, a.actor
    from audit_log a
    where (a.table_name = 'profile_fields' and a.record_key like person || '/%')
       or (a.table_name = 'persons' and a.record_key = person)
       or (a.table_name = 'parent_links' and (coalesce(a.after, a.before)->>'child_id' = person or coalesce(a.after, a.before)->>'parent_id' = person))
       or (a.table_name = 'partnerships' and (coalesce(a.after, a.before)->>'person_a' = person or coalesce(a.after, a.before)->>'person_b' = person))
       or (a.table_name = 'consents' and a.record_key = person)
       or (a.table_name = 'members' and a.record_key = person and a.action = 'insert')
    order by a.at desc, a.id desc
    limit 300
  ), rows as (
    -- details
    select r.at, r.action, 'detail'::text as kind, f.field,
           f.ob, f.nb, null::text as other, r.actor
    from raw r,
    lateral (select coalesce(r.after, r.before)->>'field' as field,
                    case when r.before is not null and (r.before->>'field') <> 'photo'
                              and can_see(person, (r.before->>'visibility')::visibility) then r.before->>'value' end as ob,
                    case when r.after is not null and (r.after->>'field') <> 'photo'
                              and can_see(person, (r.after->>'visibility')::visibility) then r.after->>'value' end as nb,
                    (r.before is null or can_see(person, (r.before->>'visibility')::visibility))
                    and (r.after is null or can_see(person, (r.after->>'visibility')::visibility)) as seen) f
    where r.table_name = 'profile_fields' and f.seen
      and not (r.action = 'update' and r.before->>'value' = r.after->>'value' and r.before->>'visibility' = r.after->>'visibility')
    union all
    -- visibility changes (value unchanged)
    select r.at, 'update', 'visibility', r.after->>'field', r.before->>'visibility', r.after->>'visibility', null, r.actor
    from raw r
    where r.table_name = 'profile_fields' and r.action = 'update'
      and r.before->>'value' = r.after->>'value' and r.before->>'visibility' <> r.after->>'visibility'
      and can_see(person, (r.before->>'visibility')::visibility) and can_see(person, (r.after->>'visibility')::visibility)
    union all
    -- details the viewer can't see
    select r.at, r.action, 'hidden', null, null, null, null, r.actor
    from raw r
    where r.table_name = 'profile_fields'
      and not ((r.before is null or can_see(person, (r.before->>'visibility')::visibility))
           and (r.after is null or can_see(person, (r.after->>'visibility')::visibility)))
    union all
    -- tree details (names, birth year, passing): visible to every member already
    select r.at, r.action, 'tree', k.key,
           case when r.before is not null then r.before->>k.key end,
           case when r.after is not null then r.after->>k.key end, null, r.actor
    from raw r,
    lateral (select unnest(array['given_name','surname','birth_surname','gender','birth_year','is_living','death_date','death_place']) as key) k
    where r.table_name = 'persons'
      and (r.action <> 'update' or (r.before->>k.key) is distinct from (r.after->>k.key))
      and (r.action = 'update' or k.key = 'given_name')
    union all
    -- relationships
    select r.at, r.action,
           case when coalesce(r.after, r.before)->>'child_id' = person then 'parent' else 'child' end, null, null, null,
           case when coalesce(r.after, r.before)->>'child_id' = person then coalesce(r.after, r.before)->>'parent_id'
                else coalesce(r.after, r.before)->>'child_id' end, r.actor
    from raw r where r.table_name = 'parent_links'
    union all
    select r.at, r.action,
           case when r.action = 'update' then 'wedding' else 'spouse' end, null, null, null,
           case when coalesce(r.after, r.before)->>'person_a' = person then coalesce(r.after, r.before)->>'person_b'
                else coalesce(r.after, r.before)->>'person_a' end, r.actor
    from raw r where r.table_name = 'partnerships'
      and (r.action <> 'update' or (r.before->>'start_date') is distinct from (r.after->>'start_date')
           or (r.before->>'place') is distinct from (r.after->>'place') or (r.before->>'kind') is distinct from (r.after->>'kind'))
    union all
    -- consent and joining (no details)
    select r.at, r.action, case when r.action = 'insert' then 'consent' else 'withdrawn' end, null, null, null, null, r.actor
    from raw r where r.table_name = 'consents'
      and (r.action = 'insert' or (r.before->>'withdrawn_at' is null and r.after->>'withdrawn_at' is not null))
    union all
    select r.at, 'insert', 'joined', null, null, null, null, r.actor
    from raw r where r.table_name = 'members'
  )
  select x.at, x.action, x.kind, x.field, x.ob, x.nb, x.other, m.person_id, m.role::text
  from rows x left join members m on m.user_id = x.actor
  order by x.at desc;
end $$;
revoke all on function public.profile_log(text) from public, anon;
grant execute on function public.profile_log(text) to authenticated;
commit;

-- ===================================================== 0016_hero_photos.sql
begin;
-- 0016: several family photos for the Family page hero (a moving slideshow), each with an optional caption.
-- Safe to run more than once.
-- Files stay in the private photos bucket under family/ (members read, admins write: 0007 storage policies).

alter table public.family_info add column if not exists hero_photos jsonb not null default '[]'::jsonb;

create or replace function public.valid_hero_photos(v jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(v) = 'array'
     and jsonb_array_length(v) <= 12
     and not exists (
       select 1 from jsonb_array_elements(v) e
       where jsonb_typeof(e) <> 'object'
          or coalesce(e->>'path', '') !~ '^family/[A-Za-z0-9-]+\.jpg$'
          or length(coalesce(e->>'caption', '')) > 120
          or exists (select 1 from jsonb_object_keys(e) k where k not in ('path', 'caption'))
     )
$$;
alter table public.family_info drop constraint if exists family_info_hero_photos_check;
alter table public.family_info add constraint family_info_hero_photos_check check (public.valid_hero_photos(hero_photos));

-- the existing single banner becomes the first slide
update public.family_info set hero_photos = jsonb_build_array(jsonb_build_object('path', banner_path))
  where banner_path is not null and hero_photos = '[]'::jsonb;
commit;

-- ===================================================== 0017_mentions.sql
begin;
-- 0017: @-mentions in Talk, and an email when someone mentions you.
-- A mention is written in the text as @[Name](person:ID). The database works out who is mentioned
-- from the text itself (generated columns), so nobody can claim a mention that isn't in the post.
-- The bell is still built from posts the viewer can already read (invariant 14).
-- Emails go through a server-key-only queue (like the welcome queue): it holds email addresses.

create function public.mention_ids(body text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct m[1]), '{}')
    from (select regexp_matches(coalesce(body, ''), '@\[[^\]\n]{1,80}\]\(person:([A-Za-z0-9]{1,20})\)', 'g') as m limit 30) x
$$;

alter table public.threads add column mentions text[] generated always as (public.mention_ids(body)) stored;
alter table public.thread_posts add column mentions text[] generated always as (public.mention_ids(body)) stored;
create index threads_mentions_idx on public.threads using gin (mentions);
create index thread_posts_mentions_idx on public.thread_posts using gin (mentions);

-- per-member choice; on by default
alter table public.member_prefs add column email_mentions boolean not null default true;

-- ---------------------------------------------------------------------------
-- the email queue (server key only)
-- ---------------------------------------------------------------------------
create table public.mention_emails (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  person_id  text not null,
  by_person  text,
  thread_id  uuid not null references public.threads(id) on delete cascade,
  post_id    uuid references public.thread_posts(id) on delete cascade,
  queued_at  timestamptz not null default now(),
  sent_at    timestamptz,
  unique (user_id, thread_id, post_id)
);
alter table public.mention_emails enable row level security;
revoke all on public.mention_emails from public, anon, authenticated;
revoke all on sequence public.mention_emails_id_seq from public, anon, authenticated;

-- queue one email per newly mentioned person who has joined, isn't the author and hasn't turned them off
create function public.queue_mention_emails() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  added text[];
  r jsonb := to_jsonb(new);
  tid uuid := case when tg_table_name = 'threads' then new.id else (r->>'thread_id')::uuid end;
  pid uuid := case when tg_table_name = 'threads' then null else new.id end;
begin
  added := array(select unnest(new.mentions) except
                 select unnest(case when tg_op = 'UPDATE' then old.mentions else '{}'::text[] end));
  if coalesce(array_length(added, 1), 0) = 0 then return new; end if;
  insert into mention_emails (user_id, person_id, by_person, thread_id, post_id)
  select m.user_id, m.person_id, new.author_person, tid, pid
    from members m
    left join member_prefs mp on mp.user_id = m.user_id
   where m.person_id = any(added) and m.status = 'active'
     and m.user_id <> new.author
     and coalesce(mp.email_mentions, true)
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.queue_mention_emails() from public, anon, authenticated;
create trigger threads_mention_emails after insert or update of body on public.threads
  for each row execute function public.queue_mention_emails();
create trigger thread_posts_mention_emails after insert or update of body on public.thread_posts
  for each row execute function public.queue_mention_emails();

-- what the Worker sends: one row per pending mention, newest first, only while the reader may still see it
create function public.mentions_due()
returns table (id bigint, user_id uuid, email text, given_name text, by_name text, thread_id uuid, post_id uuid, title text, body text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select q.id, q.user_id, u.email::text, p.given_name,
         (select trim(bp.given_name || ' ' || coalesce(bp.surname, '')) from persons bp where bp.id = q.by_person),
         q.thread_id, q.post_id, t.title,
         coalesce(tp.body, t.body), q.queued_at
    from mention_emails q
    join auth.users u on u.id = q.user_id
    join members m on m.user_id = q.user_id and m.status = 'active'
    join persons p on p.id = m.person_id
    join threads t on t.id = q.thread_id
    left join thread_posts tp on tp.id = q.post_id
    left join member_prefs mp on mp.user_id = q.user_id
   where q.sent_at is null and q.queued_at > now() - interval '3 days' and u.email is not null
     and coalesce(mp.email_mentions, true)
     and (q.post_id is null or tp.id is not null)
   order by q.user_id, q.queued_at
   limit 100
$$;

create function public.mentions_sent(ids bigint[]) returns void
language sql security definer set search_path = public as $$
  update mention_emails set sent_at = now() where id = any(ids) and sent_at is null
$$;
revoke all on function public.mentions_due(), public.mentions_sent(bigint[]) from public, anon, authenticated;
grant execute on function public.mentions_due(), public.mentions_sent(bigint[]) to service_role;
commit;

-- ===================================================== 0018_presence_and_chat.sql
begin;
-- 0018: who's online, and private one-to-one chat between members.
--
-- Presence: the site sends a heartbeat about every 45 seconds while it is open in front of you.
-- "Online" = a heartbeat in the last 2 minutes. Only members see it, and anyone can hide theirs
-- (member_prefs.show_online): then they show as neither online nor "last active".
--
-- Chat: conversations between exactly two active members. Only those two can read or write them;
-- admins can't read them through the site. The audit log records that a message was sent or
-- deleted (who, when, which conversation), never what it said.

alter table public.member_prefs add column show_online boolean not null default true;

create table public.member_presence (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
alter table public.member_presence enable row level security;
revoke all on public.member_presence from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- conversations and messages
-- ---------------------------------------------------------------------------
create table public.dm_conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references auth.users(id) on delete cascade,
  user_b          uuid not null references auth.users(id) on delete cascade,
  a_read_at       timestamptz not null default now(),
  b_read_at       timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  last_message_at timestamptz,
  check (user_a < user_b),
  unique (user_a, user_b)
);
create table public.dm_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  sender          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body            text not null check (length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index dm_messages_conv_idx on public.dm_messages (conversation_id, created_at);

alter table public.dm_conversations enable row level security;
alter table public.dm_messages enable row level security;
revoke all on public.dm_conversations, public.dm_messages from public, anon, authenticated;
grant select on public.dm_conversations to authenticated;
grant select, insert, delete on public.dm_messages to authenticated;

create function public.in_conversation(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member() and exists (select 1 from dm_conversations d where d.id = c and auth.uid() in (d.user_a, d.user_b))
$$;

-- you may write while you are in the conversation and the other person is still an active member
create function public.dm_can_send(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select in_conversation(c) and exists (
    select 1 from dm_conversations d
      join members m on m.user_id = case when d.user_a = auth.uid() then d.user_b else d.user_a end
     where d.id = c and m.status = 'active')
$$;

create policy dm_conversations_read on public.dm_conversations for select to authenticated
  using (is_member() and auth.uid() in (user_a, user_b));
create policy dm_messages_read on public.dm_messages for select to authenticated
  using (in_conversation(conversation_id));
-- you can write only as yourself, only in your own conversation, and only while the other person is still an active member
create policy dm_messages_send on public.dm_messages for insert to authenticated
  with check (sender = auth.uid() and dm_can_send(conversation_id));
create policy dm_messages_delete on public.dm_messages for delete to authenticated
  using (sender = auth.uid() and in_conversation(conversation_id));

-- keep the conversation's last activity, and count your own message as read
create function public.dm_after_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update dm_conversations set last_message_at = new.created_at,
    a_read_at = case when user_a = new.sender then new.created_at else a_read_at end,
    b_read_at = case when user_b = new.sender then new.created_at else b_read_at end
  where id = new.conversation_id;
  return new;
end $$;
revoke all on function public.dm_after_message() from public, anon, authenticated;
create trigger dm_after_message after insert on public.dm_messages for each row execute function public.dm_after_message();

-- audit without the words
create function public.dm_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.dm_messages := case when tg_op = 'DELETE' then old else new end;
begin
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'dm_messages', r.id::text, null,
          jsonb_build_object('conversation_id', r.conversation_id, 'sender', r.sender, 'at', r.created_at));
  return r;
end $$;
revoke all on function public.dm_audit() from public, anon, authenticated;
create trigger dm_messages_audit after insert or delete on public.dm_messages for each row execute function public.dm_audit();
create trigger dm_conversations_audit after insert on public.dm_conversations for each row execute function public.audit();

-- ---------------------------------------------------------------------------
-- functions the site calls
-- ---------------------------------------------------------------------------
-- open (or create) the conversation with someone in the tree who has joined
create function public.dm_open(person text) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid; a uuid; b uuid; cid uuid;
begin
  if not is_member() then raise exception 'Only family members can send messages.'; end if;
  select user_id into other from members where person_id = person and status = 'active' limit 1;
  if other is null then raise exception 'They haven’t joined the site yet, so they can’t get messages. Invite them first.'; end if;
  if other = auth.uid() then raise exception 'That’s you.'; end if;
  a := least(other, auth.uid()); b := greatest(other, auth.uid());
  select id into cid from dm_conversations where user_a = a and user_b = b;
  if cid is null then
    insert into dm_conversations(user_a, user_b) values (a, b) returning id into cid;
  end if;
  return cid;
end $$;

-- your conversations: who with, the last message, how many unread
create function public.dm_list()
returns table (id uuid, other_person text, last_message_at timestamptz, last_body text, last_from_me boolean, unread int, other_read_at timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id,
         (select m.person_id from members m where m.user_id = case when d.user_a = auth.uid() then d.user_b else d.user_a end),
         d.last_message_at,
         (select left(x.body, 140) from dm_messages x where x.conversation_id = d.id order by x.created_at desc limit 1),
         (select x.sender = auth.uid() from dm_messages x where x.conversation_id = d.id order by x.created_at desc limit 1),
         (select count(*)::int from dm_messages x where x.conversation_id = d.id and x.sender <> auth.uid()
            and x.created_at > case when d.user_a = auth.uid() then d.a_read_at else d.b_read_at end),
         case when d.user_a = auth.uid() then d.b_read_at else d.a_read_at end
    from dm_conversations d
   where is_member() and auth.uid() in (d.user_a, d.user_b)
   order by coalesce(d.last_message_at, d.created_at) desc
$$;

create function public.dm_mark_read(c uuid) returns void
language sql security definer set search_path = public as $$
  update dm_conversations set
    a_read_at = case when user_a = auth.uid() then now() else a_read_at end,
    b_read_at = case when user_b = auth.uid() then now() else b_read_at end
  where id = c and is_member() and auth.uid() in (user_a, user_b)
$$;

-- heartbeat: mark me as here (if I allow it), and return who's around plus my unread count.
-- people: every active member with a place in the tree; seen = their last heartbeat (null if never, or hidden); h = hidden.
create function public.heartbeat(here boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare people jsonb; unread int;
begin
  if not is_member() then raise exception 'Only family members.'; end if;
  if here then
    insert into member_presence(user_id, last_seen_at) values (auth.uid(), now())
      on conflict (user_id) do update set last_seen_at = now();
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('p', m.person_id,
           'seen', case when coalesce(mp.show_online, true) and coalesce(me.show_online, true) then pr.last_seen_at end,
           'h', not (coalesce(mp.show_online, true) and coalesce(me.show_online, true)))), '[]')
    into people
    from members m
    left join member_presence pr on pr.user_id = m.user_id
    left join member_prefs mp on mp.user_id = m.user_id
    left join member_prefs me on me.user_id = auth.uid()
   where m.status = 'active' and m.person_id is not null and m.user_id <> auth.uid();
  select coalesce(sum(l.unread), 0)::int into unread from dm_list() l;
  return jsonb_build_object('people', people, 'unread', unread, 'now', now());
end $$;

revoke all on function public.in_conversation(uuid), public.dm_can_send(uuid), public.dm_open(text), public.dm_list(), public.dm_mark_read(uuid), public.heartbeat(boolean) from public, anon;
grant execute on function public.in_conversation(uuid), public.dm_can_send(uuid), public.dm_open(text), public.dm_list(), public.dm_mark_read(uuid), public.heartbeat(boolean) to authenticated;
commit;

-- ===================================================== 0019_welcome_and_broadcast.sql
begin;
-- 0019: message everyone (admins), and an automatic welcome message when someone joins.
-- Both arrive as ordinary private messages (0018) from a real admin's account, so replies go
-- straight back to that person. "{name}" in the text becomes each person's first name.

alter table public.family_info
  add column welcome_dm_on   boolean not null default false,
  add column welcome_dm      text check (welcome_dm is null or length(btrim(welcome_dm)) between 1 and 4000),
  add column welcome_dm_from text references public.persons(id) on delete set null;

-- internal: send one message from one account to another (creating the conversation if needed)
create function public.dm_send_as(sender uuid, recipient uuid, body text) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid := least(sender, recipient); b uuid := greatest(sender, recipient); cid uuid;
begin
  if sender = recipient or btrim(coalesce(body, '')) = '' then return; end if;
  select id into cid from dm_conversations where user_a = a and user_b = b;
  if cid is null then insert into dm_conversations(user_a, user_b) values (a, b) returning id into cid; end if;
  insert into dm_messages(conversation_id, sender, body) values (cid, sender, left(body, 4000));
end $$;
revoke all on function public.dm_send_as(uuid, uuid, text) from public, anon, authenticated;

create function public.personalise(body text, person text) returns text
language sql stable security definer set search_path = public as $$
  select replace(body, '{name}', coalesce((select given_name from persons where id = person), 'there'))
$$;
revoke all on function public.personalise(text, text) from public, anon, authenticated;

-- admins: send a private message to every active member who has joined (not yourself). Returns how many.
create function public.dm_broadcast(body text) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not is_admin() then raise exception 'Only a family admin can message everyone.'; end if;
  if btrim(coalesce(body, '')) = '' then raise exception 'Write a message first.'; end if;
  if length(body) > 4000 then raise exception 'That message is too long (4,000 characters at most).'; end if;
  for r in select user_id, person_id from members where status = 'active' and person_id is not null and user_id <> auth.uid() loop
    perform dm_send_as(auth.uid(), r.user_id, personalise(body, r.person_id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.dm_broadcast(text) from public, anon;
grant execute on function public.dm_broadcast(text) to authenticated;

-- the welcome message: when a member becomes active with a place in the tree for the first time
create function public.send_welcome_dm() returns trigger
language plpgsql security definer set search_path = public as $$
declare fi family_info; sender uuid;
begin
  if new.status <> 'active' or new.person_id is null then return new; end if;
  -- once only: when they first get a place in the tree (not when a suspended member is restored)
  if tg_op = 'UPDATE' and old.person_id is not null then return new; end if;
  select * into fi from family_info limit 1;
  if fi is null or not fi.welcome_dm_on or fi.welcome_dm is null or fi.welcome_dm_from is null then return new; end if;
  select user_id into sender from members where person_id = fi.welcome_dm_from and status = 'active' and role in ('admin', 'steward') limit 1;
  if sender is null or sender = new.user_id then return new; end if;
  perform dm_send_as(sender, new.user_id, personalise(fi.welcome_dm, new.person_id));
  return new;
end $$;
revoke all on function public.send_welcome_dm() from public, anon, authenticated;
create trigger members_welcome_dm after insert or update of status, person_id on public.members
  for each row execute function public.send_welcome_dm();
commit;

-- ===================================================== 0020_replace_login.sql
begin;
-- 0020: when someone comes back with a different email (e.g. invited at Yahoo, now signs in with Gmail),
-- an admin can approve their request and move their place in the tree to the new login.
-- The old login is deleted (its member row, preferences, chats and queues go with it by cascade);
-- the person's details, consent and history stay, because they belong to the person, not the login.
-- The new login keeps the old role (member/steward/admin). Stewards still can't do this: only admins.

create function public.approve_join_replacing(req uuid, person text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare r join_requests%rowtype; old members%rowtype;
begin
  if not is_admin() then raise exception 'Only a family admin can move someone to a new login.'; end if;
  select * into r from join_requests where id = req for update;
  if not found or r.status <> 'pending' then raise exception 'This request has already been handled.'; end if;
  select * into old from members where person_id = person;
  if not found then raise exception 'Nobody has joined as this person yet: use Approve instead.'; end if;
  if old.user_id = r.user_id then raise exception 'They have already joined with this login.'; end if;
  if old.user_id = auth.uid() then raise exception 'You can’t replace your own login.'; end if;
  if exists (select 1 from members where user_id = r.user_id) then raise exception 'This new login already belongs to someone in the tree.'; end if;
  -- the last admin can't be removed this way either
  if old.role = 'admin' and old.status = 'active' and (select count(*) from members where role = 'admin' and status = 'active') <= 1 then
    raise exception 'That is the only admin; make someone else an admin first.';
  end if;
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), 'update', 'members', person, jsonb_build_object('user_id', old.user_id, 'role', old.role),
          jsonb_build_object('user_id', r.user_id, 'replaced_login', true));
  -- remove the old login entirely (member row and everything tied to it cascade)
  delete from members where user_id = old.user_id;
  delete from auth.users where id = old.user_id;
  -- link the new login through the normal invitation path, then restore the role
  perform approve_join(req, person);
  update members set role = old.role where user_id = r.user_id and old.role <> 'member';
end $$;
revoke all on function public.approve_join_replacing(uuid, text) from public, anon;
grant execute on function public.approve_join_replacing(uuid, text) to authenticated;
commit;

-- ===================================================== 0021_writing_help.sql
begin;
-- 0021: writing help (AI rewrite and speak-to-write), gated and counted here.
--
-- The reminders Worker (<api address>/ai/...) runs Cloudflare Workers AI. Before each run it calls
-- ai_allow() with the member's own sign-in token, so only active members can use it and each person has
-- a daily allowance. Nothing that was written or said is stored anywhere: this table only counts uses.
-- Re-runnable.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  kind text not null check (kind in ('rewrite', 'voice')),
  n int not null default 0 check (n >= 0),
  primary key (user_id, day, kind)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
drop policy if exists ai_usage_own on public.ai_usage;
create policy ai_usage_own on public.ai_usage for select to authenticated using (user_id = auth.uid());
grant select on public.ai_usage to authenticated;

drop trigger if exists audit_ai_usage on public.ai_usage;
create trigger audit_ai_usage after insert or update or delete on public.ai_usage for each row execute function public.audit();

-- Counts one use and says how many are left today; refuses non-members and anyone over the allowance.
create or replace function public.ai_allow(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int; used int; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not is_member() then raise exception 'Only family members who have joined can use writing help.'; end if;
  lim := case what when 'rewrite' then 60 when 'voice' then 40 else null end;
  if lim is null then raise exception 'Unknown kind of writing help.'; end if;
  insert into ai_usage(user_id, day, kind, n) values (auth.uid(), today, what, 1)
  on conflict (user_id, day, kind) do update set n = ai_usage.n + 1
  where ai_usage.n < lim
  returning n into used;
  if used is null then
    raise exception 'You’ve used writing help a lot today. It will be ready again tomorrow.';
  end if;
  return lim - used;
end $$;
revoke all on function public.ai_allow(text) from public, anon;
grant execute on function public.ai_allow(text) to authenticated;
commit;

-- ===================================================== 0022_ops_health.sql
begin;
-- 0022: health checks and alert emails (reminders Worker, reminders/src/health.ts).
--
-- Every 10 minutes the Worker tests each part of the site and emails the admin when something breaks.
-- These tables hold only machine status (job names, times, short error text), never family data, and are
-- server-key only. They are not audited: ops_runs changes every 10 minutes and would bury the real audit log.
-- Re-runnable.

create table if not exists public.ops_runs (
  job text primary key,
  last_run_at timestamptz not null default now(),
  last_ok_at timestamptz,
  ok boolean not null default true,
  detail text
);
create table if not exists public.ops_alerts (
  key text primary key,
  summary text not null,
  opened_at timestamptz not null default now(),
  last_sent_at timestamptz,
  closed_at timestamptz
);
alter table public.ops_runs enable row level security;
alter table public.ops_alerts enable row level security;
revoke all on public.ops_runs, public.ops_alerts from anon, authenticated;
-- no policies: only the server key and the functions below touch them

-- A job (the 7 am digest, the 10-minute emails) says how it went.
create or replace function public.ops_record(job text, ok boolean, detail text default null) returns void
language sql security definer set search_path = public as $$
  insert into ops_runs as r (job, last_run_at, last_ok_at, ok, detail)
  values (job, now(), case when ok then now() end, ok, left(detail, 500))
  on conflict (job) do update set last_run_at = now(), ok = excluded.ok, detail = excluded.detail,
    last_ok_at = coalesce(excluded.last_ok_at, r.last_ok_at)
$$;

-- Counts only (no names or emails): emails that should have gone out but haven't, and when jobs last worked.
create or replace function public.ops_queues() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'welcome_stuck', (select count(*) from welcome_emails w join auth.users u on u.id = w.user_id
                        join members m on m.user_id = w.user_id and m.status = 'active'
                       where w.sent_at is null and u.email is not null
                         and w.queued_at < now() - interval '30 minutes' and w.queued_at > now() - interval '14 days'),
    'mentions_stuck', (select count(*) from mention_emails q join auth.users u on u.id = q.user_id
                         join members m on m.user_id = q.user_id and m.status = 'active'
                         left join member_prefs mp on mp.user_id = q.user_id
                         left join thread_posts tp on tp.id = q.post_id
                        where q.sent_at is null and u.email is not null and coalesce(mp.email_mentions, true)
                          and (q.post_id is null or tp.id is not null)
                          and q.queued_at < now() - interval '30 minutes' and q.queued_at > now() - interval '3 days'),
    'joins_stuck', (select count(*) from join_requests r
                     where r.status = 'pending' and r.notified_at is null
                       and r.created_at < now() - interval '30 minutes' and r.created_at > now() - interval '30 days'),
    'members', (select count(*) from members where status = 'active'),
    'runs', coalesce((select jsonb_object_agg(job, jsonb_build_object('last_run_at', last_run_at, 'last_ok_at', last_ok_at, 'ok', ok, 'detail', detail)) from ops_runs), '{}'::jsonb)
  )
$$;

-- Given the problems found now ([{key, summary}]), says which alerts to email:
-- new ones, ones still open after 24 hours (a reminder), and ones that have cleared.
create or replace function public.ops_alerts_sync(problems jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p jsonb; a ops_alerts%rowtype; started jsonb := '[]'; still jsonb := '[]'; cleared jsonb := '[]'; keys text[];
begin
  select coalesce(array_agg(x->>'key'), '{}') into keys from jsonb_array_elements(problems) x;
  for p in select * from jsonb_array_elements(problems) loop
    select * into a from ops_alerts where key = p->>'key';
    if not found or a.closed_at is not null then
      insert into ops_alerts (key, summary, opened_at, last_sent_at, closed_at) values (p->>'key', p->>'summary', now(), now(), null)
      on conflict (key) do update set summary = excluded.summary, opened_at = now(), last_sent_at = now(), closed_at = null;
      started := started || jsonb_build_array(p);
    elsif a.last_sent_at < now() - interval '24 hours' then
      update ops_alerts set last_sent_at = now(), summary = p->>'summary' where key = a.key;
      still := still || jsonb_build_array(p || jsonb_build_object('since', a.opened_at));
    end if;
  end loop;
  for a in select * from ops_alerts where closed_at is null and not (key = any(keys)) loop
    update ops_alerts set closed_at = now() where key = a.key;
    cleared := cleared || jsonb_build_array(jsonb_build_object('key', a.key, 'summary', a.summary, 'since', a.opened_at));
  end loop;
  return jsonb_build_object('started', started, 'still', still, 'cleared', cleared);
end $$;

revoke all on function public.ops_record(text, boolean, text), public.ops_queues(), public.ops_alerts_sync(jsonb) from public, anon, authenticated;
grant execute on function public.ops_record(text, boolean, text), public.ops_queues(), public.ops_alerts_sync(jsonb) to service_role;
commit;

-- ===================================================== 0023_retention.sql
begin;
-- 0023: how long things are kept (design choice). Run nightly by the reminders Worker after the 7 am digest.
--
--   decided join requests ............ 90 days after the decision (with their audit entries, which hold the email)
--   invitations never used ........... 6 months (with their audit entries)
--   sent / expired email queues ...... 30 days
--   writing-help counts .............. 30 days
--   closed health alerts ............. 90 days
--   audit log ........................ 3 years
--   audit entries about someone deleted from the tree: 1 year after the deletion
--
-- Not touched: the tree, profiles, consents, Talk, photos and private messages stay until a member or admin removes them.
-- The clean-up itself writes one summary line to the audit log (counts only), and suppresses the audit copies that
-- deleting would otherwise make (those copies would keep the very data being removed). Re-runnable.

-- audit() skips rows deleted by the retention job (fam.retention is set only inside retention_run(), which is server-only;
-- PostgREST cannot set it).
create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  k text;
begin
  if tg_op = 'DELETE' and current_setting('fam.retention', true) = 'on' then return old; end if;
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  k := case tg_table_name
         when 'profile_fields' then (r->>'person_id') || '/' || (r->>'field')
         when 'persons' then r->>'id'
         when 'parent_links' then (r->>'child_id') || '<' || (r->>'parent_id')
         when 'consents' then r->>'person_id'
         when 'members' then r->>'person_id'
         when 'invitations' then r->>'email'
         when 'deletion_requests' then r->>'person_id'
         else r->>'id' end;
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, k,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.retention_run() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  n_join int; n_inv int; n_q int; n_ai int; n_alert int; n_old int; n_gone int := 0; n int;
  ids uuid[]; emails text[]; pid text;
begin
  perform set_config('fam.retention', 'on', true);

  -- decided join requests, and their audit entries
  select coalesce(array_agg(id), '{}') into ids from join_requests
   where status <> 'pending' and coalesce(decided_at, created_at) < now() - interval '90 days';
  delete from audit_log where table_name = 'join_requests' and record_key = any(ids::text[]);
  delete from join_requests where id = any(ids);
  n_join := cardinality(ids);

  -- invitations never used, and their audit entries (keyed by email)
  select coalesce(array_agg(email), '{}') into emails from invitations
   where accepted_at is null and created_at < now() - interval '6 months';
  delete from invitations where accepted_at is null and created_at < now() - interval '6 months';
  delete from audit_log a where a.table_name = 'invitations' and a.record_key = any(emails)
     and not exists (select 1 from invitations i where i.email = a.record_key);
  n_inv := cardinality(emails);

  -- email queues: sent, or too old to send
  delete from welcome_emails where coalesce(sent_at, queued_at) < now() - interval '30 days';
  get diagnostics n_q = row_count;
  delete from mention_emails where coalesce(sent_at, queued_at) < now() - interval '30 days';
  get diagnostics n = row_count; n_q := n_q + n;

  delete from ai_usage where day < (now() at time zone 'Asia/Kolkata')::date - 30;
  get diagnostics n_ai = row_count;
  delete from ops_alerts where closed_at < now() - interval '90 days';
  get diagnostics n_alert = row_count;

  -- people deleted from the tree more than a year ago: everything the audit log holds about them
  for pid in select a.record_key from audit_log a
              where a.table_name = 'persons' and a.action = 'delete' and a.at < now() - interval '1 year'
                and not exists (select 1 from persons p where p.id = a.record_key) loop
    delete from audit_log a
     where a.record_key = pid or a.record_key like pid || '/%' or a.record_key like pid || '<%' or a.record_key like '%<' || pid
        or a.before->>'person_id' = pid or a.after->>'person_id' = pid
        or a.before->>'person_a' = pid or a.after->>'person_a' = pid
        or a.before->>'person_b' = pid or a.after->>'person_b' = pid;
    n_gone := n_gone + 1;
  end loop;

  delete from audit_log where at < now() - interval '3 years';
  get diagnostics n_old = row_count;

  perform set_config('fam.retention', 'off', true);
  if n_join + n_inv + n_q + n_ai + n_alert + n_old + n_gone > 0 then
    insert into audit_log(actor, action, table_name, record_key, before, after)
    values (null, 'delete', 'retention', to_char(now(), 'YYYY-MM-DD'), null,
            jsonb_build_object('join_requests', n_join, 'invitations', n_inv, 'email_queue', n_q, 'ai_counts', n_ai,
                               'alerts', n_alert, 'audit_over_3_years', n_old, 'deleted_people_cleared', n_gone));
  end if;
  return jsonb_build_object('join_requests', n_join, 'invitations', n_inv, 'email_queue', n_q, 'ai_counts', n_ai,
                            'alerts', n_alert, 'audit_over_3_years', n_old, 'deleted_people_cleared', n_gone);
end $$;
revoke all on function public.retention_run() from public, anon, authenticated;
grant execute on function public.retention_run() to service_role;
commit;

-- ===================================================== 0024_security_hardening.sql
begin;
-- 0024: fixes from the security review (handbook → Security review (VAPT)). Re-runnable.
--
--   M1  helper functions no longer answer signed-out visitors or sign-ins without an invitation
--   H2  invitations sent by members wait for a steward or admin to approve them
--   L1  at most 20 new requests to join per day (stops stewards being spammed)
--   L2  invitation links carry a random code; a signed-out visitor only sees a masked email hint

-- ---------------------------------------------------------------------------
-- M1: helpers that reveal facts about a person answer only members (or the server, where auth.uid() is null)
-- ---------------------------------------------------------------------------
create or replace function public.has_consent(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member())
     and exists (select 1 from consents where person_id = p and withdrawn_at is null)
$$;

create or replace function public.household(p text) returns setof text
language sql stable security definer set search_path = public as $$
  select p where auth.uid() is null or is_member()
  union
  select case when person_a = p then person_b else person_a end
  from partnerships
  where (person_a = p or person_b = p) and is_current and kind in ('married', 'partner', 'engaged')
    and (auth.uid() is null or is_member())
$$;

create or replace function public.is_minor(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member())
     and coalesce((select is_living and birth_year is not null
                     and birth_year > extract(year from now())::int - 18
                   from persons where id = p), false)
$$;

create or replace function public.is_close(a text, b text) returns boolean
language sql stable security definer set search_path = public as $$
  with ha as (select household(a) as x), hb as (select household(b) as y)
  select (auth.uid() is null or is_member()) and a is not null and b is not null and exists (
    select 1 from ha, hb
    where ha.x = hb.y
       or exists (select 1 from parent_links l where (l.child_id = ha.x and l.parent_id = hb.y)
                                                 or (l.child_id = hb.y and l.parent_id = ha.x))
       or exists (select 1 from parent_links l1 join parent_links l2 on l1.parent_id = l2.parent_id
                  where l1.child_id = ha.x and l2.child_id = hb.y)
  )
$$;

create or replace function public.has_joined(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member())
     and exists (select 1 from members where person_id = p and status = 'active')
$$;

create or replace function public.photo_allowed(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member()) and (
         can_manage(p)
      or exists (select 1 from persons where id = p and not is_living)
      or exists (select 1 from consents where person_id = p and withdrawn_at is null and show_photo))
$$;

create or replace function public.photo_declined(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member())
     and exists (select 1 from photo_tags where photo_id = pid and status = 'declined')
$$;

create or replace function public.photo_uploader(pid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select uploaded_by from photos where id = pid and (auth.uid() is null or is_member())
$$;

create or replace function public.tags_refused(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or is_member())
     and exists (select 1 from consents where person_id = p and withdrawn_at is null and not allow_tags)
$$;

-- No security-definer function in public is callable by signed-out visitors (anon) unless granted on purpose.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute') loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
-- functions created later start without signed-out access
do $$ begin
  alter default privileges in schema public revoke execute on functions from public, anon;
exception when others then raise notice 'default privileges unchanged: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- H2 + L2: invitations need approval when a member sends them, and carry a random code
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invitations' and column_name = 'approved_at') then
    alter table public.invitations add column approved_at timestamptz, add column approved_by uuid, add column notified_at timestamptz;
    update public.invitations set approved_at = created_at;   -- invitations sent before today stay valid
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invitations' and column_name = 'code') then
    alter table public.invitations add column code text;
    update public.invitations set code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) where code is null;
  end if;
end $$;
create unique index if not exists invitations_code on public.invitations(code);

create or replace function public.invitations_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.invited_by := auth.uid();
  new.created_at := now();
  new.accepted_at := null;
  new.notified_at := null;
  new.code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  -- stewards and admins vouch for the email themselves; a member's invitation waits for one of them
  if is_steward() then new.approved_at := now(); new.approved_by := auth.uid();
  else new.approved_at := null; new.approved_by := null; end if;
  if is_admin() then return new; end if;
  if not is_member() then raise exception 'Only family members can invite.'; end if;
  if new.role <> 'member' then raise exception 'Only a family admin can invite another admin.'; end if;
  if new.person_id is null then raise exception 'Choose who you are inviting from the family tree.'; end if;
  if not exists (select 1 from persons where id = new.person_id and is_living) then
    raise exception 'You can only invite living relatives.'; end if;
  if is_minor(new.person_id) then raise exception 'Children under 18 can''t be invited. Their parents look after their profile.'; end if;
  if exists (select 1 from members where person_id = new.person_id) then raise exception 'They have already joined.'; end if;
  if exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'Someone has already invited them.'; end if;
  if (select count(*) from invitations where invited_by = auth.uid() and accepted_at is null) >= 25 then
    raise exception 'You have 25 invitations waiting. Please wait for some to be accepted first.'; end if;
  return new;
end $$;

-- Only an approved invitation links a login to a person.
create or replace function public.accept_invitation(uid uuid, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare
  inv invitations%rowtype;
begin
  select * into inv from invitations where email = lower(addr) and accepted_at is null and approved_at is not null limit 1;
  if not found then return; end if;
  insert into members(user_id, person_id, role, invited_by)
  values (uid, inv.person_id, inv.role, inv.invited_by)
  on conflict (user_id) do update set person_id = coalesce(members.person_id, excluded.person_id),
                                       role = case when members.role = 'admin' or excluded.role = 'admin'
                                                   then 'admin'::member_role else 'member'::member_role end;
  update invitations set accepted_at = now() where id = inv.id;
end $$;
revoke all on function public.accept_invitation(uuid, text) from public, anon, authenticated;

-- Stewards and admins: invitations from members waiting for a decision (they see the email, to check it is really that relative's).
create or replace function public.invitations_to_approve()
returns table (id uuid, person_id text, email text, invited_by_person text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.person_id, i.email, (select m.person_id from members m where m.user_id = i.invited_by), i.created_at
    from invitations i
   where is_steward() and i.approved_at is null and i.accepted_at is null
   order by i.created_at
$$;

create or replace function public.approve_invitation(inv uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare i invitations%rowtype; uid uuid;
begin
  if not is_steward() then raise exception 'Only a family steward or admin can approve invitations.'; end if;
  select * into i from invitations where id = inv for update;
  if not found or i.accepted_at is not null then raise exception 'This invitation no longer exists.'; end if;
  if i.approved_at is not null then return; end if;
  if exists (select 1 from members where person_id = i.person_id) then raise exception 'They have already joined.'; end if;
  update invitations set approved_at = now(), approved_by = auth.uid() where id = inv;
  -- already signed in with that email? link them now
  select id into uid from auth.users where lower(email) = i.email limit 1;
  if uid is not null then perform accept_invitation(uid, i.email); end if;
end $$;

create or replace function public.decline_invitation(inv uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_steward() then raise exception 'Only a family steward or admin can decline invitations.'; end if;
  delete from invitations where id = inv and approved_at is null and accepted_at is null;
  if not found then raise exception 'This invitation no longer exists.'; end if;
end $$;

revoke all on function public.invitations_to_approve(), public.approve_invitation(uuid), public.decline_invitation(uuid) from public, anon;
grant execute on function public.invitations_to_approve(), public.approve_invitation(uuid), public.decline_invitation(uuid) to authenticated;

-- Server only: tell stewards and admins about invitations waiting for them (names only, no email).
create or replace function public.invites_due()
returns table (id uuid, person_name text, inviter_name text, approvers text)
language sql stable security definer set search_path = public, auth as $$
  select i.id,
         (select trim(p.given_name || ' ' || coalesce(p.surname, '')) from persons p where p.id = i.person_id),
         (select trim(p.given_name || ' ' || coalesce(p.surname, '')) from members m join persons p on p.id = m.person_id where m.user_id = i.invited_by),
         (select string_agg(distinct lower(u.email), ',') from members m join auth.users u on u.id = m.user_id
           where m.status = 'active' and m.role in ('admin', 'steward') and u.email is not null)
    from invitations i
   where i.approved_at is null and i.accepted_at is null and i.notified_at is null and i.created_at > now() - interval '30 days'
   order by i.created_at limit 20
$$;
create or replace function public.invite_notified(inv uuid) returns void
language sql security definer set search_path = public as $$
  update invitations set notified_at = now() where id = inv and notified_at is null
$$;
revoke all on function public.invites_due(), public.invite_notified(uuid) from public, anon, authenticated;
grant execute on function public.invites_due(), public.invite_notified(uuid) to service_role;

-- L2: a signed-out visitor holding an invitation link learns only a masked email ("ra•••@gmail.com").
create or replace function public.invite_hint(c text) returns text
language sql stable security definer set search_path = public as $$
  select left(split_part(email, '@', 1), 2) || '•••@' || split_part(email, '@', 2)
    from invitations
   where code = c and length(c) = 12 and accepted_at is null and approved_at is not null
$$;
revoke all on function public.invite_hint(text) from public;
grant execute on function public.invite_hint(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- L1: no more than 20 new requests to join a day
-- ---------------------------------------------------------------------------
create or replace function public.join_requests_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if is_member() then raise exception 'You''re already a member of the family website.'; end if;
  if (select count(*) from join_requests where user_id = auth.uid()) >= 5 then
    raise exception 'You''ve sent several requests already. Please contact the family admin.'; end if;
  if (select count(*) from join_requests where created_at > now() - interval '24 hours') >= 20 then
    raise exception 'Many people have asked to join today. Please try again tomorrow, or ask a relative to invite you.'; end if;
  new.user_id := auth.uid();
  new.email := coalesce((select lower(email) from auth.users where id = auth.uid()), '');
  new.full_name := trim(new.full_name);
  new.father_name := trim(coalesce(new.father_name, ''));
  new.mother_name := trim(coalesce(new.mother_name, ''));
  new.spouse_name := trim(coalesce(new.spouse_name, ''));
  new.city := trim(coalesce(new.city, ''));
  new.phone := nullif(trim(coalesce(new.phone, '')), '');
  new.note := trim(coalesce(new.note, ''));
  new.status := 'pending';
  new.person_id := null; new.decided_by := null; new.decided_at := null; new.decline_note := null; new.notified_at := null;
  new.created_at := now();
  return new;
end $$;
revoke all on function public.join_requests_new() from public, anon, authenticated;
commit;

-- ===================================================== 0025_devcenter.sql
begin;
-- 0025: DevCenter — the operations handbook on the website (#/devcenter), admins only.
-- The handbook names accounts and the people who run them, so it lives here, never in the
-- site's code (anything bundled into the website can be downloaded by anyone, signed out).

create table public.dev_docs (
  id         text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  title      text not null check (length(btrim(title)) between 1 and 120),
  body       text not null default '' check (length(body) <= 200000),
  sort       int  not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.dev_docs enable row level security;
revoke all on public.dev_docs from public, anon;
grant select, insert, update, delete on public.dev_docs to authenticated;
create policy dev_docs_admin on public.dev_docs for all to authenticated
  using (is_admin()) with check (is_admin());

create or replace function public.dev_docs_stamp() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
revoke all on function public.dev_docs_stamp() from public, anon;
create trigger dev_docs_stamp before insert or update on public.dev_docs
  for each row execute function public.dev_docs_stamp();
create trigger audit_dev_docs after insert or update or delete on public.dev_docs
  for each row execute function public.audit();
commit;

-- ===================================================== 0026_themes.sql
begin;
-- 0026: Themes — more styles (Instagram, Glass, Aurora) and a Light / Dark / Automatic choice.
alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'instagram', 'glass', 'aurora'));
alter table public.member_prefs add column if not exists mode text not null default 'auto'
  check (mode in ('auto', 'light', 'dark'));
commit;

-- ===================================================== 0027_design_styles.sql
begin;
-- 0027: three more design styles to pick from (Clean, Spotlight, Playful), inspired by shadcn/ui, Magic UI / Aceternity and React Bits.
alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'instagram', 'glass', 'aurora', 'clean', 'spotlight', 'playful'));
commit;

-- ===================================================== 0028_heritage_prefs.sql
begin;
-- 0028: family traditions in the interface. Each member's own choices:
-- woven border colour (veshti for men, saree for women; the gender itself comes from the tree),
-- which scripts to show beside English, the kolam background and the door welcome.
alter table public.member_prefs
  add column if not exists border text not null default ''
    check (border in ('', 'veshti-red', 'veshti-blue', 'saree-green', 'saree-red')),
  add column if not exists scripts text not null default 'both'
    check (scripts in ('both', 'ml', 'ta', 'en')),
  add column if not exists kolam boolean not null default true,
  add column if not exists doors boolean not null default true;
commit;

-- ===================================================== 0029_member_activity.sql
begin;
-- 0029: Admin → Members & roles shows each member's last sign-in and when their welcome email went out,
-- so an admin can answer "did they get the email / have they been back?" without the database.
-- Dates only: never email addresses. Admins only; everyone else gets no rows.
create or replace function public.member_activity()
returns table (user_id uuid, last_sign_in_at timestamptz, welcome_sent_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.last_sign_in_at, w.sent_at
    from members m
    join auth.users u on u.id = m.user_id
    left join welcome_emails w on w.user_id = m.user_id
   where is_admin()
$$;
revoke all on function public.member_activity() from public, anon;
grant execute on function public.member_activity() to authenticated;
commit;

-- ===================================================== 0030_push_notifications.sql
begin;
-- 0030: phone notifications (Web Push).
--
-- A member turns notifications on per device. The site stores that device's push address here; the reminders
-- Worker (server key) sends the notifications. Notifications say WHO, never WHAT: "Kavya sent you a message",
-- never the message text.
--
--   push_subscriptions  one row per device; members can't read the table directly (it holds the device keys),
--                       only through push_subscribe / push_unsubscribe / push_my_devices
--   push_queue          server-only; filled by triggers (messages, mentions, join requests, invitations to approve)
--                       and by the Worker's 7 am run (occasions, festivals). Holds names and links only, no
--                       message text, no emails. Not audited (it changes with every message; like ops_runs).
--   member_prefs        push_* switches per kind, and quiet hours (10 pm–7 am India time; messages still come through)

-- ---------------------------------------------------------------------------
-- preferences
-- ---------------------------------------------------------------------------
alter table public.member_prefs
  add column if not exists push_messages  boolean not null default true,
  add column if not exists push_mentions  boolean not null default true,
  add column if not exists push_occasions boolean not null default true,
  add column if not exists push_festivals boolean not null default false,
  add column if not exists push_admin     boolean not null default true,
  add column if not exists push_quiet     boolean not null default true;

-- ---------------------------------------------------------------------------
-- devices
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and length(endpoint) < 1000),
  p256dh      text not null check (length(p256dh) between 40 and 200),
  auth        text not null check (length(auth) between 10 and 100),
  device      text not null default '' check (length(device) <= 80),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  fail_count  int not null default 0
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
-- no policies: only these functions and the server key touch it

-- audit who turned notifications on or off and on what kind of device, never the keys or the address
create function public.push_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.push_subscriptions := case when tg_op = 'DELETE' then old else new end;
begin
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'push_subscriptions', r.id::text, null,
          jsonb_build_object('user_id', r.user_id, 'device', r.device));
  return r;
end $$;
revoke all on function public.push_audit() from public, anon, authenticated;
create trigger push_subscriptions_audit after insert or delete on public.push_subscriptions
  for each row execute function public.push_audit();

-- turn on for this device (re-subscribing, or another person signing in on the same device, replaces the old row)
create function public.push_subscribe(endpoint text, p256dh text, auth text, device text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'Only family members can turn on notifications.'; end if;
  if (select count(*) from push_subscriptions s where s.user_id = auth.uid()) >= 10
     and not exists (select 1 from push_subscriptions s where s.endpoint = push_subscribe.endpoint) then
    raise exception 'Notifications are already on for 10 devices. Turn them off on one you no longer use.';
  end if;
  delete from push_subscriptions s where s.endpoint = push_subscribe.endpoint;
  insert into push_subscriptions(user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), push_subscribe.endpoint, push_subscribe.p256dh, push_subscribe.auth, left(coalesce(push_subscribe.device, ''), 80));
end $$;

-- turn off for this device (or, with no address, for every device of mine: Sign out everywhere)
create function public.push_unsubscribe(endpoint text default null) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions s
   where s.user_id = auth.uid() and (push_unsubscribe.endpoint is null or s.endpoint = push_unsubscribe.endpoint)
$$;

-- my devices, without their keys or addresses
create function public.push_my_devices()
returns table (id uuid, device text, created_at timestamptz, last_ok_at timestamptz, mine_here boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.device, s.created_at, s.last_ok_at, false from push_subscriptions s where s.user_id = auth.uid() order by s.created_at
$$;

revoke all on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text), public.push_my_devices() from public, anon;
grant execute on function public.push_subscribe(text, text, text, text), public.push_unsubscribe(text), public.push_my_devices() to authenticated;

-- ---------------------------------------------------------------------------
-- queue
-- ---------------------------------------------------------------------------
create table public.push_queue (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('message', 'mention', 'join', 'invite', 'occasion', 'festival', 'test')),
  title      text not null check (length(title) <= 120),
  body       text not null check (length(body) <= 240),
  url        text not null default '#/' check (url ~ '^#/' and length(url) <= 200),
  tag        text not null default '' check (length(tag) <= 80),
  queued_at  timestamptz not null default now(),
  sent_at    timestamptz
);
create index push_queue_due on public.push_queue (queued_at) where sent_at is null;
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon, authenticated;

-- is this kind switched on for this person, and do they have a device? (no prefs row = the defaults)
create function public.push_wanted(uid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_subscriptions where user_id = uid)
     and exists (select 1 from members where user_id = uid and status = 'active')
     and coalesce((select case k when 'message' then p.push_messages when 'mention' then p.push_mentions
                                  when 'join' then p.push_admin when 'invite' then p.push_admin
                                  when 'occasion' then p.push_occasions when 'festival' then p.push_festivals
                                  else true end
                     from member_prefs p where p.user_id = uid),
                  case k when 'festival' then false else true end)
$$;

create function public.push_enqueue(uid uuid, k text, t text, b text, u text, g text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null or not push_wanted(uid, k) then return; end if;
  insert into push_queue(user_id, kind, title, body, url, tag) values (uid, k, left(t, 120), left(b, 240), u, left(coalesce(g, ''), 80));
end $$;

-- first name of the person a login belongs to
create function public.push_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(p.given_name), ''), 'Someone') from members m join persons p on p.id = m.person_id where m.user_id = uid
$$;

revoke all on function public.push_wanted(uuid, text), public.push_enqueue(uuid, text, text, text, text, text), public.push_name(uuid) from public, anon, authenticated;

-- a private message: tell the other person who wrote, never what
create function public.push_on_dm() returns trigger
language plpgsql security definer set search_path = public as $$
declare c dm_conversations; other uuid; who text; whose text;
begin
  begin
    select * into c from dm_conversations where id = new.conversation_id;
    other := case when new.sender = c.user_a then c.user_b else c.user_a end;
    who := coalesce(push_name(new.sender), 'Someone');
    select person_id into whose from members where user_id = new.sender;
    perform push_enqueue(other, 'message', 'New message', who || ' sent you a message', '#/chat' || coalesce('/' || whose, ''), 'dm-' || new.conversation_id);
  exception when others then raise warning 'push (message): %', sqlerrm;   -- a notification must never stop a message being sent
  end;
  return null;
end $$;
create trigger dm_messages_push after insert on public.dm_messages for each row execute function public.push_on_dm();

-- an @-mention in Talk (the mention queue already holds only newly mentioned, joined members, never the author)
create function public.push_on_mention() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  begin
    select coalesce(nullif(trim(given_name), ''), 'Someone') into who from persons where id = new.by_person;
    perform push_enqueue(new.user_id, 'mention', 'Talk', coalesce(who, 'Someone') || ' mentioned you in Talk', '#/talk/' || new.thread_id, 'mention-' || new.thread_id);
  exception when others then raise warning 'push: %', sqlerrm;
  end;
  return null;
end $$;
create trigger mention_emails_push after insert on public.mention_emails for each row execute function public.push_on_mention();

-- a new request to join: every active steward and admin
create function public.push_on_join_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  begin
    for s in select user_id from members where status = 'active' and role in ('steward', 'admin') loop
      perform push_enqueue(s, 'join', 'Request to join', new.full_name || ' asked to join the family website', '#/admin/requests', 'join');
    end loop;
  exception when others then raise warning 'push: %', sqlerrm;
  end;
  return null;
end $$;
create trigger join_requests_push after insert on public.join_requests for each row execute function public.push_on_join_request();

-- a member's invitation waiting for approval: every active steward and admin
create function public.push_on_invitation() returns trigger
language plpgsql security definer set search_path = public as $$
declare s uuid; who text;
begin
  if new.approved_at is not null then return null; end if;
  begin
    who := coalesce(push_name(new.invited_by), 'A member');
    for s in select user_id from members where status = 'active' and role in ('steward', 'admin') loop
      perform push_enqueue(s, 'invite', 'Invitation to approve', who || ' invited a relative. Please check and approve.', '#/admin/requests', 'invite');
    end loop;
  exception when others then raise warning 'push: %', sqlerrm;
  end;
  return null;
end $$;
create trigger invitations_push after insert on public.invitations for each row execute function public.push_on_invitation();

revoke all on function public.push_on_dm(), public.push_on_mention(), public.push_on_join_request(), public.push_on_invitation() from public, anon, authenticated;

-- "Send me a test" (at most one a minute)
create function public.push_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'Only family members can do this.'; end if;
  if not exists (select 1 from push_subscriptions where user_id = auth.uid()) then raise exception 'Turn on notifications on this device first.'; end if;
  if exists (select 1 from push_queue where user_id = auth.uid() and kind = 'test' and queued_at > now() - interval '1 minute') then
    raise exception 'A test is already on its way. Give it a minute.';
  end if;
  insert into push_queue(user_id, kind, title, body, url, tag)
  values (auth.uid(), 'test', 'Notifications are on', 'This is how family news will reach you.', '#/privacy', 'test');
end $$;
revoke all on function public.push_test() from public, anon;
grant execute on function public.push_test() to authenticated;

-- ---------------------------------------------------------------------------
-- for the Worker (server key only)
-- ---------------------------------------------------------------------------
-- What to send now, one row per device. Quiet hours (10 pm–7 am India time) hold back everything except messages
-- and tests for people who keep them on. Old items (over 12 h) are dropped, and sent items older than 3 days removed.
create function public.push_due(lim int default 200)
returns table (qid bigint, sub_id uuid, endpoint text, p256dh text, auth text, title text, body text, url text, tag text, kind text)
language plpgsql security definer set search_path = public as $$
declare h int := extract(hour from (now() at time zone 'Asia/Kolkata'));
begin
  delete from push_queue q where q.sent_at < now() - interval '3 days';
  update push_queue q set sent_at = now() where q.sent_at is null and q.queued_at < now() - interval '12 hours';
  return query
    select q.id, s.id, s.endpoint, s.p256dh, s.auth, q.title, q.body, q.url, q.tag, q.kind
      from push_queue q
      join push_subscriptions s on s.user_id = q.user_id
      left join member_prefs p on p.user_id = q.user_id
     where q.sent_at is null
       and (q.kind in ('message', 'test') or not coalesce(p.push_quiet, true) or h between 7 and 21)
     order by q.queued_at
     limit lim;
end $$;

create function public.push_done(ids bigint[]) returns void
language sql security definer set search_path = public as $$
  update push_queue set sent_at = now() where id = any(ids) and sent_at is null
$$;

-- delivery result per device: gone (the browser dropped it) → remove; repeated failures → remove after 5
create function public.push_result(sid uuid, ok boolean, gone boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if gone then delete from push_subscriptions where id = sid; return; end if;
  if ok then update push_subscriptions set last_ok_at = now(), fail_count = 0 where id = sid;
  else
    update push_subscriptions set fail_count = fail_count + 1 where id = sid;
    delete from push_subscriptions where id = sid and fail_count >= 5;
  end if;
end $$;

-- the 7 am run: one notification to everyone who wants this kind
create function public.push_daily(k text, t text, b text, u text default '#/', g text default '') returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; uid uuid;
begin
  if k not in ('occasion', 'festival') then raise exception 'unknown kind'; end if;
  for uid in select distinct s.user_id from push_subscriptions s loop
    if push_wanted(uid, k) then
      insert into push_queue(user_id, kind, title, body, url, tag) values (uid, k, left(t, 120), left(b, 240), u, left(g, 80));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.push_due(int), public.push_done(bigint[]), public.push_result(uuid, boolean, boolean), public.push_daily(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.push_due(int), public.push_done(bigint[]), public.push_result(uuid, boolean, boolean), public.push_daily(text, text, text, text, text) to service_role;
commit;

-- ===================================================== 0031_announcements.sql
begin;
-- 0031: Notify everyone (admin announcements).
--
-- An admin writes a short notice ("New conversation: …") with a link inside the site. It appears at the top of
-- every member's bell, and goes as a phone notification to everyone who has notifications on and hasn't switched
-- off "Family news". The text is what the admin wrote for everyone to see; it never carries anyone's private data.
--
--   announcements        readable by members; written only through announce() (active admins, 6 a day)
--   member_prefs         push_news (on by default for people who turned notifications on)
--   push_queue           new kind 'news' (held back in quiet hours like everything except messages)

alter table public.member_prefs add column if not exists push_news boolean not null default true;

create table public.announcements (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (length(trim(title)) between 1 and 80),
  body           text not null default '' check (length(body) <= 200),
  url            text not null default '#/' check (url ~ '^#/[A-Za-z0-9/_\-]*$' and length(url) <= 120),
  created_by     uuid references auth.users(id) on delete set null default auth.uid(),
  created_person text references public.persons(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index announcements_recent on public.announcements (created_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon;
grant select on public.announcements to authenticated;
create policy announcements_read on public.announcements for select to authenticated using (is_member());
-- admins may remove one (a mistake); nobody edits
grant delete on public.announcements to authenticated;
create policy announcements_delete on public.announcements for delete to authenticated using (is_admin());
create trigger audit_announcements after insert or update or delete on public.announcements
  for each row execute function public.audit();

alter table public.push_queue drop constraint if exists push_queue_kind_check;
alter table public.push_queue add constraint push_queue_kind_check
  check (kind in ('message', 'mention', 'join', 'invite', 'occasion', 'festival', 'test', 'news'));

create or replace function public.push_wanted(uid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_subscriptions where user_id = uid)
     and exists (select 1 from members where user_id = uid and status = 'active')
     and coalesce((select case k when 'message' then p.push_messages when 'mention' then p.push_mentions
                                  when 'join' then p.push_admin when 'invite' then p.push_admin
                                  when 'occasion' then p.push_occasions when 'festival' then p.push_festivals
                                  when 'news' then p.push_news
                                  else true end
                     from member_prefs p where p.user_id = uid),
                  case k when 'festival' then false else true end)
$$;
revoke all on function public.push_wanted(uuid, text) from public, anon, authenticated;

-- Send a notice to everyone. Returns how many members will see it in the bell and how many get a phone notification.
create function public.announce(title text, body text default '', url text default '#/')
returns table (members int, phones int)
language plpgsql security definer set search_path = public as $$
declare a announcements; who text; uid uuid; n int := 0;
begin
  if not is_admin() then raise exception 'Only admins can notify everyone.'; end if;
  if (select count(*) from announcements x where x.created_by = auth.uid() and x.created_at > now() - interval '24 hours') >= 6 then
    raise exception 'You have sent 6 notices today. Try again tomorrow.';
  end if;
  insert into announcements(title, body, url, created_by, created_person)
  values (trim(announce.title), trim(coalesce(announce.body, '')), coalesce(nullif(trim(announce.url), ''), '#/'), auth.uid(), my_person_id())
  returning * into a;
  who := coalesce(push_name(auth.uid()), 'Family');
  for uid in select m.user_id from members m where m.status = 'active' loop
    if push_wanted(uid, 'news') then
      insert into push_queue(user_id, kind, title, body, url, tag)
      values (uid, 'news', left(a.title, 120), left(who || ': ' || coalesce(nullif(a.body, ''), 'Tap to have a look.'), 240), a.url, 'news-' || a.id);
      n := n + 1;
    end if;
  end loop;
  return query select (select count(*)::int from members m where m.status = 'active'), n;
end $$;
revoke all on function public.announce(text, text, text) from public, anon;
grant execute on function public.announce(text, text, text) to authenticated;

-- how many would get a phone notification right now (for the admin screen; numbers only)
create function public.announce_reach() returns table (members int, phones int)
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from members m where m.status = 'active'),
         (select count(*)::int from members m where m.status = 'active' and push_wanted(m.user_id, 'news'))
   where is_admin()
$$;
revoke all on function public.announce_reach() from public, anon;
grant execute on function public.announce_reach() to authenticated;
commit;

-- ===================================================== 0032_more_notifications.sql
begin;
-- 0032: more phone notifications, and notices to chosen people.
--
-- As before, notifications say WHO, never WHAT ("New details on Kavya's profile", never the details).
--
--   family   close family: someone close to you has new details on their profile (only details the family
--            or close family can see, and only while a living person's consent is active), at most one per
--            person every 6 hours
--   talk     a new conversation (everyone), and new replies in a conversation you started or replied in
--            (at most one per conversation an hour)
--   photo    new photos shared (at most one per person sharing every 2 hours)
--   tag      someone tagged you in a photo (asks you to approve or hide it); follows the Mentions switch
--   notices  announce() can now go to chosen people; only they see it in their bell

alter table public.member_prefs
  add column if not exists push_family boolean not null default true,
  add column if not exists push_talk   boolean not null default true,
  add column if not exists push_photos boolean not null default true;

alter table public.push_queue drop constraint if exists push_queue_kind_check;
alter table public.push_queue add constraint push_queue_kind_check
  check (kind in ('message', 'mention', 'join', 'invite', 'occasion', 'festival', 'test', 'news', 'family', 'talk', 'photo', 'tag'));

create or replace function public.push_wanted(uid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_subscriptions where user_id = uid)
     and exists (select 1 from members where user_id = uid and status = 'active')
     and coalesce((select case k when 'message' then p.push_messages when 'mention' then p.push_mentions when 'tag' then p.push_mentions
                                  when 'join' then p.push_admin when 'invite' then p.push_admin
                                  when 'occasion' then p.push_occasions when 'festival' then p.push_festivals
                                  when 'news' then p.push_news when 'family' then p.push_family
                                  when 'talk' then p.push_talk when 'photo' then p.push_photos
                                  else true end
                     from member_prefs p where p.user_id = uid),
                  case k when 'festival' then false else true end)
$$;
revoke all on function public.push_wanted(uuid, text) from public, anon, authenticated;

-- queue unless the same tag already went to this person within the window
create function public.push_once(uid uuid, k text, t text, b text, u text, g text, win interval) returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null or not push_wanted(uid, k) then return; end if;
  if exists (select 1 from push_queue q where q.user_id = uid and q.tag = g and q.queued_at > now() - win) then return; end if;
  insert into push_queue(user_id, kind, title, body, url, tag) values (uid, k, left(t, 120), left(b, 240), u, left(g, 80));
end $$;
revoke all on function public.push_once(uuid, text, text, text, text, text, interval) from public, anon, authenticated;

create function public.push_first(p text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(regexp_replace(given_name, '\s*\(.*\)', '')), ''), 'Someone') from persons where id = p
$$;
revoke all on function public.push_first(text) from public, anon, authenticated;

-- close family: new details on someone's profile
create function public.push_on_profile() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; who text; living boolean;
begin
  begin
    if new.visibility::text not in ('family', 'close') then return null; end if;
    if tg_op = 'UPDATE' and new.value is not distinct from old.value and new.visibility = old.visibility then return null; end if;
    select is_living into living from persons where id = new.person_id;
    if coalesce(living, false) and not exists (select 1 from consents where person_id = new.person_id and withdrawn_at is null) then return null; end if;
    who := push_first(new.person_id);
    for r in select m.user_id, m.person_id from members m
              where m.status = 'active' and m.person_id is not null and m.person_id <> new.person_id
                and m.user_id is distinct from auth.uid() and is_close(m.person_id, new.person_id) loop
      perform push_once(r.user_id, 'family', 'Family', 'New details on ' || who || '’s profile', '#/p/' || new.person_id, 'fam-' || new.person_id, interval '6 hours');
    end loop;
  exception when others then raise warning 'push (profile): %', sqlerrm;   -- never stop a profile being saved
  end;
  return null;
end $$;
create trigger profile_fields_push after insert or update on public.profile_fields for each row execute function public.push_on_profile();

-- Talk: a new conversation for everyone
create function public.push_on_thread() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  begin
    who := coalesce(push_first(new.author_person), push_name(new.author), 'Someone');
    for uid in select user_id from members where status = 'active' and user_id <> new.author loop
      perform push_once(uid, 'talk', 'Talk', who || ' started a new conversation', '#/talk/' || new.id, 'talk-' || new.id, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (thread): %', sqlerrm;
  end;
  return null;
end $$;
create trigger threads_push after insert on public.threads for each row execute function public.push_on_thread();

-- Talk: a reply, for the people in that conversation
create function public.push_on_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  begin
    who := coalesce(push_first(new.author_person), push_name(new.author), 'Someone');
    for uid in select distinct x from (
                 select t.author as x from threads t where t.id = new.thread_id
                 union select p.author from thread_posts p where p.thread_id = new.thread_id) s
               where x is not null and x <> new.author loop
      perform push_once(uid, 'talk', 'Talk', who || ' replied in a conversation you’re in', '#/talk/' || new.thread_id, 'reply-' || new.thread_id, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (reply): %', sqlerrm;
  end;
  return null;
end $$;
create trigger thread_posts_push after insert on public.thread_posts for each row execute function public.push_on_post();

-- Photos: new photos shared
create function public.push_on_photo() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  begin
    who := coalesce(push_name(new.uploaded_by), 'Someone');
    for uid in select user_id from members where status = 'active' and user_id <> new.uploaded_by loop
      perform push_once(uid, 'photo', 'Photos', who || ' shared new family photos', '#/photos', 'photos-' || new.uploaded_by, interval '2 hours');
    end loop;
  exception when others then raise warning 'push (photo): %', sqlerrm;
  end;
  return null;
end $$;
create trigger photos_push after insert on public.photos for each row execute function public.push_on_photo();

-- Photos: you were tagged (waiting for you to approve or hide it)
create function public.push_on_tag() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  if new.status <> 'pending' then return null; end if;
  begin
    who := coalesce(push_name(new.tagged_by), 'Someone');
    for uid in select user_id from members where status = 'active' and person_id = new.person_id and user_id <> new.tagged_by loop
      perform push_once(uid, 'tag', 'Photos', who || ' tagged you in a photo. Approve it or hide it.', '#/photos/' || new.photo_id, 'tag-' || new.photo_id, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (tag): %', sqlerrm;
  end;
  return null;
end $$;
create trigger photo_tags_push after insert on public.photo_tags for each row execute function public.push_on_tag();

revoke all on function public.push_on_profile(), public.push_on_thread(), public.push_on_post(), public.push_on_photo(), public.push_on_tag() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- notices to chosen people
-- ---------------------------------------------------------------------------
alter table public.announcements add column if not exists to_persons text[];   -- null = everyone
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to authenticated
  using (is_member() and (to_persons is null or my_person_id() = any(to_persons) or created_by = auth.uid()));

drop function if exists public.announce(text, text, text);
create function public.announce(title text, body text default '', url text default '#/', to_persons text[] default null)
returns table (members int, phones int)
language plpgsql security definer set search_path = public as $$
declare a announcements; who text; uid uuid; n int := 0; m int := 0; pick text[];
begin
  if not is_admin() then raise exception 'Only admins can send notices.'; end if;
  if (select count(*) from announcements x where x.created_by = auth.uid() and x.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You have sent 10 notices today. Try again tomorrow.';
  end if;
  pick := case when announce.to_persons is null or cardinality(announce.to_persons) = 0 then null
               else (select array_agg(distinct x) from unnest(announce.to_persons) x where exists (select 1 from members mm where mm.person_id = x and mm.status = 'active')) end;
  if announce.to_persons is not null and cardinality(announce.to_persons) > 0 and pick is null then
    raise exception 'None of the people you picked have joined yet.';
  end if;
  insert into announcements(title, body, url, created_by, created_person, to_persons)
  values (trim(announce.title), trim(coalesce(announce.body, '')), coalesce(nullif(trim(announce.url), ''), '#/'), auth.uid(), my_person_id(), pick)
  returning * into a;
  who := coalesce(push_name(auth.uid()), 'Family');
  for uid in select mm.user_id from members mm where mm.status = 'active' and (pick is null or mm.person_id = any(pick)) loop
    m := m + 1;
    if push_wanted(uid, 'news') then
      insert into push_queue(user_id, kind, title, body, url, tag)
      values (uid, 'news', left(a.title, 120), left(who || ': ' || coalesce(nullif(a.body, ''), 'Tap to have a look.'), 240), a.url, 'news-' || a.id);
      n := n + 1;
    end if;
  end loop;
  return query select m, n;
end $$;
revoke all on function public.announce(text, text, text, text[]) from public, anon;
grant execute on function public.announce(text, text, text, text[]) to authenticated;

-- how many of these people (or everyone) would get a phone notification right now; counts only, admins only
drop function if exists public.announce_reach();
create function public.announce_reach(to_persons text[] default null) returns table (members int, phones int)
language sql stable security definer set search_path = public as $$
  select count(*)::int, count(*) filter (where push_wanted(m.user_id, 'news'))::int
    from members m
   where is_admin() and m.status = 'active'
     and (announce_reach.to_persons is null or cardinality(announce_reach.to_persons) = 0 or m.person_id = any(announce_reach.to_persons))
$$;
revoke all on function public.announce_reach(text[]) from public, anon;
grant execute on function public.announce_reach(text[]) to authenticated;
commit;

-- ===================================================== 0033_app_installed.sql
begin;
-- 0033: who has the app on their home screen.
-- The site notes the first time someone opens it from their home screen (member_prefs.app_at, their own row),
-- so Admin → Members & roles can show who still needs a hand. A date only; admins only, via member_activity().

alter table public.member_prefs add column if not exists app_at timestamptz;

drop function if exists public.member_activity();
create function public.member_activity()
returns table (user_id uuid, last_sign_in_at timestamptz, welcome_sent_at timestamptz, app_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.last_sign_in_at, w.sent_at, p.app_at
    from members m
    join auth.users u on u.id = m.user_id
    left join welcome_emails w on w.user_id = m.user_id
    left join member_prefs p on p.user_id = m.user_id
   where is_admin()
$$;
revoke all on function public.member_activity() from public, anon;
grant execute on function public.member_activity() to authenticated;
commit;

-- ===================================================== 0034_under_18_accounts.sql
begin;
-- 0034: children under 18 can have their own account, with a parent checking first (design decision),
-- following India's Digital Personal Data Protection Act for children: verifiable parental consent, no tracking or
-- behavioural monitoring of children, and nothing of theirs shared without the parent's OK.
--
--   joining      approve_join() and invitations no longer refuse under-18s
--   consent      only a parent (or a named manager, or an admin) gives or withdraws a child's consent; never the child
--   their own    a child sees all of their own details, but can't change them directly
--   drafts       anything a child adds (a profile detail, a conversation, a reply, a photo) goes into child_drafts,
--                seen only by the child and whoever can consent for them; once a parent approves it is published
--                under the child's name; declined (or approved) drafts keep no copy of the content
--   blocked      under-18s can't post, upload, tag or edit directly; reactions and private messages work as before
--   no tracking  under-18s are never shown as online or last seen and their presence isn't recorded;
--                writing help (AI) isn't offered to them
--   contact      still no phone, email or address for under-18s (invariant 5)

create or replace function public.am_minor() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and is_member() and is_minor(my_person_id())
$$;
-- who a post or photo is published as: the child, while a parent approves it inside child_decide(); otherwise the caller
create or replace function public.acting_author() returns uuid
language sql stable as $$
  select coalesce(nullif(current_setting('fam.as_author', true), '')::uuid, auth.uid())
$$;
create or replace function public.person_of(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select person_id from members where user_id = uid
$$;
revoke all on function public.am_minor(), public.acting_author(), public.person_of(uuid) from public, anon;
grant execute on function public.am_minor(), public.acting_author() to authenticated;

-- consent: a child never consents for themselves
create or replace function public.can_consent(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or (
    is_member() and (
      (my_person_id() = p and not is_minor(p))
      or (is_minor(p) and exists (select 1 from parent_links where child_id = p and parent_id = my_person_id()))
      or (exists (select 1 from persons where id = p and not is_living)
          and exists (select 1 from parent_links where parent_id = p and child_id = my_person_id()))
      or exists (select 1 from managers where person_id = p and manager_person_id = my_person_id())
    )
  )
$$;

-- everyone sees their own details (a child included, though they can't change them)
create or replace function public.can_see(p text, vis public.visibility) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when can_manage(p) then true
    when not is_member() then false
    when my_person_id() = p then true
    when exists (select 1 from persons where id = p and is_living) and not has_consent(p) then false
    when vis = 'family' then true
    when vis = 'close' then is_close(my_person_id(), p)
    else false
  end
$$;

create or replace function public.approve_join(req uuid, person text) returns void
language plpgsql security definer set search_path = public as $$
declare r join_requests%rowtype;
begin
  if not is_steward() then raise exception 'Only a family steward or admin can approve requests.'; end if;
  select * into r from join_requests where id = req for update;
  if not found or r.status <> 'pending' then raise exception 'This request has already been handled.'; end if;
  if not exists (select 1 from persons where id = person and is_living) then raise exception 'Choose a living relative from the tree.'; end if;
  if exists (select 1 from members where person_id = person) then raise exception 'Someone has already joined as this person.'; end if;
  if exists (select 1 from members where user_id = r.user_id) then raise exception 'They have already joined.'; end if;
  if r.email = '' then raise exception 'This request has no email address.'; end if;
  delete from invitations where accepted_at is null and (person_id = person or email = r.email);
  insert into invitations (email, person_id, role) values (r.email, person, 'member');
  perform accept_invitation(r.user_id, r.email);
  update join_requests set status = 'approved', person_id = person, decided_by = auth.uid(), decided_at = now(), phone = null where id = req;
end $$;

create or replace function public.invitations_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.invited_by := auth.uid();
  new.created_at := now();
  new.accepted_at := null;
  new.notified_at := null;
  new.code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  -- stewards and admins vouch for the email themselves; a member's invitation waits for one of them
  if is_steward() then new.approved_at := now(); new.approved_by := auth.uid();
  else new.approved_at := null; new.approved_by := null; end if;
  if is_admin() then return new; end if;
  if not is_member() then raise exception 'Only family members can invite.'; end if;
  if new.role <> 'member' then raise exception 'Only a family admin can invite another admin.'; end if;
  if new.person_id is null then raise exception 'Choose who you are inviting from the family tree.'; end if;
  if not exists (select 1 from persons where id = new.person_id and is_living) then
    raise exception 'You can only invite living relatives.'; end if;
  if exists (select 1 from members where person_id = new.person_id) then raise exception 'They have already joined.'; end if;
  if exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'Someone has already invited them.'; end if;
  if (select count(*) from invitations where invited_by = auth.uid() and accepted_at is null) >= 25 then
    raise exception 'You have 25 invitations waiting. Please wait for some to be accepted first.'; end if;
  return new;
end $$;


-- ---------------------------------------------------------------------------
-- under-18s can't post, upload, tag or edit directly; approved drafts are published as the child
-- ---------------------------------------------------------------------------
create or replace function public.threads_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if am_minor() then raise exception 'A parent checks what you write first. Your post has been kept for them to see.'; end if;
  if tg_op = 'INSERT' then
    new.author := acting_author(); new.author_person := coalesce(person_of(new.author), my_person_id()); new.created_at := now();
    new.last_activity_at := now(); new.edited_at := null; new.reply_count := 0;
    if not is_admin() then new.pinned := false; new.locked := false; end if;
  else
    new.author := old.author; new.author_person := old.author_person; new.created_at := old.created_at;
    if current_setting('talk.internal', true) is distinct from 'on' then
      new.reply_count := old.reply_count; new.last_activity_at := old.last_activity_at;
      if not is_admin() then new.pinned := old.pinned; new.locked := old.locked; end if;
      if new.title is distinct from old.title or new.body is distinct from old.body or new.category is distinct from old.category then
        new.edited_at := now();
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.posts_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if am_minor() then raise exception 'A parent checks what you write first. Your reply has been kept for them to see.'; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from threads where id = new.thread_id and locked) and not is_admin() then
      raise exception 'This conversation is closed for replies.';
    end if;
    if new.reply_to is not null and not exists (select 1 from thread_posts where id = new.reply_to and thread_id = new.thread_id) then
      new.reply_to := null;
    end if;
    new.author := acting_author(); new.author_person := coalesce(person_of(new.author), my_person_id()); new.created_at := now(); new.edited_at := null;
  else
    new.author := old.author; new.author_person := old.author_person; new.created_at := old.created_at;
    new.thread_id := old.thread_id; new.reply_to := old.reply_to;
    if new.body is distinct from old.body then new.edited_at := now(); end if;
  end if;
  return new;
end $$;

create or replace function public.photos_stamp() returns trigger
language plpgsql as $$
begin
  if am_minor() then raise exception 'A parent checks photos first. Your photo has been kept for them to see.'; end if;
  if tg_op = 'INSERT' then new.uploaded_by := acting_author(); new.created_at := now();
  else new.uploaded_by := old.uploaded_by; new.created_at := old.created_at; new.path := old.path; end if;
  return new;
end $$;

create or replace function public.photo_tags_new() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := my_person_id();
begin
  if am_minor() then raise exception 'Ask a parent to tag people in photos.'; end if;
  new.tagged_by := auth.uid();
  new.created_at := now();
  if new.person_id = me
     or exists (select 1 from persons where id = new.person_id and not is_living)
     or (is_minor(new.person_id) and exists (select 1 from parent_links where child_id = new.person_id and parent_id = me))
     or (is_admin() and not exists (select 1 from members where person_id = new.person_id and status = 'active'))
  then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
  else new.status := 'pending'; new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- drafts waiting for a parent
-- ---------------------------------------------------------------------------
create table public.child_drafts (
  id           uuid primary key default gen_random_uuid(),
  child_user   uuid not null references auth.users(id) on delete cascade,
  child_person text not null references public.persons(id) on delete cascade,
  kind         text not null check (kind in ('detail', 'thread', 'reply', 'photo')),
  payload      jsonb not null default '{}' check (length(payload::text) <= 12000),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  decision     text check (decision in ('approved', 'declined', 'withdrawn'))
);
create index child_drafts_person on public.child_drafts (child_person) where decided_at is null;
alter table public.child_drafts enable row level security;
revoke all on public.child_drafts from public, anon;
grant select on public.child_drafts to authenticated;
-- the child and whoever can consent for them (never the child's consent for themselves: can_consent is false for a minor's own row)
create policy child_drafts_read on public.child_drafts for select to authenticated
  using (child_user = auth.uid() or (can_consent(child_person) and my_person_id() is distinct from child_person));
create trigger audit_child_drafts after insert or update or delete on public.child_drafts
  for each row execute function public.audit();

alter table public.push_queue drop constraint if exists push_queue_kind_check;
alter table public.push_queue add constraint push_queue_kind_check
  check (kind in ('message', 'mention', 'join', 'invite', 'occasion', 'festival', 'test', 'news', 'family', 'talk', 'photo', 'tag', 'child'));

-- the parents (and managers) to ask about a child: joined, active members who can consent for them
create or replace function public.child_guardians(p text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.user_id from members m
   where m.status = 'active' and m.person_id is not null and m.person_id <> p
     and (exists (select 1 from parent_links l where l.child_id = p and l.parent_id = m.person_id)
          or exists (select 1 from managers g where g.person_id = p and g.manager_person_id = m.person_id))
$$;
revoke all on function public.child_guardians(text) from public, anon, authenticated;

-- a child sends something for a parent to check
create function public.child_submit(kind text, payload jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := my_person_id(); d uuid; who text; g uuid; f text;
begin
  if not am_minor() then raise exception 'Only for family members under 18.'; end if;
  if (select count(*) from child_drafts x where x.child_user = auth.uid() and x.decided_at is null) >= 30 then
    raise exception 'You have 30 things waiting for a parent. Ask them to have a look first.';
  end if;
  if kind = 'detail' then
    f := payload->>'field';
    if f is null or length(f) > 40 then raise exception 'Which detail?'; end if;
    if is_contact_field(f) then raise exception 'Phone numbers, emails and addresses aren’t kept for anyone under 18.'; end if;
    if coalesce(payload->>'visibility', 'family') not in ('family', 'close', 'private') then raise exception 'Choose who can see it.'; end if;
    if length(coalesce(payload->>'value', '')) > 4000 then raise exception 'That’s too long.'; end if;
  elsif kind = 'thread' then
    if length(btrim(coalesce(payload->>'title', ''))) < 3 or length(coalesce(payload->>'body', '')) < 1 then raise exception 'Add a title and a message.'; end if;
  elsif kind = 'reply' then
    if not exists (select 1 from threads t where t.id = (payload->>'thread_id')::uuid and not t.locked) then raise exception 'That conversation is closed or gone.'; end if;
    if length(coalesce(payload->>'body', '')) < 1 then raise exception 'Write your reply first.'; end if;
  elsif kind = 'photo' then
    if coalesce(payload->>'path', '') !~ '^album/[A-Za-z0-9-]+\.jpg$' then raise exception 'Choose a photo first.'; end if;
  else raise exception 'Unknown kind.';
  end if;
  insert into child_drafts(child_user, child_person, kind, payload) values (auth.uid(), me, kind, payload) returning id into d;
  begin
    who := coalesce(push_first(me), 'Your child');
    for g in select child_guardians(me) loop
      perform push_once(g, 'child', 'Waiting for your OK', who || ' added something for the family. Please check it.', '#/child', 'child-' || me, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (child): %', sqlerrm;
  end;
  return d;
end $$;

-- a parent approves (it's published under the child's name) or declines; either way the draft keeps no content
create function public.child_decide(draft uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d child_drafts; v public.visibility;
begin
  select * into d from child_drafts where id = draft for update;
  if not found or d.decided_at is not null then raise exception 'This has already been handled.'; end if;
  if not can_consent(d.child_person) or my_person_id() is not distinct from d.child_person then
    raise exception 'Only a parent can approve this.';
  end if;
  if approve then
    perform set_config('fam.as_author', d.child_user::text, true);
    if d.kind = 'detail' then
      if is_contact_field(d.payload->>'field') then raise exception 'Contact details aren’t kept for anyone under 18.'; end if;
      v := coalesce(d.payload->>'visibility', 'family')::public.visibility;
      if coalesce((d.payload->>'remove')::boolean, false) or btrim(coalesce(d.payload->>'value', '')) = '' then
        delete from profile_fields where person_id = d.child_person and field = d.payload->>'field';
      else
        insert into profile_fields(person_id, field, value, visibility) values (d.child_person, d.payload->>'field', btrim(d.payload->>'value'), v)
          on conflict (person_id, field) do update set value = excluded.value, visibility = excluded.visibility;
      end if;
    elsif d.kind = 'thread' then
      insert into threads(title, body, category) values (btrim(d.payload->>'title'), d.payload->>'body', coalesce(nullif(d.payload->>'category', ''), 'general'));
    elsif d.kind = 'reply' then
      insert into thread_posts(thread_id, body, reply_to) values ((d.payload->>'thread_id')::uuid, d.payload->>'body', nullif(d.payload->>'reply_to', '')::uuid);
    elsif d.kind = 'photo' then
      insert into photos(path, caption, taken_year) values (d.payload->>'path', nullif(d.payload->>'caption', ''), nullif(d.payload->>'taken_year', '')::int);
    end if;
    perform set_config('fam.as_author', '', true);
  end if;
  update child_drafts set decided_at = now(), decided_by = auth.uid(), decision = case when approve then 'approved' else 'declined' end,
         payload = jsonb_build_object('summary', case d.kind when 'detail' then coalesce(d.payload->>'field', '') when 'thread' then left(coalesce(d.payload->>'title', ''), 80) else '' end)
   where id = draft;
  if not approve and d.kind = 'photo' then
    begin   -- the declined picture goes too (it was never readable by anyone else: no photos row points at it)
      delete from storage.objects where bucket_id = 'photos' and name = d.payload->>'path';
    exception when others then raise warning 'child photo cleanup: %', sqlerrm;
    end;
  end if;
end $$;

-- the child changes their mind
create function public.child_withdraw(draft uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d child_drafts;
begin
  select * into d from child_drafts where id = draft and child_user = auth.uid() and decided_at is null for update;
  if not found then raise exception 'This has already been handled.'; end if;
  update child_drafts set decided_at = now(), decided_by = auth.uid(), decision = 'withdrawn', payload = '{}' where id = draft;
  if d.kind = 'photo' then
    begin delete from storage.objects where bucket_id = 'photos' and name = d.payload->>'path';
    exception when others then raise warning 'child photo cleanup: %', sqlerrm; end;
  end if;
end $$;

revoke all on function public.child_submit(text, jsonb), public.child_decide(uuid, boolean), public.child_withdraw(uuid) from public, anon;
grant execute on function public.child_submit(text, jsonb), public.child_decide(uuid, boolean), public.child_withdraw(uuid) to authenticated;

-- a parent can see a child's waiting photo (and the child their own) before it is published
create policy album_read_child_draft on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = 'album'
         and exists (select 1 from public.child_drafts d where d.decided_at is null and d.kind = 'photo' and d.payload->>'path' = name
                       and (d.child_user = auth.uid() or (public.can_consent(d.child_person) and public.my_person_id() is distinct from d.child_person))));

-- a child joins: their parents are asked to give consent
create function public.push_on_child_join() returns trigger
language plpgsql security definer set search_path = public as $$
declare g uuid; who text;
begin
  if new.status <> 'active' or new.person_id is null or not is_minor(new.person_id) then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'active' and old.person_id is not distinct from new.person_id then return null; end if;
  begin
    who := coalesce(push_first(new.person_id), 'Your child');
    for g in select child_guardians(new.person_id) loop
      perform push_once(g, 'child', 'Family', who || ' joined the family website. Please give your consent.', '#/p/' || new.person_id, 'childjoin-' || new.person_id, interval '1 day');
    end loop;
  exception when others then raise warning 'push (child join): %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.push_on_child_join() from public, anon, authenticated;
create trigger members_child_join after insert or update of status, person_id on public.members
  for each row execute function public.push_on_child_join();

-- ---------------------------------------------------------------------------
-- no tracking of children: no presence recorded or shown; no AI writing help
-- ---------------------------------------------------------------------------
create or replace function public.heartbeat(here boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare people jsonb; unread int; kid boolean := am_minor();
begin
  if not is_member() then raise exception 'Only family members.'; end if;
  if here and not kid then
    insert into member_presence(user_id, last_seen_at) values (auth.uid(), now())
      on conflict (user_id) do update set last_seen_at = now();
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('p', m.person_id,
           'seen', case when not kid and not is_minor(m.person_id) and coalesce(mp.show_online, true) and coalesce(me.show_online, true) then pr.last_seen_at end,
           'h', kid or is_minor(m.person_id) or not (coalesce(mp.show_online, true) and coalesce(me.show_online, true)))), '[]')
    into people
    from members m
    left join member_presence pr on pr.user_id = m.user_id
    left join member_prefs mp on mp.user_id = m.user_id
    left join member_prefs me on me.user_id = auth.uid()
   where m.status = 'active' and m.person_id is not null and m.user_id <> auth.uid();
  select coalesce(sum(l.unread), 0)::int into unread from dm_list() l;
  return jsonb_build_object('people', people, 'unread', unread, 'now', now());
end $$;

create or replace function public.ai_allow(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int; used int; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not is_member() then raise exception 'Only family members who have joined can use writing help.'; end if;
  if am_minor() then raise exception 'Writing help isn’t available for anyone under 18.'; end if;
  lim := case what when 'rewrite' then 60 when 'voice' then 40 else null end;
  if lim is null then raise exception 'Unknown kind of writing help.'; end if;
  insert into ai_usage(user_id, day, kind, n) values (auth.uid(), today, what, 1)
  on conflict (user_id, day, kind) do update set n = ai_usage.n + 1
  where ai_usage.n < lim
  returning n into used;
  if used is null then
    raise exception 'You’ve used writing help a lot today. It will be ready again tomorrow.';
  end if;
  return lim - used;
end $$;
commit;

-- ===================================================== 0035_no_duplicate_invitations.sql
begin;
-- 0035: no duplicate invitations (an admin once sent two to the same person by accident).
-- Admins used to skip the checks, so a second invitation for the same person went through. Now nobody can invite
-- someone who has joined or who already has an invitation waiting. Exact duplicates already accepted (same person,
-- same email) are removed, keeping the first; the audit log keeps a record of the removal.

create or replace function public.invitations_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.invited_by := auth.uid();
  new.created_at := now();
  new.accepted_at := null;
  new.notified_at := null;
  new.code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  -- stewards and admins vouch for the email themselves; a member's invitation waits for one of them
  if is_steward() then new.approved_at := now(); new.approved_by := auth.uid();
  else new.approved_at := null; new.approved_by := null; end if;
  -- everyone, admins too: no second invitation for someone who has joined or already has one waiting (0035)
  if new.person_id is not null and exists (select 1 from members where person_id = new.person_id) then
    raise exception 'They have already joined.'; end if;
  if new.person_id is not null and exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'They already have an invitation waiting. Use Share or Resend on it instead.'; end if;
  if is_admin() then return new; end if;
  if not is_member() then raise exception 'Only family members can invite.'; end if;
  if new.role <> 'member' then raise exception 'Only a family admin can invite another admin.'; end if;
  if new.person_id is null then raise exception 'Choose who you are inviting from the family tree.'; end if;
  if not exists (select 1 from persons where id = new.person_id and is_living) then
    raise exception 'You can only invite living relatives.'; end if;
  if exists (select 1 from members where person_id = new.person_id) then raise exception 'They have already joined.'; end if;
  if exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'Someone has already invited them.'; end if;
  if (select count(*) from invitations where invited_by = auth.uid() and accepted_at is null) >= 25 then
    raise exception 'You have 25 invitations waiting. Please wait for some to be accepted first.'; end if;
  return new;
end $$;

delete from public.invitations a
 using public.invitations b
 where a.person_id = b.person_id and lower(a.email) = lower(b.email)
   and a.accepted_at is not null and b.accepted_at is not null
   and (a.created_at, a.id::text) > (b.created_at, b.id::text);
commit;

-- ===================================================== 0036_family_admin_contact.sql
begin;
-- 0036: the site's own admin login (an active admin with no place in the tree) becomes a contact
-- called "Family Admin" in Messages. Conversations with it use the address 'site' instead of a person id.
-- It is not a person: it never appears in the tree, counts, presence or the bell.

-- the family admin login: the earliest active admin who isn't linked to anyone in the tree
create function public.site_admin_uid() returns uuid
language sql stable security definer set search_path = public as $$
  select m.user_id from members m
   where m.role = 'admin' and m.status = 'active' and m.person_id is null
     and (is_member() or auth.uid() is null)
   order by m.created_at limit 1
$$;
revoke all on function public.site_admin_uid() from public, anon;
grant execute on function public.site_admin_uid() to authenticated;

-- open a conversation with someone who has joined, or with 'site' (the Family Admin)
create or replace function public.dm_open(person text) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid; a uuid; b uuid; cid uuid;
begin
  if not is_member() then raise exception 'Only family members can send messages.'; end if;
  if person = 'site' then
    other := site_admin_uid();
    if other is null then raise exception 'There’s no family admin account to message.'; end if;
  else
    select user_id into other from members where person_id = person and status = 'active' limit 1;
    if other is null then raise exception 'They haven’t joined the site yet, so they can’t get messages. Invite them first.'; end if;
  end if;
  if other = auth.uid() then raise exception 'That’s you.'; end if;
  a := least(other, auth.uid()); b := greatest(other, auth.uid());
  select id into cid from dm_conversations where user_a = a and user_b = b;
  if cid is null then
    insert into dm_conversations(user_a, user_b) values (a, b) returning id into cid;
  end if;
  return cid;
end $$;

-- same as before, but the Family Admin shows as 'site'
create or replace function public.dm_list()
returns table (id uuid, other_person text, last_message_at timestamptz, last_body text, last_from_me boolean, unread int, other_read_at timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id,
         coalesce((select m.person_id from members m where m.user_id = case when d.user_a = auth.uid() then d.user_b else d.user_a end),
                  case when site_admin_uid() = case when d.user_a = auth.uid() then d.user_b else d.user_a end then 'site' end),
         d.last_message_at,
         (select left(x.body, 140) from dm_messages x where x.conversation_id = d.id order by x.created_at desc limit 1),
         (select x.sender = auth.uid() from dm_messages x where x.conversation_id = d.id order by x.created_at desc limit 1),
         (select count(*)::int from dm_messages x where x.conversation_id = d.id and x.sender <> auth.uid()
            and x.created_at > case when d.user_a = auth.uid() then d.a_read_at else d.b_read_at end),
         case when d.user_a = auth.uid() then d.b_read_at else d.a_read_at end
    from dm_conversations d
   where is_member() and auth.uid() in (d.user_a, d.user_b)
   order by coalesce(d.last_message_at, d.created_at) desc
$$;

-- phone notifications name the Family Admin and open its conversation
create or replace function public.push_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(trim(p.given_name), '') from members m join persons p on p.id = m.person_id where m.user_id = uid),
    case when uid = site_admin_uid() then 'Family Admin' end)
$$;
revoke all on function public.push_name(uuid) from public, anon, authenticated;

create or replace function public.push_on_dm() returns trigger
language plpgsql security definer set search_path = public as $$
declare c dm_conversations; other uuid; who text; whose text;
begin
  begin
    select * into c from dm_conversations where id = new.conversation_id;
    other := case when new.sender = c.user_a then c.user_b else c.user_a end;
    who := coalesce(push_name(new.sender), 'Someone');
    select person_id into whose from members where user_id = new.sender;
    if whose is null and new.sender = site_admin_uid() then whose := 'site'; end if;
    perform push_enqueue(other, 'message', 'New message', who || ' sent you a message', '#/chat' || coalesce('/' || whose, ''), 'dm-' || new.conversation_id);
  exception when others then raise warning 'push (message): %', sqlerrm;
  end;
  return null;
end $$;
commit;

-- ===================================================== 0037_joined_means_signed_in.sql
begin;
-- 0037: "X joined the family website" only once X has actually signed in.
-- Sending someone a sign-in link creates their login (and member row) before they open it,
-- so members.created_at is not when they joined. We now keep the first sign-in time.

alter table public.members add column if not exists first_signin_at timestamptz;

-- existing members who have signed in: their member row date (no flood of old "joined" items)
update public.members m set first_signin_at = m.created_at
  from auth.users u where u.id = m.user_id and u.last_sign_in_at is not null and m.first_signin_at is null;

-- from now on: the first sign-in after the member row exists
create function public.note_first_signin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at then
    update members set first_signin_at = new.last_sign_in_at where user_id = new.id and first_signin_at is null;
  end if;
  return new;
exception when others then
  raise warning 'first sign-in: %', sqlerrm;   -- never stop a sign-in
  return new;
end $$;
revoke all on function public.note_first_signin() from public, anon, authenticated;
drop trigger if exists members_first_signin on auth.users;
create trigger members_first_signin after update of last_sign_in_at on auth.users
  for each row execute function public.note_first_signin();

-- a member row made for someone who already signed in (a join request approved later): joined now
create function public.member_first_signin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.first_signin_at is null and exists (select 1 from auth.users u where u.id = new.user_id and u.last_sign_in_at is not null) then
    new.first_signin_at := now();
  end if;
  return new;
end $$;
revoke all on function public.member_first_signin() from public, anon, authenticated;
create trigger members_first_signin_ins before insert on public.members
  for each row execute function public.member_first_signin();

create or replace function public.recent_joins() returns table (person_id text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select person_id, first_signin_at from members
  where status = 'active' and person_id is not null and is_member()
    and first_signin_at > now() - interval '60 days'
$$;
commit;

-- ===================================================== 0038_close_family_tree_edits.sql
begin;
-- 0038: every member can correct the tree details (name, gender, birth year, passing) of themselves and their
-- close family (household, parents, children, brothers and sisters: is_close). Stewards and admins still edit anyone.
-- Members only change those fields; adding or removing people and relationships stays with stewards/admins.

create function public.can_edit_tree(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_steward()
      or (is_member() and not am_minor() and my_person_id() is not null and is_close(my_person_id(), p))
$$;
revoke all on function public.can_edit_tree(text) from public, anon;
grant execute on function public.can_edit_tree(text) to authenticated;

create policy persons_close_update on public.persons for update to authenticated
  using (can_edit_tree(id)) with check (can_edit_tree(id));

-- what a member (not a steward) may change, and what they may not
create function public.persons_member_edit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_steward() then return new; end if;
  if new.id is distinct from old.id or new.sort_key is distinct from old.sort_key
     or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception 'You can change names, birth year and passing. Ask a steward to change anything else.';
  end if;
  if old.is_living and not new.is_living and has_joined(old.id) then
    raise exception 'Someone who has joined the site can only be marked as passed away by a steward or admin. Please let one of them know.';
  end if;
  return new;
end $$;
revoke all on function public.persons_member_edit_guard() from public, anon, authenticated;
create trigger persons_member_edit_guard before update on public.persons
  for each row execute function public.persons_member_edit_guard();
commit;

-- ===================================================== 0039_signed_in_people.sql
begin;
-- 0039: who has actually signed in (first_signin_at, 0037), for the "who's on the site" view of the Family tree.
-- Person ids only, members only, like joined_people().
create function public.signed_in_people() returns setof text
language sql stable security definer set search_path = public as $$
  select person_id from members
   where status = 'active' and person_id is not null and first_signin_at is not null and is_member()
$$;
revoke all on function public.signed_in_people() from public, anon;
grant execute on function public.signed_in_people() to authenticated;
commit;

-- ===================================================== 0040_engagement.sql
begin;
-- 0040: engagement milestone. engagement = the date (YYYYMMDD, 00 for unknown parts, like the other milestones);
-- engaged_to = the fiancé(e)'s name as free text, since they are usually not in the tree yet.
-- Both are ordinary profile_fields rows: their own visibility (default family), shown only while consent is active.
alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam',
  'engagement', 'engaged_to'));
alter table public.profile_fields drop constraint if exists profile_fields_milestone_format;
alter table public.profile_fields add constraint profile_fields_milestone_format check (
  field not in ('upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam', 'engagement') or value ~ '^[0-9]{8}$');
alter table public.profile_fields drop constraint if exists profile_fields_engaged_to_len;
alter table public.profile_fields add constraint profile_fields_engaged_to_len check (field <> 'engaged_to' or char_length(value) <= 120);
commit;

-- ===================================================== 0041_engaged_couples.sql
begin;
-- 0041: engaged couples. partnerships.kind already allows 'engaged'; this adds the way to set it.
-- set_couple(a, b, status, on_date, at_place): status 'married' or 'engaged'; on_date is the wedding date for a married
-- couple and the engagement date for an engaged one (partnerships.start_date). The couple, whoever looks after either
-- profile, and stewards/admins may call it. Audited by the partnerships triggers.
create function public.set_couple(a text, b text, status text, on_date text, at_place text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member() or not (can_manage(a) or can_manage(b) or is_steward()) then
    raise exception 'Only the couple (or someone who looks after their profile) can change this.';
  end if;
  if status not in ('married', 'engaged') then raise exception 'Choose married or engaged.'; end if;
  if on_date is not null and on_date !~ '^[0-9]{4}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' then
    raise exception 'Please give the date as a full date.';
  end if;
  update partnerships set kind = status, start_date = on_date, place = nullif(btrim(left(at_place, 120)), '')
  where least(person_a, person_b) = least(a, b) and greatest(person_a, person_b) = greatest(a, b) and kind in ('married', 'engaged');
  if not found then raise exception 'They aren’t linked as a couple in the tree. Ask a steward to add them first.'; end if;
end $$;
revoke all on function public.set_couple(text, text, text, text, text) from public, anon;
grant execute on function public.set_couple(text, text, text, text, text) to authenticated;
commit;

-- ===================================================== 0042_relationship_status.sql
begin;
-- 0042: relationship status.
-- 1. Personal status: profile field marital_status, its own visibility (default family), shown only while consent is active.
--    single | alliance (looking for an alliance) | engaged | married | separated | divorced | widowed.
--    Under-18s can only be 'single' (nobody marks a child as engaged or looking for an alliance).
-- 2. Couple status: set_couple() now also takes separated / divorced (partnerships.kind already allowed them).
alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam',
  'engagement', 'engaged_to', 'marital_status'));
alter table public.profile_fields drop constraint if exists profile_fields_marital_status;
alter table public.profile_fields add constraint profile_fields_marital_status check (
  field <> 'marital_status' or value in ('single', 'alliance', 'engaged', 'married', 'separated', 'divorced', 'widowed'));

create function public.marital_status_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.field = 'marital_status' and new.value <> 'single'
     and exists (select 1 from persons p where p.id = new.person_id and p.is_living
                 and p.birth_year is not null and p.birth_year > extract(year from now())::int - 18) then
    raise exception 'Under-18s can only be shown as single.';
  end if;
  return new;
end $$;
revoke all on function public.marital_status_guard() from public, anon, authenticated;
create trigger profile_fields_marital_status_guard before insert or update on public.profile_fields
  for each row when (new.field = 'marital_status') execute function public.marital_status_guard();

create or replace function public.set_couple(a text, b text, status text, on_date text, at_place text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member() or not (can_manage(a) or can_manage(b) or is_steward()) then
    raise exception 'Only the couple (or someone who looks after their profile) can change this.';
  end if;
  if status not in ('married', 'engaged', 'separated', 'divorced') then raise exception 'Choose married, engaged, separated or divorced.'; end if;
  if on_date is not null and on_date !~ '^[0-9]{4}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' then
    raise exception 'Please give the date as a full date.';
  end if;
  update partnerships set kind = status,
    -- separating or divorcing keeps the wedding date and place
    start_date = case when status in ('separated', 'divorced') then start_date else on_date end,
    place = case when status in ('separated', 'divorced') then place else nullif(btrim(left(at_place, 120)), '') end
  where least(person_a, person_b) = least(a, b) and greatest(person_a, person_b) = greatest(a, b)
    and kind in ('married', 'engaged', 'separated', 'divorced');
  if not found then raise exception 'They aren’t linked as a couple in the tree. Ask a steward to add them first.'; end if;
end $$;
commit;

-- ===================================================== 0043_status_options_trimmed.sql
begin;
-- 0043: Design choice: separated, divorced and "looking for an alliance" are too sensitive for the site; removed.
-- Personal status: single | engaged | married | widowed. Couple status: married | engaged.
alter table public.profile_fields drop constraint if exists profile_fields_marital_status;
alter table public.profile_fields add constraint profile_fields_marital_status check (
  field <> 'marital_status' or value in ('single', 'engaged', 'married', 'widowed'));

create or replace function public.set_couple(a text, b text, status text, on_date text, at_place text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member() or not (can_manage(a) or can_manage(b) or is_steward()) then
    raise exception 'Only the couple (or someone who looks after their profile) can change this.';
  end if;
  if status not in ('married', 'engaged') then raise exception 'Choose married or engaged.'; end if;
  if on_date is not null and on_date !~ '^[0-9]{4}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' then
    raise exception 'Please give the date as a full date.';
  end if;
  update partnerships set kind = status, start_date = on_date, place = nullif(btrim(left(at_place, 120)), '')
  where least(person_a, person_b) = least(a, b) and greatest(person_a, person_b) = greatest(a, b) and kind in ('married', 'engaged');
  if not found then raise exception 'They aren’t linked as a couple in the tree. Ask a steward to add them first.'; end if;
end $$;
commit;

-- ===================================================== 0044_hardening.sql
begin;
-- 0044: hardening after the Supabase security advisor (22 Nov 2026).
-- 1. Trigger functions can't be called directly anyway ("can only be called as triggers"), but they were still
--    listed as callable through the API. Take EXECUTE away from everyone; triggers keep firing (Postgres checks
--    EXECUTE on a trigger function only when the trigger is created).
-- 2. Pin search_path on the remaining helper functions, so no one can shadow a table or function they use.

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

alter function public.acting_author() set search_path = public, pg_temp;
alter function public.consents_guard() set search_path = public, pg_temp;
alter function public.default_visibility(text) set search_path = public, pg_temp;
alter function public.dev_docs_stamp() set search_path = public, pg_temp;
alter function public.is_contact_field(text) set search_path = public, pg_temp;
alter function public.mention_ids(text) set search_path = public, pg_temp;
alter function public.photo_tags_guard() set search_path = public, pg_temp;
alter function public.photos_stamp() set search_path = public, pg_temp;
alter function public.stamp_field() set search_path = public, pg_temp;
alter function public.valid_hero_photos(jsonb) set search_path = public, pg_temp;
commit;

-- ===================================================== 0045_no_passwords.sql
begin;
-- 0045: sign-in accounts never have a password, and their email can't be changed by the member.
-- The site signs people in only with Google, email links and our Microsoft/Yahoo broker. Supabase still offers
-- password sign-up and sign-in on its API, which we never use: a password set by anyone (an attacker signing up a
-- relative's address before they join, or a stolen session setting one) would be a second way in. Supabase's own
-- admin link also stores a random password for new logins. So:
--  * every stored password is cleared, now and on every insert/update (password sign-in can never succeed);
--  * a member can't change their sign-in email through the API (a stolen session can't lock the owner out);
--    a new address goes through Requests to join → "Approve and replace old login" instead.

create or replace function public.auth_user_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.encrypted_password := '';
  if tg_op = 'UPDATE' and coalesce(new.email_change, '') <> '' and coalesce(new.email_change, '') is distinct from coalesce(old.email_change, '') then
    raise exception 'The sign-in email can''t be changed here. Ask the family admin.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.auth_user_guard() from public, anon, authenticated;

drop trigger if exists auth_user_guard on auth.users;
create trigger auth_user_guard before insert or update on auth.users
  for each row execute function public.auth_user_guard();

update auth.users set encrypted_password = '' where coalesce(encrypted_password, '') <> '';
commit;

-- ===================================================== 0046_admin_two_step.sql
begin;
-- 0046: admins must use 2-step sign-in (an authenticator app, Supabase MFA "TOTP").
--
-- Why: an admin can see and change everything. If an admin's email account is broken into, a sign-in link
-- alone would give the intruder all of that. With 2-step on, they also need the code from the admin's phone.
--
-- Rules:
--  * members.admin_since is stamped whenever someone becomes an admin (existing admins: now).
--  * An admin who has set up 2-step has admin powers only in a session that passed the code (JWT aal = aal2).
--  * An admin who hasn't set it up keeps admin powers for 7 days from admin_since, then loses them.
--  * admin_mfa_run() (server only, every 10 minutes from the Worker) messages each admin without 2-step from the
--    Family Admin account: once when they become admin, then every day; on day 7 their admin role is removed
--    (back to member) and they're told how to get it back. When 2-step is on, they get a thank-you once.
--    If someone later removes their 2-step, the 7 days start again.
--  * The last admin can never be removed (keep_one_admin); they still lose admin powers until they set it up.

alter table public.members add column if not exists admin_since timestamptz;
alter table public.members add column if not exists mfa_stage smallint;   -- last day messaged (0..6); 100 = 2-step is on

update public.members set admin_since = now() where role = 'admin' and admin_since is null;

-- Does this login have a working authenticator app?
create or replace function public.has_mfa(uid uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = uid and f.factor_type::text = 'totp' and f.status::text = 'verified')
$$;
revoke all on function public.has_mfa(uuid) from public, anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from members m
     where m.user_id = auth.uid() and m.status = 'active' and m.role = 'admin'
       and case when has_mfa(m.user_id) then coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
                else coalesce(m.admin_since, now()) > now() - interval '7 days' end)
$$;

-- admin_since / mfa_stage are kept by the database, not by whoever edits the row
create or replace function public.members_admin_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and auth.uid() is not null then
    new.admin_since := old.admin_since; new.mfa_stage := old.mfa_stage;
  end if;
  if new.role = 'admin' and new.status = 'active'
     and (tg_op = 'INSERT' or old.role <> 'admin' or old.status <> 'active') then
    new.admin_since := now(); new.mfa_stage := null;
  elsif new.role <> 'admin' then
    new.admin_since := null; new.mfa_stage := null;
  end if;
  return new;
end $$;
revoke all on function public.members_admin_stamp() from public, anon, authenticated;
drop trigger if exists members_admin_stamp on public.members;
create trigger members_admin_stamp before insert or update on public.members
  for each row execute function public.members_admin_stamp();

-- The messages, from the Family Admin account. {name} = first name, {days} = days left.
create or replace function public.admin_mfa_text(kind text, days int) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case kind
  when 'intro' then
'Hello {name}, you are now an admin of our family website. Thank you for helping look after it.

One thing to do first, please: turn on **2-step sign-in**. It takes two minutes.

**Why it matters:** as an admin you can see and change everyone''s details. If someone ever got into your email, a sign-in link would be enough for them to get all of that. With 2-step on, they would also need a 6-digit code from your phone.

**How:**
1. Install a free authenticator app on your phone: Google Authenticator or Microsoft Authenticator.
2. On the website, tap **Turn on 2-step sign-in** (at the top of the page, or in My privacy).
3. Scan the picture with the app and type the 6-digit code it shows.

You have ' || days || ' days. If 2-step isn''t on by then, admin access is removed automatically (you stay a member, and it can be given back once 2-step is on).

Thank you! – Family Admin'
  when 'reminder' then
'Reminder, {name}: please turn on **2-step sign-in** for your admin access. ' ||
  case when days <= 1 then '**This is the last day.** Tomorrow admin access is removed automatically.'
       else days || ' days left.' end || '

On the website tap **Turn on 2-step sign-in**, scan the picture with Google Authenticator or Microsoft Authenticator, and type the code. It keeps everyone''s details safe even if your email is ever broken into.

– Family Admin'
  when 'removed' then
'Hello {name}, 2-step sign-in wasn''t turned on within 7 days, so your admin access has been removed for now. You are still a member and nothing else has changed.

To get it back: turn on **2-step sign-in** (in My privacy), then ask another admin to make you an admin again.

– Family Admin'
  when 'thanks' then
'Thank you, {name}. 2-step sign-in is on for your admin access. When you sign in, the website will ask for the 6-digit code from your authenticator app before admin tools work.

If you change phones, set the app up on the new phone first, or ask another admin to reset it.

– Family Admin'
  end
$$;

create or replace function public.admin_mfa_run() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; sender uuid; d int; n_sent int := 0; n_removed int := 0; n_kept int := 0; msg text;
begin
  if auth.uid() is not null then raise exception 'Server only.' using errcode = '42501'; end if;
  sender := site_admin_uid();
  for r in select m.* from members m where m.role = 'admin' and m.status = 'active' order by m.created_at loop
    msg := null;
    if has_mfa(r.user_id) then
      if coalesce(r.mfa_stage, -1) <> 100 then
        update members set mfa_stage = 100 where user_id = r.user_id;
        msg := admin_mfa_text('thanks', 0);
      end if;
    else
      if r.mfa_stage = 100 or r.admin_since is null then   -- 2-step was removed later: the 7 days start again
        update members set admin_since = now(), mfa_stage = null where user_id = r.user_id;
        r.admin_since := now(); r.mfa_stage := null;
      end if;
      d := floor(extract(epoch from now() - r.admin_since) / 86400)::int;
      if d >= 7 then
        begin
          update members set role = 'member' where user_id = r.user_id;
          msg := admin_mfa_text('removed', 0); n_removed := n_removed + 1;
        exception when others then
          n_kept := n_kept + 1;   -- the last admin stays (keep_one_admin); is_admin() is already false for them
        end;
      elsif r.mfa_stage is null then
        update members set mfa_stage = d where user_id = r.user_id;
        msg := admin_mfa_text('intro', 7 - d);
      elsif d > r.mfa_stage then
        update members set mfa_stage = d where user_id = r.user_id;
        msg := admin_mfa_text('reminder', 7 - d);
      end if;
    end if;
    if msg is not null and sender is not null and sender <> r.user_id then
      perform dm_send_as(sender, r.user_id, personalise(msg, r.person_id));
      n_sent := n_sent + 1;
    end if;
  end loop;
  return jsonb_build_object('sent', n_sent, 'removed', n_removed, 'last_admin_kept', n_kept);
end $$;
revoke all on function public.admin_mfa_run() from public, anon, authenticated;
grant execute on function public.admin_mfa_run() to service_role;   -- the Worker calls it with the server key
revoke all on function public.admin_mfa_text(text, int) from public, anon, authenticated;

-- Admin → Members & roles shows 2-step on/off and when admin started (still admins only, still no emails)
drop function if exists public.member_activity();
create function public.member_activity()
returns table(user_id uuid, last_sign_in_at timestamptz, welcome_sent_at timestamptz, app_at timestamptz, two_step boolean, admin_since timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id, u.last_sign_in_at, w.sent_at, p.app_at, has_mfa(m.user_id), m.admin_since
    from members m
    join auth.users u on u.id = m.user_id
    left join welcome_emails w on w.user_id = m.user_id
    left join member_prefs p on p.user_id = m.user_id
   where is_admin()
$$;
revoke all on function public.member_activity() from public, anon;
grant execute on function public.member_activity() to authenticated;
commit;

-- ===================================================== 0047_block_probes.sql
begin;
-- 0047: after the probe of 22 Nov 2026 (throwaway email accounts, direct calls to supabase.co).
--
-- 1. Throwaway email addresses can't create a sign-in at all (mailinator, yopmail, guerrillamail, …), nor can
--    made-up ones (test.com, example.*) (a family can add its own domain here).
-- 2. The data API answers members and visitors only when the request came through our API address (the reminders Worker):
--    the Worker adds a header derived from the server key and registers only its hash here (proxy_token_set).
--    private.check_request() is PostgREST's pre-request check (switched on separately, see the end).
--    Server-key calls (the Worker's own jobs, backups) are not affected.

-- 1 · blocked email domains ------------------------------------------------------------------------------
create or replace function public.blocked_email(e text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select lower(split_part(coalesce(e, ''), '@', 2)) ~ (
    '^(' || array_to_string(array[
      'mailinator\.com', 'yopmail\.(com|fr|net)', 'guerrillamail(block)?\.(com|net|org|biz|de|info)', 'sharklasers\.com',
      'grr\.la', 'pokemail\.net', 'spam4\.me', 'euploading\.com', '10minutemail\.[a-z.]+', 'temp-?mail\.[a-z.]+',
      'tempmail[a-z0-9]*\.[a-z.]+', 'trashmail\.[a-z.]+', 'dispostable\.com', 'getnada\.com', 'nada\.email',
      'maildrop\.cc', 'mohmal\.com', 'emailondeck\.com', 'throwawaymail\.com', 'mintemail\.com', 'fakeinbox\.com',
      'mailnesia\.com', 'mailcatch\.com', 'spamgourmet\.com', 'moakt\.[a-z.]+', 'tmail\.[a-z.]+', 'emailfake\.com',
      'discard\.email', 'inboxkitten\.com', 'mail\.tm', 'mailsac\.com', 'burnermail\.io', 'tempr\.email',
      'test\.com', 'example\.(com|org|net)', 'invalid', '[a-z0-9-]+\.invalid', 'b\.co', '[a-z0-9.-]*\.?example'
    ], '|') || ')$')
$$;
revoke all on function public.blocked_email(text) from public, anon, authenticated;

create or replace function public.auth_user_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.encrypted_password := '';
  if tg_op = 'INSERT' and blocked_email(new.email) then
    raise exception 'Please sign in with your usual email address.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and coalesce(new.email_change, '') <> '' and coalesce(new.email_change, '') is distinct from coalesce(old.email_change, '') then
    raise exception 'The sign-in email can''t be changed here. Ask the family admin.' using errcode = '42501';
  end if;
  return new;
end $$;

-- 2 · only through our API address ---------------------------------------------------------------------
create table if not exists public.proxy_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  registered_at timestamptz not null default now()
);
alter table public.proxy_tokens enable row level security;
revoke all on public.proxy_tokens from anon, authenticated;
-- not audited: machine data only (a hash), refreshed every 10 minutes

create or replace function public.proxy_token_set(h text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then raise exception 'Server only.' using errcode = '42501'; end if;
  insert into proxy_tokens(token_hash) values (lower(h))
    on conflict (token_hash) do update set registered_at = now();
  delete from proxy_tokens where registered_at < now() - interval '2 days';   -- keeps the previous key's for a while
end $$;
revoke all on function public.proxy_token_set(text) from public, anon, authenticated;
grant execute on function public.proxy_token_set(text) to service_role;

create schema if not exists private;          -- not exposed by the data API
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

create or replace function private.proxy_token_ok(h text) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.proxy_tokens t where t.token_hash = encode(extensions.digest(coalesce(h, ''), 'sha256'), 'hex'))
$$;

-- runs as the caller (so current_user is anon / authenticated / service_role)
create or replace function private.check_request() returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  -- two separate IFs: Postgres doesn't promise to skip the second half of an AND, and server-key calls must
  -- never reach proxy_token_ok (on 22 Nov they did, and every Worker job failed for 20 minutes)
  if current_user not in ('anon', 'authenticated') then return; end if;
  if not private.proxy_token_ok(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-fam-proxy') then
    raise exception 'Please use the family website.' using errcode = '42501';
  end if;
end $$;
revoke all on function private.proxy_token_ok(text) from public;
revoke all on function private.check_request() from public;
grant execute on function private.proxy_token_ok(text) to anon, authenticated, service_role;
grant execute on function private.check_request() to anon, authenticated, service_role;

-- Switched on separately, once the Worker has registered its token:
--   alter role authenticator set pgrst.db_pre_request = 'private.check_request';
--   notify pgrst, 'reload config';
-- Off again (emergency):
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
commit;

-- ===================================================== 0048_news_emails.sql
begin;
-- 0048: Notify everyone can also send an email.
-- An admin's notice (announce(), 0031/0032) may be emailed to the same people: one email each, queued here and sent by the
-- Worker every 10 minutes (news_due()/news_sent(), server key only). Members can turn these emails off in My privacy
-- (member_prefs.email_news). The text is the admin's own notice, never anyone's private data. At most 2 emailed notices a day
-- (Resend allows 100 emails a day on our plan). Sent rows are deleted at once, unsent ones after 3 days.

alter table public.member_prefs add column if not exists email_news boolean not null default true;

create table public.news_emails (
  id              bigserial primary key,
  user_id         uuid not null references auth.users(id) on delete cascade,
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  queued_at       timestamptz not null default now(),
  unique (user_id, announcement_id)
);
alter table public.news_emails enable row level security;
revoke all on public.news_emails from public, anon, authenticated;
revoke all on sequence public.news_emails_id_seq from public, anon, authenticated;
alter table public.announcements add column if not exists emailed boolean not null default false;

drop function if exists public.announce(text, text, text, text[]);
create function public.announce(title text, body text default '', url text default '#/', to_persons text[] default null, email boolean default false)
returns table (members int, phones int, emails int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare a announcements; who text; uid uuid; n int := 0; m int := 0; e int := 0; pick text[];
begin
  if not is_admin() then raise exception 'Only admins can send notices.'; end if;
  if (select count(*) from announcements x where x.created_by = auth.uid() and x.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You have sent 10 notices today. Try again tomorrow.';
  end if;
  if announce.email and (select count(*) from announcements x where x.emailed and x.created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Two notices have already been emailed today. Send this one without email, or try again tomorrow.';
  end if;
  pick := case when announce.to_persons is null or cardinality(announce.to_persons) = 0 then null
               else (select array_agg(distinct x) from unnest(announce.to_persons) x where exists (select 1 from members mm where mm.person_id = x and mm.status = 'active')) end;
  if announce.to_persons is not null and cardinality(announce.to_persons) > 0 and pick is null then
    raise exception 'None of the people you picked have joined yet.';
  end if;
  insert into announcements(title, body, url, created_by, created_person, to_persons, emailed)
  values (trim(announce.title), trim(coalesce(announce.body, '')), coalesce(nullif(trim(announce.url), ''), '#/'), auth.uid(), my_person_id(), pick, coalesce(announce.email, false))
  returning * into a;
  who := coalesce(push_name(auth.uid()), 'Family');
  for uid in select mm.user_id from members mm where mm.status = 'active' and (pick is null or mm.person_id = any(pick)) loop
    m := m + 1;
    if push_wanted(uid, 'news') then
      insert into push_queue(user_id, kind, title, body, url, tag)
      values (uid, 'news', left(a.title, 120), left(who || ': ' || coalesce(nullif(a.body, ''), 'Tap to have a look.'), 240), a.url, 'news-' || a.id);
      n := n + 1;
    end if;
  end loop;
  if announce.email then
    insert into news_emails(user_id, announcement_id)
    select mm.user_id, a.id
      from members mm
      join auth.users u on u.id = mm.user_id
      left join member_prefs mp on mp.user_id = mm.user_id
     where mm.status = 'active' and mm.person_id is not null and u.email is not null
       and mm.user_id <> auth.uid()
       and (pick is null or mm.person_id = any(pick))
       and coalesce(mp.email_news, true)
    on conflict do nothing;
    get diagnostics e = row_count;
  end if;
  return query select m, n, e;
end $$;
revoke all on function public.announce(text, text, text, text[], boolean) from public, anon;
grant execute on function public.announce(text, text, text, text[], boolean) to authenticated;

-- what the Worker sends: one row per waiting email, only while the notice still exists and the reader still wants it
create function public.news_due()
returns table (id bigint, email text, given_name text, by_name text, title text, body text, url text)
language sql stable security definer set search_path = public, pg_temp as $$
  select q.id, u.email::text, p.given_name,
         (select trim(bp.given_name || ' ' || coalesce(bp.surname, '')) from persons bp where bp.id = a.created_person),
         a.title, a.body, a.url
    from news_emails q
    join announcements a on a.id = q.announcement_id
    join auth.users u on u.id = q.user_id
    join members m on m.user_id = q.user_id and m.status = 'active'
    join persons p on p.id = m.person_id
    left join member_prefs mp on mp.user_id = q.user_id
   where q.queued_at > now() - interval '3 days' and u.email is not null and coalesce(mp.email_news, true)
   order by q.id
   limit 100
$$;

-- sent rows go at once; anything left after 3 days goes too (nothing about the reader is kept)
create function public.news_sent(ids bigint[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from news_emails where id = any(ids) or queued_at < now() - interval '3 days'
$$;
revoke all on function public.news_due(), public.news_sent(bigint[]) from public, anon, authenticated;
grant execute on function public.news_due(), public.news_sent(bigint[]) to service_role;
commit;

-- ===================================================== 0049_weekly_email.sql
begin;
-- 0049: "This week in the family" — a Sunday-morning email to every member.
-- Built only from what every member can already see on the site: who joined (as in the bell, recent_joins()),
-- conversation titles and reply counts (Talk is visible to all members), a count of new photos (never captions or
-- pictures; photos with a declined tag are not counted) and notices sent to everyone. Birthdays, remembrance days and
-- festivals for the coming week are worked out by the Worker from reminder_feed() with the same rule as the phone
-- notifications (only birthdays shared with the whole family). Members can turn it off (member_prefs.email_weekly,
-- My privacy **This week in the family**). weekly_digest() is server-key only: it returns email addresses.
-- weekly_emails holds machine status only (which week went out and how many emails), like ops_runs.

alter table public.member_prefs add column if not exists email_weekly boolean not null default true;

create table public.weekly_emails (
  week       date primary key,
  sent_at    timestamptz not null default now(),
  emails     int not null default 0
);
alter table public.weekly_emails enable row level security;
revoke all on public.weekly_emails from public, anon, authenticated;

-- everything the email needs, or null if this week's email has already gone out
create function public.weekly_digest(wk date)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from weekly_emails w where w.week = wk) then null else jsonb_build_object(
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'given_name', p.given_name) order by p.given_name)
        from members m
        join auth.users u on u.id = m.user_id
        join persons p on p.id = m.person_id
        left join member_prefs mp on mp.user_id = m.user_id
       where m.status = 'active' and u.email is not null and coalesce(mp.email_weekly, true)), '[]'::jsonb),
    'joined', coalesce((
      select jsonb_agg(trim(p.given_name || ' ' || coalesce(p.surname, '')) order by m.first_signin_at)
        from members m join persons p on p.id = m.person_id
       where m.status = 'active' and m.first_signin_at > now() - interval '7 days'), '[]'::jsonb),
    'threads', coalesce((
      select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('id', t.id, 'title', t.title, 'new', t.created_at > now() - interval '7 days',
                 'replies', (select count(*) from thread_posts tp where tp.thread_id = t.id and tp.created_at > now() - interval '7 days'),
                 'at', t.last_activity_at) x
          from threads t
         where t.created_at > now() - interval '7 days'
            or exists (select 1 from thread_posts tp where tp.thread_id = t.id and tp.created_at > now() - interval '7 days')
         order by t.last_activity_at desc limit 6) s), '[]'::jsonb),
    'photos', (select count(*) from photos ph where ph.created_at > now() - interval '7 days'
                 and not exists (select 1 from photo_tags pt where pt.photo_id = ph.id and pt.status = 'declined')),
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object('title', a.title, 'url', a.url) order by a.created_at desc)
        from announcements a where a.to_persons is null and a.created_at > now() - interval '7 days'), '[]'::jsonb),
    'members', (select count(*) from members m where m.status = 'active' and m.person_id is not null),
    'living', (select count(*) from persons p where p.is_living)
  ) end
$$;

-- the Worker calls this only after Resend has accepted the emails
create function public.weekly_sent(wk date, n int) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into weekly_emails(week, emails) values (wk, n) on conflict (week) do nothing
$$;
revoke all on function public.weekly_digest(date), public.weekly_sent(date, int) from public, anon, authenticated;
grant execute on function public.weekly_digest(date), public.weekly_sent(date, int) to service_role;
commit;

-- ===================================================== 0050_email_borders.sql
begin;
-- 0050: every email carries the reader's own woven border (as on the website): mayil kann veshti for men, Kanjeevaram
-- saree for women, green saree otherwise; their own colour from Theme if they chose one (member_prefs.border).
-- Server key only: it returns email addresses. Nothing else about the person.
create function public.email_borders()
returns table (email text, border text)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.email::text,
         case when p.gender = 'm' then case when mp.border in ('veshti-red', 'veshti-blue') then mp.border else 'veshti-red' end
              when p.gender = 'f' then case when mp.border in ('saree-green', 'saree-red') then mp.border else 'saree-green' end
              else 'saree-green' end
    from members m
    join auth.users u on u.id = m.user_id
    join persons p on p.id = m.person_id
    left join member_prefs mp on mp.user_id = m.user_id
   where m.status = 'active' and u.email is not null
$$;
revoke all on function public.email_borders() from public, anon, authenticated;
grant execute on function public.email_borders() to service_role;
commit;

-- ===================================================== 0051_first_admin.sql
begin;
-- 0051: the very first admin of a new family website.
-- A brand-new site has no members, so nobody could invite the first admin (invitations_new() requires a
-- member). This lets the setup script do it once: run in the Supabase SQL editor (no signed-in user,
-- auth.uid() is null), while the site has no admin and no admin invitation yet, an admin invitation is
-- accepted and approved at once. After that, invitations work exactly as before.
create or replace function public.invitations_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.invited_by := auth.uid();
  new.created_at := now();
  new.accepted_at := null;
  new.notified_at := null;
  new.code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  -- setup only (0051): the first admin, added from the SQL editor before anyone has joined
  if auth.uid() is null and new.role = 'admin'
     and not exists (select 1 from members where role = 'admin')
     and not exists (select 1 from invitations where role = 'admin' and accepted_at is null) then
    new.approved_at := now(); new.approved_by := null;
    return new;
  end if;
  -- stewards and admins vouch for the email themselves; a member's invitation waits for one of them
  if is_steward() then new.approved_at := now(); new.approved_by := auth.uid();
  else new.approved_at := null; new.approved_by := null; end if;
  -- everyone, admins too: no second invitation for someone who has joined or already has one waiting (0035)
  if new.person_id is not null and exists (select 1 from members where person_id = new.person_id) then
    raise exception 'They have already joined.'; end if;
  if new.person_id is not null and exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'They already have an invitation waiting. Use Share or Resend on it instead.'; end if;
  if is_admin() then return new; end if;
  if not is_member() then raise exception 'Only family members can invite.'; end if;
  if new.role <> 'member' then raise exception 'Only a family admin can invite another admin.'; end if;
  if new.person_id is null then raise exception 'Choose who you are inviting from the family tree.'; end if;
  if not exists (select 1 from persons where id = new.person_id and is_living) then
    raise exception 'You can only invite living relatives.'; end if;
  if exists (select 1 from members where person_id = new.person_id) then raise exception 'They have already joined.'; end if;
  if exists (select 1 from invitations where person_id = new.person_id and accepted_at is null) then
    raise exception 'Someone has already invited them.'; end if;
  if (select count(*) from invitations where invited_by = auth.uid() and accepted_at is null) >= 25 then
    raise exception 'You have 25 invitations waiting. Please wait for some to be accepted first.'; end if;
  return new;
end $$;
commit;

-- ===================================================== 0052_community_borders.sql
begin;
-- 0052: woven borders from every community's dress (phulkari, bandhani, paithani, laal paar, Sambalpuri ikat,
-- mekhela, kunbi, ajrak, kani, gara, kasavu…), not only the South's veshti and saree. The list is
-- web/src/lib/heritage.ts TEXTILES (a test checks they match). Anyone may pick any border of their traditions;
-- the South's veshti stays for men and the saree for women (decided in the app and the Worker, as before).
alter table public.member_prefs drop constraint if exists member_prefs_border_check;
alter table public.member_prefs add constraint member_prefs_border_check
  check (border in ('', 'veshti-red', 'veshti-blue', 'saree-green', 'saree-red', 'kasavu', 'pochampally', 'ilkal', 'mysore-peta', 'banarasi', 'leheriya', 'phulkari', 'khes', 'bandhani', 'ajrak', 'paithani', 'pheta', 'laal-paar', 'dhuti', 'chikankari', 'zardozi', 'sambalpuri', 'mekhela', 'gamosa', 'kunbi', 'kani', 'gara'));

-- Emails: return each member's gender and saved choice as they are; the Worker picks the border with the same
-- rule as the website (lib/heritage.ts borderFor), defaulting to the family's traditions (site.config.json).
-- Server key only: it returns email addresses. Nothing else about the person.
drop function if exists public.email_borders();
create function public.email_borders()
returns table (email text, gender text, border text)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.email::text, coalesce(p.gender, '')::text, coalesce(mp.border, '')::text
    from members m
    join auth.users u on u.id = m.user_id
    join persons p on p.id = m.person_id
    left join member_prefs mp on mp.user_id = m.user_id
   where m.status = 'active' and u.email is not null
$$;
revoke all on function public.email_borders() from public, anon, authenticated;
grant execute on function public.email_borders() to service_role;
commit;

-- ===================================================== 0053_tradition_fields.sql
begin;
-- 0053: tradition fields for every family, not only Hindu and South Indian ones.
-- New dated milestones (YYYYMMDD, 00 for unknown parts, like the others):
--   Hindu (all India): naamkaran (naming), annaprashan (first rice), mundan (first haircut)
--   Sikh: amrit_sanchar (taking Amrit), dastar_bandi (first turban)
--   Muslim: aqiqah, bismillah (first lesson), hajj
--   Christian: baptism, first_communion, confirmation
-- and one place: gurdwara (the family's gurdwara or village gurdwara, up to 120 characters).
-- All default to family visibility (profile_default_visibility's else branch) and follow consent like every detail.
-- Which ones the edit form offers depends on the family's traditions (web/src/components/Sheets.tsx).
alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam',
  'engagement', 'engaged_to', 'marital_status',
  'naamkaran', 'annaprashan', 'mundan', 'amrit_sanchar', 'dastar_bandi',
  'aqiqah', 'bismillah', 'hajj', 'baptism', 'first_communion', 'confirmation', 'gurdwara'));
alter table public.profile_fields drop constraint if exists profile_fields_milestone_format;
alter table public.profile_fields add constraint profile_fields_milestone_format check (
  field not in ('upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam', 'engagement',
                'naamkaran', 'annaprashan', 'mundan', 'amrit_sanchar', 'dastar_bandi',
                'aqiqah', 'bismillah', 'hajj', 'baptism', 'first_communion', 'confirmation')
  or value ~ '^[0-9]{8}$');
alter table public.profile_fields drop constraint if exists profile_fields_gurdwara_len;
alter table public.profile_fields add constraint profile_fields_gurdwara_len check (field <> 'gurdwara' or char_length(value) <= 120);
commit;

-- ===================================================== 0054_more_borders.sql
begin;
-- 0054: borders for the north-east and Nepal: dhaka (Nepali), phanek (Manipuri), puan (Mizo), jainsem (Khasi).
-- Keep in step with web/src/lib/textiles.ts TEXTILES (a test checks they match).
alter table public.member_prefs drop constraint if exists member_prefs_border_check;
alter table public.member_prefs add constraint member_prefs_border_check
  check (border in ('', 'veshti-red', 'veshti-blue', 'saree-green', 'saree-red', 'kasavu', 'pochampally', 'ilkal', 'mysore-peta', 'banarasi', 'leheriya', 'phulkari', 'khes', 'bandhani', 'ajrak', 'paithani', 'pheta', 'laal-paar', 'dhuti', 'chikankari', 'zardozi', 'sambalpuri', 'mekhela', 'gamosa', 'kunbi', 'kani', 'gara', 'dhaka', 'phanek', 'puan', 'jainsem'));
commit;

-- ===================================================== 0055_vatavan_theme.sql
begin;
-- 0055: the Vatavan look (saffron, marigold, leaf green and maroon on cream) as a style members can pick, and the
-- default for new families (site.config.json "theme" can choose another). '' = "the family's default": new accounts
-- start there, so a family's choice applies until a member picks their own. Existing choices are kept.
alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('', 'blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'vatavan', 'instagram', 'glass', 'aurora', 'clean', 'spotlight', 'playful'));
alter table public.member_prefs alter column theme set default '';
commit;

-- ===================================================== 0056_waiting_for_first_admin.sql
begin;
-- 0056: a new hosted site whose first admin hasn't signed in yet.
-- Someone signing in with a different email used to get the "ask to join" form, which nobody could ever
-- approve (there are no stewards yet). Now the sign-in page says the site is waiting for the person who set it up.
-- Answers yes/no only: no names, emails or counts.
create or replace function public.awaiting_first_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from members where status = 'active')
$$;
revoke all on function public.awaiting_first_admin() from public, anon;
grant execute on function public.awaiting_first_admin() to authenticated;
commit;

-- ===================================================== 0057_setup_from_the_site.sql
begin;
-- 0057: setting up a family from inside the website (hosted sites have no command line).
--  · import_family(records): an admin adds the family sheet's people, parents, couples and details in one go
--    (the same records scripts/lib/sheet.mjs makes for the command line). Never contact details. Only while
--    no relative has joined yet, so nobody's own profile is overwritten; it adds and corrects, never deletes.
--  · link_me(person): an admin who is in the tree says which person they are (only someone who hasn't joined).
--  · family_info.community / theme / menu_lang: the family's traditions, look and menu language for everyone who hasn't chosen their own
--    (before this they could only be set in site.config.json at build time).

alter table public.family_info add column if not exists community text
  check (community is null or community in ('hindi', 'punjabi', 'bengali', 'marathi', 'gujarati', 'urdu', 'tamil', 'telugu',
    'kannada', 'malayalam', 'odia', 'assamese', 'konkani', 'sindhi', 'kashmiri', 'parsi', 'goan_catholic', 'syrian_christian',
    'nepali', 'manipuri', 'khasi', 'mizo', 'tulu', 'kodava', 'anglo_indian', 'bohra', 'khoja', 'english'));
alter table public.family_info add column if not exists theme text
  check (theme is null or theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus',
    'vatavan', 'clean', 'spotlight', 'playful', 'instagram', 'glass', 'aurora'));

alter table public.family_info add column if not exists menu_lang text
  check (menu_lang is null or menu_lang ~ '^[a-z]{2,3}$');   -- menus in the family's language for everyone who hasn't chosen

create or replace function public.import_family(records jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_people int := 0; n_links int := 0; n_couples int := 0; n_details int := 0;
begin
  if not is_admin() then raise exception 'Only a family admin can import the family tree.'; end if;
  if jsonb_typeof(records->'persons') <> 'array' or jsonb_array_length(records->'persons') = 0 then
    raise exception 'The sheet has no people in it.'; end if;
  if jsonb_array_length(records->'persons') > 5000 then raise exception 'That''s more than 5,000 people. Please split the sheet.'; end if;
  if exists (select 1 from members where person_id is not null and status = 'active' and role <> 'admin') then
    raise exception 'Relatives have already joined, so the sheet can''t be imported again (it could overwrite what they wrote). Add or correct people on their profiles instead.'; end if;

  insert into persons (id, given_name, surname, birth_surname, gender, birth_year, is_living, death_date, sort_key)
  select x.id, x.given_name, coalesce(x.surname, ''), coalesce(x.birth_surname, ''), coalesce(x.gender, ''), x.birth_year,
         coalesce(x.is_living, true), nullif(x.death_date, ''), nullif(x.sort_key, '')
    from jsonb_to_recordset(records->'persons') as x(id text, given_name text, surname text, birth_surname text, gender text,
         birth_year int, is_living boolean, death_date text, sort_key text)
  on conflict (id) do update set given_name = excluded.given_name, surname = excluded.surname, birth_surname = excluded.birth_surname,
     gender = excluded.gender, birth_year = excluded.birth_year, is_living = excluded.is_living, death_date = excluded.death_date,
     sort_key = excluded.sort_key;
  get diagnostics n_people = row_count;

  insert into parent_links (child_id, parent_id, kind)
  select x.child_id, x.parent_id, coalesce(x.kind, 'biological')
    from jsonb_to_recordset(coalesce(records->'links', '[]')) as x(child_id text, parent_id text, kind text)
  on conflict do nothing;
  get diagnostics n_links = row_count;

  insert into partnerships (person_a, person_b, kind, is_current, start_date)
  select x.person_a, x.person_b, coalesce(x.kind, 'married'), coalesce(x.is_current, true), nullif(x.start_date, '')
    from jsonb_to_recordset(coalesce(records->'partners', '[]')) as x(person_a text, person_b text, kind text, is_current boolean, start_date text)
  on conflict do nothing;
  get diagnostics n_couples = row_count;

  -- details: never phone numbers, emails or addresses (each person adds their own after joining and agreeing)
  insert into profile_fields (person_id, field, value, visibility)
  select x.person_id, x.field, left(x.value, 4000), coalesce(x.visibility, 'family')::visibility
    from jsonb_to_recordset(coalesce(records->'fields', '[]')) as x(person_id text, field text, value text, visibility text)
   where x.field not in ('phone', 'email', 'address') and length(trim(coalesce(x.value, ''))) > 0
  on conflict (person_id, field) do update set value = excluded.value, visibility = excluded.visibility;
  get diagnostics n_details = row_count;

  return jsonb_build_object('people', n_people, 'links', n_links, 'couples', n_couples, 'details', n_details);
end $$;
revoke all on function public.import_family(jsonb) from public, anon;
grant execute on function public.import_family(jsonb) to authenticated;

create or replace function public.link_me(p text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only a family admin can do this here.'; end if;
  if not exists (select 1 from persons where id = p and is_living) then raise exception 'Choose a living person from the tree.'; end if;
  if exists (select 1 from members where person_id = p and user_id <> auth.uid()) then raise exception 'Someone else has already joined as this person.'; end if;
  if (select person_id from members where user_id = auth.uid()) is not null then raise exception 'You are already linked to someone in the tree.'; end if;
  update members set person_id = p where user_id = auth.uid();
end $$;
revoke all on function public.link_me(text) from public, anon;
grant execute on function public.link_me(text) to authenticated;
commit;

-- ===================================================== 0058_events_memories_exports.sql
begin;
-- 0058: three things from the family sites' own year (ported from the original family website, Dec 2026):
--  * Events with RSVP: any adult member plans a family event (wedding, function, prayer, reunion…) for everyone or
--    chosen people; invitees answer Coming / Maybe / Can't come with how many adults and children, and see who is
--    coming. The planner or an admin edits or cancels. Photos can be linked to an event (photos.event_id), keeping
--    their own rules. Push kind 'event' follows the family-news switch.
--  * Memories in Talk: a Talk category 'memories' (ask an elder about the old days; they answer in the conversation,
--    by typing or speaking; the recording is written down by Workers AI and never kept: invariant 25).
--  * Print or save the tree: export_left_out() lists the living people whose consent says no to
--    "family books and backups" (consents.include_in_exports), so prints and GEDCOM files show them as "Private".
-- Safe to run twice (hosted rebuilds with migrate_from).

alter table public.push_queue drop constraint if exists push_queue_kind_check;
alter table public.push_queue add constraint push_queue_kind_check
  check (kind in ('message', 'mention', 'join', 'invite', 'occasion', 'festival', 'test', 'news', 'family', 'talk', 'photo', 'tag', 'child', 'event'));
create or replace function public.push_wanted(uid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_subscriptions where user_id = uid)
     and exists (select 1 from members where user_id = uid and status = 'active')
     and coalesce((select case k when 'message' then p.push_messages when 'mention' then p.push_mentions when 'tag' then p.push_mentions
                                  when 'join' then p.push_admin when 'invite' then p.push_admin
                                  when 'occasion' then p.push_occasions when 'festival' then p.push_festivals
                                  when 'news' then p.push_news when 'event' then p.push_news when 'family' then p.push_family
                                  when 'talk' then p.push_talk when 'photo' then p.push_photos
                                  else true end
                     from member_prefs p where p.user_id = uid),
                  case k when 'festival' then false else true end)
$$;
revoke all on function public.push_wanted(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------- events
create table if not exists public.events (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(trim(title)) between 2 and 120),
  kind          text not null default 'function' check (kind in ('wedding', 'engagement', 'birthday', 'function', 'pooja', 'reunion', 'other')),
  starts_at     timestamptz not null,
  ends_at       timestamptz check (ends_at is null or ends_at >= starts_at),
  all_day       boolean not null default false,
  place         text check (place is null or length(place) <= 200),
  map_url       text check (map_url is null or (map_url ~ '^https://' and length(map_url) <= 500)),
  details       text not null default '' check (length(details) <= 4000),
  to_persons    text[],
  rsvp_by       date,
  created_by    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_person text references public.persons(id) on delete set null,
  created_at    timestamptz not null default now(),
  edited_at     timestamptz,
  cancelled_at  timestamptz
);
create index if not exists events_starts on public.events(starts_at);
alter table public.events enable row level security;
revoke all on public.events from anon;
create or replace function public.can_see_event(e public.events) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is null or (is_member() and (e.to_persons is null or e.created_by = auth.uid() or my_person_id() = any(e.to_persons) or is_admin()))
$$;
revoke all on function public.can_see_event(public.events) from public, anon;
grant execute on function public.can_see_event(public.events) to authenticated;
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (can_see_event(events));
drop policy if exists events_insert on public.events;
create policy events_insert on public.events for insert to authenticated with check (is_member());
drop policy if exists events_update on public.events;
create policy events_update on public.events for update to authenticated
  using (is_member() and (created_by = auth.uid() or is_admin())) with check (is_member());
drop policy if exists events_delete on public.events;
create policy events_delete on public.events for delete to authenticated
  using (is_member() and (created_by = auth.uid() or is_admin()));

create or replace function public.events_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if am_minor() then raise exception 'A parent or another grown-up can plan the event.'; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_person := my_person_id(); new.created_at := now(); new.edited_at := null; new.cancelled_at := null;
    if new.starts_at < now() - interval '1 day' then raise exception 'Pick a date that hasn’t passed.'; end if;
    if (select count(*) from events e where e.created_by = auth.uid() and e.starts_at > now() and e.cancelled_at is null) >= 10 then
      raise exception 'You already have 10 events coming up.';
    end if;
  else
    new.id := old.id; new.created_by := old.created_by; new.created_person := old.created_person; new.created_at := old.created_at;
    new.edited_at := now();
  end if;
  new.title := trim(new.title);
  if new.to_persons is not null and cardinality(new.to_persons) = 0 then new.to_persons := null; end if;
  if new.to_persons is not null then
    new.to_persons := (select array_agg(distinct x) from unnest(new.to_persons) x where exists (select 1 from persons p where p.id = x));
    if new.created_person is not null and not (new.created_person = any(new.to_persons)) then new.to_persons := new.to_persons || new.created_person; end if;
  end if;
  return new;
end $$;
drop trigger if exists events_stamp on public.events;
create trigger events_stamp before insert or update on public.events for each row execute function public.events_stamp();
drop trigger if exists audit_events on public.events;
create trigger audit_events after insert or update or delete on public.events for each row execute function public.audit();

create or replace function public.events_push() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid;
begin
  begin
    for uid in select m.user_id from members m where m.status = 'active' and m.user_id <> new.created_by
                 and (new.to_persons is null or m.person_id = any(new.to_persons)) loop
      perform push_once(uid, 'event', coalesce(push_first(new.created_person), 'Someone') || ' invited you: ' || left(new.title, 80), 'Tap to see the details and say if you’re coming.', '#/events/' || new.id, 'event-' || new.id, interval '7 days');
    end loop;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists events_push on public.events;
create trigger events_push after insert on public.events for each row execute function public.events_push();

create table if not exists public.event_rsvps (
  event_id   uuid not null references public.events(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id  text references public.persons(id) on delete set null,
  answer     text not null check (answer in ('yes', 'maybe', 'no')),
  adults     int not null default 1 check (adults between 0 and 30),
  kids       int not null default 0 check (kids between 0 and 30),
  note       text not null default '' check (length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_rsvps enable row level security;
revoke all on public.event_rsvps from anon;
drop policy if exists rsvps_read on public.event_rsvps;
create policy rsvps_read on public.event_rsvps for select to authenticated
  using (is_member() and exists (select 1 from public.events e where e.id = event_id));   -- events' own rules decide
drop policy if exists rsvps_write on public.event_rsvps;
create policy rsvps_write on public.event_rsvps for insert to authenticated with check (is_member() and user_id = auth.uid());
drop policy if exists rsvps_update on public.event_rsvps;
create policy rsvps_update on public.event_rsvps for update to authenticated
  using (is_member() and user_id = auth.uid()) with check (is_member() and user_id = auth.uid());
drop policy if exists rsvps_delete on public.event_rsvps;
create policy rsvps_delete on public.event_rsvps for delete to authenticated using (is_member() and user_id = auth.uid());

create or replace function public.rsvps_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare e events;
begin
  if am_minor() then raise exception 'A parent answers for the family.'; end if;
  select * into e from events where id = new.event_id;
  if e.id is null or not can_see_event(e) then raise exception 'That event isn’t open to you.'; end if;
  if e.cancelled_at is not null then raise exception 'This event was cancelled.'; end if;
  if coalesce(e.ends_at, e.starts_at) < now() - interval '1 day' then raise exception 'This event is over.'; end if;
  new.user_id := auth.uid(); new.person_id := my_person_id(); new.updated_at := now();
  if new.answer = 'no' then new.adults := 0; new.kids := 0; end if;
  return new;
end $$;
drop trigger if exists rsvps_stamp on public.event_rsvps;
create trigger rsvps_stamp before insert or update on public.event_rsvps for each row execute function public.rsvps_stamp();
drop trigger if exists audit_event_rsvps on public.event_rsvps;
create trigger audit_event_rsvps after insert or update or delete on public.event_rsvps for each row execute function public.audit();

-- the planner hears who is coming (one notification per person per day)
create or replace function public.rsvps_push() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare e events;
begin
  begin
    select * into e from events where id = new.event_id;
    if e.created_by <> new.user_id and new.answer <> 'no' then
      perform push_once(e.created_by, 'event', coalesce(push_first(new.person_id), 'Someone') || case new.answer when 'yes' then ' is coming' else ' might come' end,
        left(e.title, 120), '#/events/' || e.id, 'rsvp-' || e.id || '-' || new.user_id, interval '1 day');
    end if;
  exception when others then null; end;
  return new;
end $$;
drop trigger if exists rsvps_push on public.event_rsvps;
create trigger rsvps_push after insert or update of answer on public.event_rsvps for each row execute function public.rsvps_push();

-- photos from the day (they keep their own rules)
alter table public.photos add column if not exists event_id uuid references public.events(id) on delete set null;

revoke all on function public.events_stamp(), public.events_push(), public.rsvps_stamp(), public.rsvps_push()
  from public, anon, authenticated;
grant select, insert, update, delete on public.events, public.event_rsvps to authenticated;
grant all on public.events, public.event_rsvps to service_role;

-- ---------------------------------------------------------------------------------------------------- memories in Talk
alter table public.threads drop constraint if exists threads_category_check;
alter table public.threads add constraint threads_category_check
  check (category in ('memories', 'traditions', 'recipes', 'festivals', 'calendar', 'news', 'general'));

-- ---------------------------------------------------------------------------------------------------- print or save
create or replace function public.export_left_out() returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select c.person_id from consents c join persons p on p.id = c.person_id
  where (is_member() or auth.uid() is null) and p.is_living
    and c.withdrawn_at is null and not c.include_in_exports
$$;
revoke all on function public.export_left_out() from public, anon;
grant execute on function public.export_left_out() to authenticated, service_role;
commit;

-- ===================================================== 0059_shared_database.sql
begin;
-- 0059 · One shared database for every family (docs/SHARED-DB.md).
-- Every family table gets family_id (in its keys, and every link between family tables is family-scoped), one
-- restrictive "family wall" policy ANDed with today's rules, and every security-definer function moves to the role
-- family_owner, which does not bypass row-level security, so definer code only ever sees the current family.
-- The current family comes from the x-fam-family request header, which only our Worker can set (0047's proxy proof
-- blocks direct database calls). No header and more than one family: every family table reads empty.
-- Existing data becomes the first family.

-- 1 · families and the current family ------------------------------------------------------------------------
create table if not exists public.families (
  id         uuid primary key default gen_random_uuid(),
  slug       text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name       text check (length(name) <= 120),
  created_at timestamptz not null default now()
);
alter table public.families enable row level security;
revoke all on public.families from anon, authenticated;
insert into public.families (slug, name) select 'family', null where not exists (select 1 from public.families);

create or replace function public.current_family() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare h text := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json ->> 'x-fam-family'; f uuid;
        own text := nullif(current_setting('fam.family', true), '');
begin
  -- a trusted function working on one family's rows outside that family's request (accept_invitation, run by the
  -- sign-in server) names it for the length of its transaction; nothing a visitor sends can set this
  if own is not null then return own::uuid; end if;
  if h ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into f from families where id = h::uuid;
    return f;                                              -- unknown id: null, so nothing is visible
  end if;
  if h is not null and h <> '' then return null; end if;   -- malformed header: nothing
  -- no header: a one-family site (self-host, or a test) uses its only family; more than one, none
  if (select count(*) from families) = 1 then select id into f from families; end if;
  return f;
end $$;
revoke all on function public.current_family() from public;
grant execute on function public.current_family() to anon, authenticated, service_role;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'family_owner') then create role family_owner nologin noinherit; end if;
end $$;
alter role family_owner nobypassrls;
-- on Supabase the migrating role isn't a superuser: it must be able to act as family_owner to hand functions over
grant family_owner to current_user;
grant usage, create on schema public to family_owner;
grant usage, create on schema private to family_owner;
grant usage on schema auth to family_owner;
grant select, update, delete on auth.users to family_owner;
grant select on auth.mfa_factors to family_owner;
grant usage on schema storage to family_owner;
grant select, insert, update, delete on storage.objects to family_owner;
grant select on public.families to family_owner;
grant execute on function public.current_family() to family_owner;

-- 2 · drop the links and keys that change ------------------------------------------------------------------
do $$ declare r record; begin
  for r in select conrelid::regclass as t, conname from pg_constraint
           where connamespace = 'public'::regnamespace and contype = 'f'
             and confrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname = any (array['announcements', 'dm_conversations', 'events', 'persons', 'photos', 'thread_posts', 'threads'])) loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;
drop index if exists public.partnerships_pair, public.invitations_open_email, public.join_requests_one_open;

-- 3 · family_id on every family table ----------------------------------------------------------------------
alter table public.persons add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.parent_links add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.partnerships add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.profile_fields add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.members add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.invitations add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.consents add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.managers add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.deletion_requests add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.audit_log add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.family_info add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.photos add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.photo_tags add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.member_prefs add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.threads add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.thread_posts add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.reactions add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.welcome_emails add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.join_requests add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.mention_emails add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.member_presence add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.dm_conversations add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.dm_messages add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.ai_usage add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.push_subscriptions add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.push_queue add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.announcements add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.child_drafts add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.news_emails add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.weekly_emails add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.events add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.event_rsvps add column if not exists family_id uuid references public.families(id) on delete cascade;
do $$ declare t text; f uuid := (select id from public.families order by created_at limit 1); begin
  foreach t in array array['persons', 'parent_links', 'partnerships', 'profile_fields', 'members', 'invitations', 'consents', 'managers', 'deletion_requests', 'audit_log', 'family_info', 'photos', 'photo_tags', 'member_prefs', 'threads', 'thread_posts', 'reactions', 'welcome_emails', 'join_requests', 'mention_emails', 'member_presence', 'dm_conversations', 'dm_messages', 'ai_usage', 'push_subscriptions', 'push_queue', 'announcements', 'child_drafts', 'news_emails', 'weekly_emails', 'events', 'event_rsvps'] loop
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set family_id = $1 where family_id is null', t) using f;
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;
alter table public.persons alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.parent_links alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.partnerships alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.profile_fields alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.members alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.invitations alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.consents alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.managers alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.deletion_requests alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.audit_log alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.family_info alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.photos alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.photo_tags alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.member_prefs alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.threads alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.thread_posts alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.reactions alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.welcome_emails alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.join_requests alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.mention_emails alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.member_presence alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.dm_conversations alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.dm_messages alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.ai_usage alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.push_subscriptions alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.push_queue alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.announcements alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.child_drafts alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.news_emails alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.weekly_emails alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.events alter column family_id set default public.current_family(), alter column family_id set not null;
alter table public.event_rsvps alter column family_id set default public.current_family(), alter column family_id set not null;

-- 4 · keys ---------------------------------------------------------------------------------------------------
do $$ declare r record; begin
  -- primary keys that gain family_id, and the old unique constraints replaced below
  for r in select conrelid::regclass as t, conname from pg_constraint
           where connamespace = 'public'::regnamespace and ((contype = 'p' and conrelid::regclass::text = any (array['persons', 'parent_links', 'profile_fields', 'members', 'managers', 'family_info', 'photo_tags', 'member_prefs', 'reactions', 'welcome_emails', 'member_presence', 'ai_usage', 'weekly_emails', 'event_rsvps']))
              or (contype = 'u' and conrelid::regclass::text = any (array['members', 'mention_emails', 'dm_conversations', 'push_subscriptions', 'news_emails']))) loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;
alter table public.persons add primary key (family_id, id);
alter table public.parent_links add primary key (family_id, child_id, parent_id);
alter table public.profile_fields add primary key (family_id, person_id, field);
alter table public.members add primary key (family_id, user_id);
alter table public.managers add primary key (family_id, manager_person_id, person_id);
alter table public.family_info add primary key (family_id);
alter table public.photo_tags add primary key (family_id, photo_id, person_id);
alter table public.member_prefs add primary key (family_id, user_id);
alter table public.reactions add primary key (family_id, target_id, user_id, emoji);
alter table public.welcome_emails add primary key (family_id, user_id);
alter table public.member_presence add primary key (family_id, user_id);
alter table public.ai_usage add primary key (family_id, user_id, day, kind);
alter table public.weekly_emails add primary key (family_id, week);
alter table public.event_rsvps add primary key (family_id, event_id, user_id);
alter table public.threads add constraint threads_family_id_key unique (family_id, id);
alter table public.thread_posts add constraint thread_posts_family_id_key unique (family_id, id);
alter table public.photos add constraint photos_family_id_key unique (family_id, id);
alter table public.events add constraint events_family_id_key unique (family_id, id);
alter table public.dm_conversations add constraint dm_conversations_family_id_key unique (family_id, id);
alter table public.announcements add constraint announcements_family_id_key unique (family_id, id);
alter table public.members add constraint members_family_unique unique (family_id, person_id);
alter table public.mention_emails add constraint mention_emails_family_unique unique (family_id, user_id, thread_id, post_id);
alter table public.dm_conversations add constraint dm_conversations_family_unique unique (family_id, user_a, user_b);
alter table public.push_subscriptions add constraint push_subscriptions_family_unique unique (family_id, endpoint);
alter table public.news_emails add constraint news_emails_family_unique unique (family_id, user_id, announcement_id);
create unique index partnerships_pair on public.partnerships (family_id, least(person_a, person_b), greatest(person_a, person_b));
create unique index invitations_open_email on public.invitations (family_id, email) where accepted_at is null;
create unique index join_requests_one_open on public.join_requests (family_id, user_id) where status = 'pending';

-- 5 · links between family tables, now family-scoped -------------------------------------------------------
alter table public.parent_links add constraint parent_links_parent_id_fkey foreign key (family_id, parent_id) references public.persons (family_id, id) on delete cascade;
alter table public.parent_links add constraint parent_links_child_id_fkey foreign key (family_id, child_id) references public.persons (family_id, id) on delete cascade;
alter table public.partnerships add constraint partnerships_person_a_fkey foreign key (family_id, person_a) references public.persons (family_id, id) on delete cascade;
alter table public.partnerships add constraint partnerships_person_b_fkey foreign key (family_id, person_b) references public.persons (family_id, id) on delete cascade;
alter table public.profile_fields add constraint profile_fields_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.members add constraint members_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete set null (person_id);
alter table public.invitations add constraint invitations_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.consents add constraint consents_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.managers add constraint managers_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.managers add constraint managers_manager_person_id_fkey foreign key (family_id, manager_person_id) references public.persons (family_id, id) on delete cascade;
alter table public.deletion_requests add constraint deletion_requests_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.family_info add constraint family_info_welcome_dm_from_fkey foreign key (family_id, welcome_dm_from) references public.persons (family_id, id) on delete set null (welcome_dm_from);
alter table public.family_info add constraint family_info_roots_person_id_fkey foreign key (family_id, roots_person_id) references public.persons (family_id, id) on delete set null (roots_person_id);
alter table public.photos add constraint photos_event_id_fkey foreign key (family_id, event_id) references public.events (family_id, id) on delete set null (event_id);
alter table public.photo_tags add constraint photo_tags_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete cascade;
alter table public.photo_tags add constraint photo_tags_photo_id_fkey foreign key (family_id, photo_id) references public.photos (family_id, id) on delete cascade;
alter table public.threads add constraint threads_author_person_fkey foreign key (family_id, author_person) references public.persons (family_id, id) on delete set null (author_person);
alter table public.thread_posts add constraint thread_posts_author_person_fkey foreign key (family_id, author_person) references public.persons (family_id, id) on delete set null (author_person);
alter table public.thread_posts add constraint thread_posts_thread_id_fkey foreign key (family_id, thread_id) references public.threads (family_id, id) on delete cascade;
alter table public.thread_posts add constraint thread_posts_reply_to_fkey foreign key (family_id, reply_to) references public.thread_posts (family_id, id) on delete set null (reply_to);
alter table public.reactions add constraint reactions_thread_id_fkey foreign key (family_id, thread_id) references public.threads (family_id, id) on delete cascade;
alter table public.reactions add constraint reactions_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete set null (person_id);
alter table public.join_requests add constraint join_requests_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete set null (person_id);
alter table public.join_requests add constraint join_requests_decided_by_person_fkey foreign key (family_id, decided_by_person) references public.persons (family_id, id) on delete set null (decided_by_person);
alter table public.mention_emails add constraint mention_emails_thread_id_fkey foreign key (family_id, thread_id) references public.threads (family_id, id) on delete cascade;
alter table public.mention_emails add constraint mention_emails_post_id_fkey foreign key (family_id, post_id) references public.thread_posts (family_id, id) on delete cascade;
alter table public.dm_messages add constraint dm_messages_conversation_id_fkey foreign key (family_id, conversation_id) references public.dm_conversations (family_id, id) on delete cascade;
alter table public.announcements add constraint announcements_created_person_fkey foreign key (family_id, created_person) references public.persons (family_id, id) on delete set null (created_person);
alter table public.child_drafts add constraint child_drafts_child_person_fkey foreign key (family_id, child_person) references public.persons (family_id, id) on delete cascade;
alter table public.news_emails add constraint news_emails_announcement_id_fkey foreign key (family_id, announcement_id) references public.announcements (family_id, id) on delete cascade;
alter table public.events add constraint events_created_person_fkey foreign key (family_id, created_person) references public.persons (family_id, id) on delete set null (created_person);
alter table public.event_rsvps add constraint event_rsvps_event_id_fkey foreign key (family_id, event_id) references public.events (family_id, id) on delete cascade;
alter table public.event_rsvps add constraint event_rsvps_person_id_fkey foreign key (family_id, person_id) references public.persons (family_id, id) on delete set null (person_id);

-- 6 · the family wall ------------------------------------------------------------------------------------
create policy family_wall on public.persons as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.persons for all to family_owner using (true) with check (true);
create policy family_wall on public.parent_links as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.parent_links for all to family_owner using (true) with check (true);
create policy family_wall on public.partnerships as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.partnerships for all to family_owner using (true) with check (true);
create policy family_wall on public.profile_fields as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.profile_fields for all to family_owner using (true) with check (true);
create policy family_wall on public.members as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.members for all to family_owner using (true) with check (true);
create policy family_wall on public.invitations as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.invitations for all to family_owner using (true) with check (true);
create policy family_wall on public.consents as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.consents for all to family_owner using (true) with check (true);
create policy family_wall on public.managers as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.managers for all to family_owner using (true) with check (true);
create policy family_wall on public.deletion_requests as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.deletion_requests for all to family_owner using (true) with check (true);
create policy family_wall on public.audit_log as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.audit_log for all to family_owner using (true) with check (true);
create policy family_wall on public.family_info as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.family_info for all to family_owner using (true) with check (true);
create policy family_wall on public.photos as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.photos for all to family_owner using (true) with check (true);
create policy family_wall on public.photo_tags as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.photo_tags for all to family_owner using (true) with check (true);
create policy family_wall on public.member_prefs as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.member_prefs for all to family_owner using (true) with check (true);
create policy family_wall on public.threads as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.threads for all to family_owner using (true) with check (true);
create policy family_wall on public.thread_posts as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.thread_posts for all to family_owner using (true) with check (true);
create policy family_wall on public.reactions as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.reactions for all to family_owner using (true) with check (true);
create policy family_wall on public.welcome_emails as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.welcome_emails for all to family_owner using (true) with check (true);
create policy family_wall on public.join_requests as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.join_requests for all to family_owner using (true) with check (true);
create policy family_wall on public.mention_emails as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.mention_emails for all to family_owner using (true) with check (true);
create policy family_wall on public.member_presence as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.member_presence for all to family_owner using (true) with check (true);
create policy family_wall on public.dm_conversations as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.dm_conversations for all to family_owner using (true) with check (true);
create policy family_wall on public.dm_messages as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.dm_messages for all to family_owner using (true) with check (true);
create policy family_wall on public.ai_usage as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.ai_usage for all to family_owner using (true) with check (true);
create policy family_wall on public.push_subscriptions as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.push_subscriptions for all to family_owner using (true) with check (true);
create policy family_wall on public.push_queue as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.push_queue for all to family_owner using (true) with check (true);
create policy family_wall on public.announcements as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.announcements for all to family_owner using (true) with check (true);
create policy family_wall on public.child_drafts as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.child_drafts for all to family_owner using (true) with check (true);
create policy family_wall on public.news_emails as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.news_emails for all to family_owner using (true) with check (true);
create policy family_wall on public.weekly_emails as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.weekly_emails for all to family_owner using (true) with check (true);
create policy family_wall on public.events as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.events for all to family_owner using (true) with check (true);
create policy family_wall on public.event_rsvps as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.event_rsvps for all to family_owner using (true) with check (true);
grant select, insert, update, delete on all tables in schema public to family_owner;
grant usage, select, update on all sequences in schema public to family_owner;

-- 7 · functions --------------------------------------------------------------------------------------------
-- upserts name the new keys
do $$ declare r record; d text; n text; begin
  for r in select p.oid from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f'
             and pg_get_functiondef(p.oid) ~* 'on conflict \((user_id|week|user_id, day, kind|person_id, field|id)\)' loop
    d := pg_get_functiondef(r.oid);
    n := regexp_replace(d, 'on conflict \(user_id\)', 'on conflict (family_id, user_id)', 'gi');
    n := regexp_replace(n, 'on conflict \(week\)', 'on conflict (family_id, week)', 'gi');
    n := regexp_replace(n, 'on conflict \(user_id, day, kind\)', 'on conflict (family_id, user_id, day, kind)', 'gi');
    n := regexp_replace(n, 'on conflict \(person_id, field\)', 'on conflict (family_id, person_id, field)', 'gi');
    n := regexp_replace(n, 'on conflict \(id\)', 'on conflict (family_id, id)', 'gi');
    if n <> d then execute n; end if;
  end loop;
end $$;

-- a new login (made by the sign-in server, outside any family's request) joins every family that approved an invitation for it
create or replace function public.accept_invitation(uid uuid, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invitations%rowtype;
begin
  for inv in select * from invitations where email = lower(addr) and accepted_at is null and approved_at is not null loop
    perform set_config('fam.family', inv.family_id::text, true);   -- the welcome, audit and notice triggers belong to that family
    insert into members(family_id, user_id, person_id, role, invited_by)
    values (inv.family_id, uid, inv.person_id, inv.role, inv.invited_by)
    on conflict (family_id, user_id) do update set person_id = coalesce(members.person_id, excluded.person_id),
                                         role = case when members.role = 'admin' or excluded.role = 'admin'
                                                     then 'admin'::member_role else 'member'::member_role end;
    update invitations set accepted_at = now() where id = inv.id;
  end loop;
  perform set_config('fam.family', '', true);
end $$;
revoke all on function public.accept_invitation(uuid, text) from public, anon, authenticated;

-- a login is deleted only when it belongs to no family any more (a login can belong to several)
create or replace function private.drop_login_if_unused(uid uuid) returns void
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  if not exists (select 1 from public.members where user_id = uid) then delete from auth.users where id = uid; end if;
end $$;
revoke all on function private.drop_login_if_unused(uuid) from public, anon, authenticated;

do $$ declare d text; begin
  d := pg_get_functiondef('public.approve_join_replacing(uuid, text)'::regprocedure);
  d := replace(d, 'delete from auth.users where id = old.user_id;', 'perform private.drop_login_if_unused(old.user_id);');
  d := replace(d, '-- remove the old login entirely (member row and everything tied to it cascade)', '-- remove the old login from this family (and the login itself if no other family has it)');
  execute d;
end $$;

-- "Your families": the sites this login belongs to (address and name only), for the family switcher
create or replace function public.my_families() returns table (slug text, name text, current boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.name, f.id = current_family() from families f
   where exists (select 1 from members m where m.family_id = f.id and m.user_id = auth.uid() and m.status = 'active')
   order by f.name nulls last, f.slug
$$;
revoke all on function public.my_families() from public, anon;
grant execute on function public.my_families() to authenticated;

-- every security-definer function runs as family_owner (behind the wall), except the few that must work across
-- families or outside a family's request: the sign-in server's triggers, the request check itself, machine status
-- and the nightly retention, which only ever delete by age and report counts.
do $$ declare r record; begin
  for r in select p.oid::regprocedure as f, p.proname from pg_proc p
           where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef and p.prokind = 'f'
             and p.proname <> all (array['current_family', 'accept_invitation', 'on_auth_user_created', 'note_first_signin',
               'auth_user_guard', 'blocked_email', 'check_request', 'proxy_token_ok', 'proxy_token_set',
               'ops_record', 'ops_queues', 'ops_alerts_sync', 'retention_run', 'drop_login_if_unused', 'my_families']) loop
    execute format('alter function %s owner to family_owner', r.f);
  end loop;
end $$;
grant execute on all functions in schema public to family_owner;
grant execute on all functions in schema private to family_owner;
commit;

-- ===================================================== 0060_family_settings_and_jobs.sql
begin;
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
commit;

-- ===================================================== 0061_shared_worker.sql
begin;
-- 0061 · What the shared Worker (one for every family) needs from the database. All server-key only.

-- every family the Worker serves: address, name, state and traditions (no people, no emails)
create or replace function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[])
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;

-- which families have something waiting, so the Worker only visits those (counts only)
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
  )
  select w.family_id, sum(w.push)::int, sum(w.emails)::int from w join families f on f.id = w.family_id and f.status = 'active'
   group by w.family_id
$$;
revoke all on function public.families_with_work() from public, anon, authenticated;
grant execute on function public.families_with_work() to service_role;

-- the family's admins, for its daily reminder email (one family at a time, behind the wall)
create or replace function public.family_admin_emails() returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct lower(u.email::text) from members m join auth.users u on u.id = m.user_id
   where m.role = 'admin' and m.status = 'active' and u.email is not null
$$;
alter function public.family_admin_emails() owner to family_owner;
revoke all on function public.family_admin_emails() from public, anon, authenticated;
grant execute on function public.family_admin_emails() to service_role;
commit;

-- ===================================================== 0062_photo_files.sql
begin;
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
commit;

-- ===================================================== 0063_family_lifecycle.sql
begin;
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
commit;

-- ===================================================== 0064_family_owner_auth.sql
begin;
-- 0064 · On Supabase the auth schema belongs to supabase_admin, and the migrating role can't pass on its USAGE
-- (0059's grant does nothing there). family_owner needs it for auth.uid() and auth.jwt() in every function it owns,
-- so it inherits it from anon, which has exactly that and almost nothing else (anon's policies only ever refuse).
-- (family_owner was made noinherit in 0059, so this membership names inherit explicitly.)
grant anon to family_owner with inherit true;
commit;

-- ===================================================== 0065_family_photos_bucket.sql
begin;
-- 0065 · Shared platform: a private bucket for every family's photo files, <family_id>/<path>. No policies: only the
-- Worker reaches it, with the server key, after the database has said yes (photo_access, 0062). R2 can replace it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-photos', 'family-photos', false, 26214400, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
commit;

-- ===================================================== 0066_admin_family_counts.sql
begin;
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
commit;

-- ===================================================== 0067_paid_features.sql
begin;
-- 0067 · What the Family and Lifetime plans add over Free (Dec 2026): private notes between two relatives, family events,
-- writing help and speaking instead of typing (AI), plus (in the website itself) downloading the tree and choosing themes.
-- Enforced here for everything that writes: a Free family keeps reading what it already has (a lapsed plan loses nothing),
-- it just can't start new events or private notes, or use the AI. Notes to and from the Family Admin always work.
-- A self-hosted family (the single 'family' row) is on the Family plan, so nothing changes there.

create or replace function public.family_paid() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select f.plan in ('family', 'lifetime') from families f where f.id = current_family()), false)
$$;
alter function public.family_paid() owner to family_owner;
revoke all on function public.family_paid() from public, anon;
grant execute on function public.family_paid() to authenticated, service_role;

-- private notes: new ones only on a paid plan, except with the Family Admin (help and the site's own notices)
drop policy if exists paid_dm_send on public.dm_messages;
create policy paid_dm_send on public.dm_messages as restrictive for insert to authenticated
  with check (family_paid() or exists (select 1 from dm_conversations c where c.id = conversation_id
    and site_admin_uid() in (c.user_a, c.user_b)));
create or replace function public.dm_open(person text) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid; a uuid; b uuid; cid uuid;
begin
  if not is_member() then raise exception 'Only family members can send messages.'; end if;
  if person = 'site' then
    other := site_admin_uid();
    if other is null then raise exception 'There’s no family admin account to message.'; end if;
  else
    select user_id into other from members where person_id = person and status = 'active' limit 1;
    if other is null then raise exception 'They haven’t joined the site yet, so they can’t get messages. Invite them first.'; end if;
  end if;
  if other = auth.uid() then raise exception 'That’s you.'; end if;
  a := least(other, auth.uid()); b := greatest(other, auth.uid());
  select id into cid from dm_conversations where user_a = a and user_b = b;
  if cid is null then
    -- an earlier conversation still opens (to read) on Free; a new one needs the paid plan, except with the Family Admin
    if person <> 'site' and not family_paid() then raise exception 'Private notes come with the Family plan. Ask your family’s admin.'; end if;
    insert into dm_conversations(user_a, user_b) values (a, b) returning id into cid;
  end if;
  return cid;
end $$;
alter function public.dm_open(text) owner to family_owner;

-- family events: planning new ones is part of the paid plans (replies to existing ones still work)
drop policy if exists paid_events on public.events;
create policy paid_events on public.events as restrictive for insert to authenticated with check (family_paid());

-- writing help and voice: part of the paid plans (they run on paid AI)
create or replace function public.ai_allow(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int; used int; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not is_member() then raise exception 'Only family members who have joined can use writing help.'; end if;
  if am_minor() then raise exception 'Writing help isn’t available for anyone under 18.'; end if;
  if not family_paid() then raise exception 'Writing help and speaking instead of typing come with the Family plan. Ask your family’s admin.'; end if;
  lim := case what when 'rewrite' then 60 when 'voice' then 40 else null end;
  if lim is null then raise exception 'Unknown kind of writing help.'; end if;
  insert into ai_usage(user_id, day, kind, n) values (auth.uid(), today, what, 1)
  on conflict (family_id, user_id, day, kind) do update set n = ai_usage.n + 1
  where ai_usage.n < lim
  returning n into used;
  if used is null then
    raise exception 'You’ve used writing help a lot today. It will be ready again tomorrow.';
  end if;
  return lim - used;
end $$;
alter function public.ai_allow(text) owner to family_owner;
commit;

-- ===================================================== 0068_letters_quiet_presence.sql
begin;
-- 0068 · Letters, not chat (Dec 2026). Messages are now called Letters and Talk is Family notes (new wording in the website, in dm_open and in phone notifications).
-- Being shown as "online" is now something a member turns on in My privacy, off by default: the column defaults to false,
-- a member with no saved choice counts as off, and everyone's current setting is reset to off once (the owner's decision).
-- dm_open and the push triggers follow the new names.

alter table public.member_prefs alter column show_online set default false;

do $$
declare f record;
begin
  for f in select distinct family_id from public.member_prefs where show_online loop
    perform set_config('fam.family', f.family_id::text, true);
    update public.member_prefs set show_online = false where family_id = f.family_id and show_online;
  end loop;
end $$;

create or replace function public.heartbeat(here boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare people jsonb; unread int; kid boolean := am_minor();
begin
  if not is_member() then raise exception 'Only family members.'; end if;
  if here and not kid then
    insert into member_presence(user_id, last_seen_at) values (auth.uid(), now())
      on conflict (family_id, user_id) do update set last_seen_at = now();
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('p', m.person_id,
           'seen', case when not kid and not is_minor(m.person_id) and coalesce(mp.show_online, false) and coalesce(me.show_online, false) then pr.last_seen_at end,
           'h', kid or is_minor(m.person_id) or not (coalesce(mp.show_online, false) and coalesce(me.show_online, false)))), '[]')
    into people
    from members m
    left join member_presence pr on pr.user_id = m.user_id
    left join member_prefs mp on mp.user_id = m.user_id
    left join member_prefs me on me.user_id = auth.uid()
   where m.status = 'active' and m.person_id is not null and m.user_id <> auth.uid();
  select coalesce(sum(l.unread), 0)::int into unread from dm_list() l;
  return jsonb_build_object('people', people, 'unread', unread, 'now', now());
end $$;
alter function public.heartbeat(boolean) owner to family_owner;

create or replace function public.dm_open(person text) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid; a uuid; b uuid; cid uuid;
begin
  if not is_member() then raise exception 'Only family members can write letters.'; end if;
  if person = 'site' then
    other := site_admin_uid();
    if other is null then raise exception 'There’s no Family Admin account to write to.'; end if;
  else
    select user_id into other from members where person_id = person and status = 'active' limit 1;
    if other is null then raise exception 'They haven’t joined the site yet, so they can’t get letters. Invite them first.'; end if;
  end if;
  if other = auth.uid() then raise exception 'That’s you.'; end if;
  a := least(other, auth.uid()); b := greatest(other, auth.uid());
  select id into cid from dm_conversations where user_a = a and user_b = b;
  if cid is null then
    -- an earlier conversation still opens (to read) on Free; a new one needs the paid plan, except with the Family Admin
    if person <> 'site' and not family_paid() then raise exception 'Letters come with the Family plan. Ask your family’s admin.'; end if;
    insert into dm_conversations(user_a, user_b) values (a, b) returning id into cid;
  end if;
  return cid;
end $$;
alter function public.dm_open(text) owner to family_owner;

-- phone notifications use the new names (who, never what, as before)
create or replace function public.push_on_dm() returns trigger
language plpgsql security definer set search_path = public as $$
declare c dm_conversations; other uuid; who text; whose text;
begin
  begin
    select * into c from dm_conversations where id = new.conversation_id;
    other := case when new.sender = c.user_a then c.user_b else c.user_a end;
    who := coalesce(push_name(new.sender), 'Someone');
    select person_id into whose from members where user_id = new.sender;
    if whose is null and new.sender = site_admin_uid() then whose := 'site'; end if;
    perform push_enqueue(other, 'message', 'New letter', who || ' wrote you a letter', '#/chat' || coalesce('/' || whose, ''), 'dm-' || new.conversation_id);
  exception when others then raise warning 'push (message): %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public.push_on_mention() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  begin
    select coalesce(nullif(trim(given_name), ''), 'Someone') into who from persons where id = new.by_person;
    perform push_enqueue(new.user_id, 'mention', 'Family notes', coalesce(who, 'Someone') || ' mentioned you in Family notes', '#/talk/' || new.thread_id, 'mention-' || new.thread_id);
  exception when others then raise warning 'push: %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public.push_on_thread() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  begin
    who := coalesce(push_first(new.author_person), push_name(new.author), 'Someone');
    for uid in select user_id from members where status = 'active' and user_id <> new.author loop
      perform push_once(uid, 'talk', 'Family notes', who || ' wrote a new note', '#/talk/' || new.id, 'talk-' || new.id, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (thread): %', sqlerrm;
  end;
  return null;
end $$;

create or replace function public.push_on_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid; who text;
begin
  begin
    who := coalesce(push_first(new.author_person), push_name(new.author), 'Someone');
    for uid in select distinct x from (
                 select t.author as x from threads t where t.id = new.thread_id
                 union select p.author from thread_posts p where p.thread_id = new.thread_id) s
               where x is not null and x <> new.author loop
      perform push_once(uid, 'talk', 'Family notes', who || ' replied to a note you’re in', '#/talk/' || new.thread_id, 'reply-' || new.thread_id, interval '1 hour');
    end loop;
  exception when others then raise warning 'push (reply): %', sqlerrm;
  end;
  return null;
end $$;
commit;

-- ===================================================== 0069_plan_and_family_switcher.sql
begin;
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
commit;

-- ===================================================== 0070_festivals_and_craft_colours.sql
begin;
-- 0070 (Dec 2026): "Which festivals does your family keep?" and craft colours.
--  · family_info.festivals: the festival groups the family keeps (several at once, so mixed families see all of theirs).
--    It only decides what the calendar, greetings and reminders show; nobody's faith is stored on a person.
--  · five colours named after textiles and building arts (indigo, kalamkari, ikat, jali, mural), never after faiths.
alter table public.family_info add column if not exists festivals text[]
  check (festivals is null or festivals <@ array['national', 'hindu', 'north', 'tamil', 'kerala', 'bengal', 'punjab', 'maharashtra',
    'gujarat', 'telugu', 'karnataka', 'sikh', 'muslim', 'christian', 'jain', 'buddhist', 'odisha', 'assam', 'sindhi', 'parsi',
    'goa', 'kerala_christian']::text[]);

alter table public.family_info drop constraint if exists family_info_theme_check;
alter table public.family_info add constraint family_info_theme_check
  check (theme is null or theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'indigo', 'kalamkari', 'ikat', 'jali', 'mural',
    'vatavan', 'clean', 'spotlight', 'playful', 'instagram', 'glass', 'aurora'));

alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('', 'blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'indigo', 'kalamkari', 'ikat', 'jali', 'mural',
    'vatavan', 'instagram', 'glass', 'aurora', 'clean', 'spotlight', 'playful'));
commit;

-- ===================================================== 0071_tamil_two_registers.sql
begin;
-- 0071: Tamil gets two family-word registers (Dec 2026). 'tamil' now uses the words most Tamil homes use
-- (Kanavar, Anni, Athaan, Mama for Athai's husband); 'tamil_iyer' keeps the Iyer and Iyengar words
-- (Aathukaarar, Manni, Athimber). The family's traditions may now be 'tamil_iyer'.

alter table public.family_info drop constraint if exists family_info_community_check;
alter table public.family_info add constraint family_info_community_check
  check (community is null or community in ('hindi', 'punjabi', 'bengali', 'marathi', 'gujarati', 'urdu', 'tamil', 'tamil_iyer',
    'telugu', 'kannada', 'malayalam', 'odia', 'assamese', 'konkani', 'sindhi', 'kashmiri', 'parsi', 'goan_catholic',
    'syrian_christian', 'nepali', 'manipuri', 'khasi', 'mizo', 'tulu', 'kodava', 'anglo_indian', 'bohra', 'khoja', 'english'));
commit;

-- ===================================================== 0072_support_agent.sql
begin;
begin;
-- 0072 · Support (Dec 2026). Help & FAQ moves into a Support helper (the round button at the bottom right of every page).
-- The helper answers from the site's own help and from the page the member is on (Worker /ai/support, Workers AI);
-- when it can't, the member reports an issue and a ticket is opened here:
--   kind 'family'  a question for the family (a wrong name, a missing relative, who can see what): the family's admins
--                  get an email and answer it in Admin → Support;
--   kind 'site'    a fault in the website itself: also sent to Vatavan (the Worker emails REMINDER_EMAIL). Admins can
--                  send a family ticket on to Vatavan with support_escalate().
-- The asker sees their own tickets and the admins' replies; admins see every ticket of their family. Nothing is shared
-- with other relatives. The helper reads only the help text and the asker's own page and role, never other people's details.
-- ai_allow('support'): every adult member, every plan (help is never a paid extra), 40 questions a day. Under-18s get the
-- written help without AI and can still report an issue. Tickets are deleted 180 days after they were last touched.

create table if not exists public.support_tickets (
  id                 uuid primary key default gen_random_uuid(),
  family_id          uuid not null default public.current_family() references public.families(id) on delete cascade,
  created_by         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id          text,
  question           text not null check (length(btrim(question)) between 3 and 2000),
  transcript         jsonb not null default '[]'::jsonb check (jsonb_typeof(transcript) = 'array' and pg_column_size(transcript) < 16000),
  page               text check (page is null or (length(page) <= 200 and page ~ '^#/')),
  kind               text not null default 'family' check (kind in ('family', 'site')),
  status             text not null default 'open' check (status in ('open', 'answered', 'closed')),
  reply              text check (reply is null or length(reply) <= 4000),
  replied_by_person  text,
  replied_at         timestamptz,
  escalated_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  admins_told_at     timestamptz,           -- the family's admins were emailed about it
  vatavan_told_at    timestamptz,           -- Vatavan was emailed about it (site tickets)
  asker_told_at      timestamptz            -- the asker was emailed the latest reply
);
create index if not exists support_tickets_family on public.support_tickets (family_id, status, created_at desc);
alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from public, anon, authenticated;
drop policy if exists family_wall on public.support_tickets;
drop policy if exists family_owner_all on public.support_tickets;
drop policy if exists support_read on public.support_tickets;
create policy family_wall on public.support_tickets as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.support_tickets for all to family_owner using (true) with check (true);
create policy support_read on public.support_tickets for select to authenticated using (created_by = auth.uid() or public.is_admin());
grant select on public.support_tickets to authenticated;
grant select, insert, update, delete on public.support_tickets to family_owner;
drop trigger if exists audit_support_tickets on public.support_tickets;
create trigger audit_support_tickets after insert or update or delete on public.support_tickets for each row execute function public.audit();

-- a member reports an issue (10 a day, 20 open at once)
create or replace function public.support_open(q text, chat jsonb default '[]'::jsonb, at_page text default null, k text default 'family')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid;
begin
  if not is_member() then raise exception 'Only family members can report an issue.'; end if;
  if k not in ('family', 'site') then raise exception 'Choose what kind of issue this is.'; end if;
  if (select count(*) from support_tickets where created_by = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You’ve reported a lot today. Your admins will get back to you; try again tomorrow.';
  end if;
  if (select count(*) from support_tickets where created_by = auth.uid() and status = 'open') >= 20 then
    raise exception 'You have 20 issues waiting already. Close one that’s sorted first.';
  end if;
  if chat is null or jsonb_typeof(chat) <> 'array' then chat := '[]'::jsonb; end if;
  insert into support_tickets (person_id, question, transcript, page, kind)
  values (my_person_id(), btrim(q), chat, nullif(btrim(coalesce(at_page, '')), ''), k)
  returning id into tid;
  return tid;
end $$;
alter function public.support_open(text, jsonb, text, text) owner to family_owner;

-- the asker closes their own ticket (sorted), or an admin closes any
create or replace function public.support_close(tid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update support_tickets set status = 'closed', updated_at = now()
   where id = tid and (created_by = auth.uid() or is_admin());
  if not found then raise exception 'That issue isn’t yours to close.'; end if;
end $$;
alter function public.support_close(uuid) owner to family_owner;

-- an admin answers (the asker gets an email and sees it under Your issues)
create or replace function public.support_reply(tid uuid, body text, done boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_admin() then raise exception 'Only admins can answer issues.'; end if;
  if length(btrim(coalesce(body, ''))) < 2 then raise exception 'Write a reply first.'; end if;
  update support_tickets set reply = btrim(body), replied_by_person = my_person_id(), replied_at = now(),
         status = case when done then 'closed' else 'answered' end, asker_told_at = null, updated_at = now()
   where id = tid;
  if not found then raise exception 'That issue is no longer there.'; end if;
end $$;
alter function public.support_reply(uuid, text, boolean) owner to family_owner;

-- an admin sends a family ticket on to Vatavan (the website's own team)
create or replace function public.support_escalate(tid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_admin() then raise exception 'Only admins can send an issue to Vatavan.'; end if;
  update support_tickets set kind = 'site', escalated_at = now(), vatavan_told_at = null, status = 'open', updated_at = now()
   where id = tid and kind = 'family';
  if not found then raise exception 'That issue has gone to Vatavan already.'; end if;
end $$;
alter function public.support_escalate(uuid) owner to family_owner;

revoke all on function public.support_open(text, jsonb, text, text), public.support_close(uuid),
  public.support_reply(uuid, text, boolean), public.support_escalate(uuid) from public, anon;
grant execute on function public.support_open(text, jsonb, text, text), public.support_close(uuid),
  public.support_reply(uuid, text, boolean), public.support_escalate(uuid) to authenticated;

-- server only: what the Worker should email (who = 'admins' | 'vatavan' | 'asker'), one family at a time
create or replace function public.support_due()
returns table (id uuid, who text, email text, asker text, question text, page text, kind text, reply text, family text, site text)
language sql stable security definer set search_path = public, pg_temp as $$
  with t as (
    select s.*, coalesce((select trim(p.given_name || ' ' || coalesce(p.surname, '')) from persons p where p.id = s.person_id), 'A family member') as asker_name
      from support_tickets s where s.updated_at > now() - interval '7 days'
  ), fam as (select f.name, f.slug from families f where f.id = current_family())
  select t.id, 'admins', a.email, t.asker_name, t.question, t.page, t.kind, null::text, (select name from fam), (select slug from fam)
    from t cross join lateral (select e as email from family_admin_emails() e) a
   where t.admins_told_at is null
  union all
  select t.id, 'vatavan', null, t.asker_name, t.question, t.page, t.kind, null, (select name from fam), (select slug from fam)
    from t where t.kind = 'site' and t.vatavan_told_at is null
  union all
  select t.id, 'asker', lower(u.email::text), t.asker_name, t.question, t.page, t.kind, t.reply, (select name from fam), (select slug from fam)
    from t join auth.users u on u.id = t.created_by
   where t.reply is not null and t.asker_told_at is null and u.email is not null
$$;
alter function public.support_due() owner to family_owner;

create or replace function public.support_sent(ids uuid[], who text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if who = 'admins' then update support_tickets set admins_told_at = now() where id = any(ids);
  elsif who = 'vatavan' then update support_tickets set vatavan_told_at = now() where id = any(ids);
  elsif who = 'asker' then update support_tickets set asker_told_at = now() where id = any(ids);
  end if;
end $$;
alter function public.support_sent(uuid[], text) owner to family_owner;

-- nightly: tickets untouched for 180 days go
create or replace function public.support_tidy() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; n int := 0; k int;
begin
  for f in select distinct family_id from support_tickets where updated_at < now() - interval '180 days' loop
    perform set_config('fam.family', f.family_id::text, true);
    delete from support_tickets where family_id = f.family_id and updated_at < now() - interval '180 days';
    get diagnostics k = row_count; n := n + k;
  end loop;
  return n;
end $$;
-- support_tidy works across families (stays owned by postgres, like retention_run)

revoke all on function public.support_due(), public.support_sent(uuid[], text), public.support_tidy() from public, anon, authenticated;
grant execute on function public.support_due(), public.support_sent(uuid[], text), public.support_tidy() to service_role;

-- the helper's own allowance: every adult member, every plan
alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('rewrite', 'voice', 'support'));

create or replace function public.ai_allow(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int; used int; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not is_member() then raise exception 'Only family members who have joined can use writing help.'; end if;
  if am_minor() then raise exception 'Writing help isn’t available for anyone under 18.'; end if;
  if what <> 'support' and not family_paid() then raise exception 'Writing help and speaking instead of typing come with the Family plan. Ask your family’s admin.'; end if;
  lim := case what when 'rewrite' then 60 when 'voice' then 40 when 'support' then 40 else null end;
  if lim is null then raise exception 'Unknown kind of writing help.'; end if;
  insert into ai_usage(user_id, day, kind, n) values (auth.uid(), today, what, 1)
  on conflict (family_id, user_id, day, kind) do update set n = ai_usage.n + 1
  where ai_usage.n < lim
  returning n into used;
  if used is null then
    raise exception '%', case when what = 'support' then 'You’ve asked the helper a lot today. Report an issue instead, or try again tomorrow.'
                              else 'You’ve used writing help a lot today. It will be ready again tomorrow.' end;
  end if;
  return lim - used;
end $$;
alter function public.ai_allow(text) owner to family_owner;

-- the Worker's 10-minute loop also looks at support emails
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
    union all select family_id, 0, 1 from support_tickets where updated_at > now() - interval '7 days'
       and (admins_told_at is null or (kind = 'site' and vatavan_told_at is null) or (reply is not null and asker_told_at is null))
  )
  select w.family_id, sum(w.push)::int, sum(w.emails)::int from w join families f on f.id = w.family_id and f.status = 'active'
   group by w.family_id
$$;
commit;
commit;

-- ===================================================== 0073_family_site_settings.sql
begin;
-- 0073 · A family's own site settings on the shared platform (Dec 2026, for bringing pbvrfamily.com onto Vatavan).
-- Set only by Vatavan (server key); members can't read or change them. Every column is optional: a family without
-- them looks exactly as before (<slug>.vatavan.com, the shared sender, "the Family Admin", the abstract sign-in art).
--   domain       the family's own address (e.g. pbvrfamily.com), served alongside <slug>.vatavan.com
--   email_from   the family's own sender (its domain must be verified with the email service first)
--   admin_name   how help and emails name the admin; admin_short a shorter form; admin_phone for help and email footers
--   site_files   which of the family's own public files the Worker serves instead of the shared ones (the pre-blurred
--                sign-in backdrop and the link-preview image). Never a sharp photo of a person: see invariant 1.

alter table public.families
  add column if not exists domain      text,
  add column if not exists email_from  text,
  add column if not exists admin_name  text,
  add column if not exists admin_short text,
  add column if not exists admin_phone text,
  add column if not exists site_files  text[] not null default '{}';

do $$ begin
  alter table public.families add constraint families_domain_ok
    check (domain is null or (domain ~ '^([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$' and length(domain) <= 100 and domain !~ '(^|\.)vatavan\.com$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_domain_unique unique (domain);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.families add constraint families_email_from_ok
    check (email_from is null or (email_from ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$' and length(email_from) <= 120));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_admin_ok
    check (coalesce(length(admin_name), 0) <= 80 and coalesce(length(admin_short), 0) <= 40
       and (admin_phone is null or admin_phone ~ '^\+?[0-9 ()-]{6,24}$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_site_files_ok
    check (site_files <@ array['login/a.jpg', 'login/b.jpg', 'og-image.jpg']::text[]);
exception when duplicate_object then null; end $$;

-- the Worker's list of families gains these settings (still no people, no member emails)
drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[])
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
commit;

-- ===================================================== 0074_family_reads_of_logins.sql
begin;
-- 0074: family code can read its own family's logins again; welcome emails wait for the first sign-in.
--
-- Supabase keeps row-level security on for auth.users and auth.mfa_factors (no policies). Since 0059, family
-- functions are owned by family_owner, which does not bypass row-level security, so every one that read those
-- tables saw nothing: no welcome, mention, notice, weekly, support or admin emails were found to send, Admin →
-- Members showed "Never" for last sign-in, inviting someone who already had a login didn't link them, and
-- has_mfa() was always false (an admin who turned on 2-step would still have lost admin after 7 days).
-- (Tests didn't notice: the stand-in auth tables had row-level security off. They have it on now.)
--
-- Fix: two views owned by postgres (which may read auth) that show family code only the logins of the current
-- family: its members, its join requests and its invitations (plus the caller's own login), and only the columns
-- family code uses. Every family_owner function that named auth.users / auth.mfa_factors is rewritten to read
-- these instead. Writes to auth.users (removing a login) stay with the postgres-owned helpers.

create or replace view private.family_logins with (security_barrier = true) as
  select u.id, u.email, u.last_sign_in_at
    from auth.users u
   where public.current_family() is not null
     and (u.id = auth.uid()
          or exists (select 1 from public.members m where m.user_id = u.id and m.family_id = public.current_family())
          or exists (select 1 from public.join_requests r where r.user_id = u.id and r.family_id = public.current_family())
          or exists (select 1 from public.invitations i where lower(i.email) = lower(u.email) and i.family_id = public.current_family()));

create or replace view private.family_mfa_factors with (security_barrier = true) as
  select f.id, f.user_id, f.factor_type, f.status
    from auth.mfa_factors f
   where public.current_family() is not null
     and (f.user_id = auth.uid()
          or exists (select 1 from public.members m where m.user_id = f.user_id and m.family_id = public.current_family()));

revoke all on private.family_logins, private.family_mfa_factors from public, anon, authenticated;
grant select on private.family_logins, private.family_mfa_factors to family_owner;

-- Point every family function at the views. Safe to run twice (nothing left to replace the second time).
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proowner = 'family_owner'::regrole
              and p.prosrc ~* 'auth\.(users|mfa_factors)'
  loop
    d := pg_get_functiondef(r.oid);
    d := regexp_replace(d, 'auth\.users\M', 'private.family_logins', 'gi');
    d := regexp_replace(d, 'auth\.mfa_factors\M', 'private.family_mfa_factors', 'gi');
    execute d;   -- create or replace keeps the owner (family_owner) and the grants
  end loop;
end $$;

-- Welcome emails go out once the person has actually signed in. A welcome is queued when an account is linked to
-- a person, which happens as soon as a sign-in link is sent (that creates the login), so it now waits for
-- members.first_signin_at (set by note_first_signin when they first sign in) and stays due for 14 days from then.
create or replace function public.welcome_due()
returns table (user_id uuid, email text, given_name text, invited_by_name text, admins text, people int)
language sql stable security definer set search_path = public as $$
  select w.user_id, u.email::text, p.given_name,
         (select trim(ip.given_name || ' ' || ip.surname) from members im join persons ip on ip.id = im.person_id
           where im.user_id = m.invited_by),
         (select string_agg(trim(ap.given_name || ' ' || ap.surname), ', ' order by ap.given_name)
            from members am join persons ap on ap.id = am.person_id
           where am.role = 'admin' and am.status = 'active'),
         (select count(*)::int from persons)
    from welcome_emails w
    join private.family_logins u on u.id = w.user_id
    join members m on m.user_id = w.user_id and m.status = 'active'
    join persons p on p.id = m.person_id
   where w.sent_at is null and m.first_signin_at is not null
     and m.first_signin_at > now() - interval '14 days' and u.email is not null
   order by m.first_signin_at
   limit 20
$$;
alter function public.welcome_due() owner to family_owner;
revoke all on function public.welcome_due() from public, anon, authenticated;
grant execute on function public.welcome_due() to service_role;

-- The health check counts a welcome as stuck only once it is due (signed in more than 30 minutes ago).
create or replace function public.ops_queues()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'welcome_stuck', (select count(*) from welcome_emails w join auth.users u on u.id = w.user_id
                        join members m on m.user_id = w.user_id and m.status = 'active'
                       where w.sent_at is null and u.email is not null and m.first_signin_at is not null
                         and m.first_signin_at < now() - interval '30 minutes' and m.first_signin_at > now() - interval '14 days'),
    'mentions_stuck', (select count(*) from mention_emails q join auth.users u on u.id = q.user_id
                         join members m on m.user_id = q.user_id and m.status = 'active'
                         left join member_prefs mp on mp.user_id = q.user_id
                         left join thread_posts tp on tp.id = q.post_id
                        where q.sent_at is null and u.email is not null and coalesce(mp.email_mentions, true)
                          and (q.post_id is null or tp.id is not null)
                          and q.queued_at < now() - interval '30 minutes' and q.queued_at > now() - interval '3 days'),
    'joins_stuck', (select count(*) from join_requests r
                     where r.status = 'pending' and r.notified_at is null
                       and r.created_at < now() - interval '30 minutes' and r.created_at > now() - interval '30 days'),
    'members', (select count(*) from members where status = 'active'),
    'runs', coalesce((select jsonb_object_agg(job, jsonb_build_object('last_run_at', last_run_at, 'last_ok_at', last_ok_at, 'ok', ok, 'detail', detail)) from ops_runs), '{}'::jsonb)
  )
$$;

-- A member row is checked for an earlier sign-in before it exists (so before the family view can see the login):
-- a yes/no helper owned by postgres answers that one question, for family code only.
create or replace function private.login_signed_in(uid uuid) returns boolean
language sql stable security definer set search_path = pg_temp as $$
  select exists (select 1 from auth.users u where u.id = uid and u.last_sign_in_at is not null)
$$;
revoke all on function private.login_signed_in(uuid) from public, anon, authenticated;
grant execute on function private.login_signed_in(uuid) to family_owner;

create or replace function public.member_first_signin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.first_signin_at is null and private.login_signed_in(new.user_id) then
    new.first_signin_at := now();
  end if;
  return new;
end $$;
commit;

-- ===================================================== 0075_family_reply_to.sql
begin;
-- 0075 · Where replies to a family's emails go (Dec 2026, for pbvrfamily.com on Vatavan's shared sender).
-- Set only by Vatavan (server key), like the 0073 settings; members can't read or change it. Empty = no Reply-To, as
-- before. The address must receive mail (e.g. family@pbvrfamily.com, forwarded to the admin by Cloudflare Email Routing).

alter table public.families add column if not exists reply_to text;

do $$ begin
  alter table public.families add constraint families_reply_to_ok
    check (reply_to is null or (reply_to ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$' and length(reply_to) <= 120));
exception when duplicate_object then null; end $$;

drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[],
               reply_to text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files, f.reply_to
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
commit;

-- ===================================================== 0076_app_icon.sql
begin;
-- 0076 · The family's app icon (Dec 2026). Set by the family's admins in Set up your family → App icon, like the
-- family's traditions and look (0057). Empty = the icon of the family's traditions (web/src/lib/appicon.ts): the gopuram
-- for South Indian families, the tradition's floor art for others, the banyan when there is none. The shared Worker
-- serves the chosen style's files under the standard icon names (reminders/src/shared.ts iconPath()).

alter table public.family_info add column if not exists app_icon text;

do $$ begin
  alter table public.family_info add constraint family_info_app_icon_ok
    check (app_icon is null or app_icon in ('banyan', 'gopuram', 'kolam', 'rangoli', 'alpana', 'jali', 'vine', 'diya', 'lotus'));
exception when duplicate_object then null; end $$;

-- the Worker's list of families gains the icon (still no people, no member emails)
drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[],
               reply_to text, app_icon text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files, f.reply_to, i.app_icon
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
commit;

-- ===================================================== 0077_tighten_grants.sql
begin;
-- 0077 · Tighter table rights (Dec 2026 audit, after moving pbvrfamily.com onto the shared platform).
--
-- 1. No member or visitor ever needs TRUNCATE, TRIGGER or REFERENCES on a table. TRUNCATE in particular skips
--    row-level security, so it must not be granted, even though the data API (PostgREST) has no way to call it.
-- 2. policy_versions (the consent wording) is shared by every family on the shared platform. A family admin
--    could change it for all families. New wording comes only from a migration (CLAUDE.md conventions), so
--    members and admins may only read it.
-- 3. dev_docs (the old DevCenter, removed from the website in Dec 2026) has no family_id, so on the shared
--    platform one family's admin could read what another family's admin wrote. Nobody uses it: lock it.
-- Safe to run twice.

do $$
declare t record;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', t.relname);
  end loop;
end $$;

drop policy if exists policy_admin on public.policy_versions;
revoke insert, update, delete on public.policy_versions from anon, authenticated;

drop policy if exists dev_docs_admin on public.dev_docs;
revoke all on public.dev_docs from anon, authenticated;
commit;

-- ===================================================== 0078_family_health.sql
begin;
-- Family health (Dec 2026): how many relatives have joined, signed in, visited this week and month, and are stuck
-- (never signed in, invitations unopened, requests waiting). Counts only, for admins only: no names, emails or dates
-- of any one person, so members who hide their online status aren't exposed. Visits come from member_presence
-- (heartbeat), which is never recorded for under-18s.
create or replace function public.family_health() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when not is_admin() then null else jsonb_build_object(
    'members', (select count(*) from members m where m.status = 'active' and m.person_id is not null),
    'signed_in', (select count(*) from members m where m.status = 'active' and m.person_id is not null and m.first_signin_at is not null),
    'never_signed_in', (select count(*) from members m where m.status = 'active' and m.person_id is not null and m.first_signin_at is null),
    'active_7d', (select count(*) from member_presence pr join members m on m.family_id = pr.family_id and m.user_id = pr.user_id
                   where m.status = 'active' and pr.last_seen_at > now() - interval '7 days'),
    'active_30d', (select count(*) from member_presence pr join members m on m.family_id = pr.family_id and m.user_id = pr.user_id
                   where m.status = 'active' and pr.last_seen_at > now() - interval '30 days'),
    'invites_waiting', (select count(*) from invitations i where i.accepted_at is null and i.approved_at is not null),
    'invites_to_approve', (select count(*) from invitations i where i.accepted_at is null and i.approved_at is null),
    'requests_waiting', (select count(*) from join_requests j where j.status = 'pending'),
    'living_adults', (select count(*) from persons p where p.is_living and (p.birth_year is null or p.birth_year <= extract(year from now())::int - 18)),
    'not_invited', (select count(*) from persons p
                     where p.is_living and (p.birth_year is null or p.birth_year <= extract(year from now())::int - 18)
                       and not exists (select 1 from members m where m.person_id = p.id)
                       and not exists (select 1 from invitations i where i.person_id = p.id and i.accepted_at is null))
  ) end
$$;
alter function public.family_health() owner to family_owner;
revoke all on function public.family_health() from public, anon;
grant execute on function public.family_health() to authenticated;
commit;

-- ===================================================== 0079_comeback_email.sql
begin;
-- "It's been a while" (Dec 2026): a personal email to a member who joined but hasn't visited in three weeks, at most
-- once a month, only when something is waiting for them: a question someone asked them in family notes (Memories),
-- or new photos, notes or relatives since their last visit. Built only from what the member could see on the site
-- (Memories titles, counts of photos without a declined tag, of new notes and of people who joined). Never sent to
-- under-18s or to anyone who turned it off (member_prefs.email_comeback, My privacy **It's been a while**).
-- comeback_due() is server-key only: it returns email addresses. comeback_emails holds when each was last sent
-- (machine status, like weekly_emails, so not audited).

alter table public.member_prefs add column if not exists email_comeback boolean not null default true;

create table if not exists public.comeback_emails (
  family_id uuid not null default public.current_family() references public.families(id) on delete cascade,
  user_id   uuid not null,
  sent_at   timestamptz not null default now(),
  primary key (family_id, user_id)
);
alter table public.comeback_emails enable row level security;
revoke all on public.comeback_emails from public, anon, authenticated;
drop policy if exists family_wall on public.comeback_emails;
drop policy if exists family_owner_all on public.comeback_emails;
create policy family_wall on public.comeback_emails as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.comeback_emails for all to family_owner using (true) with check (true);
grant select, insert, update, delete on public.comeback_emails to family_owner;

create or replace function public.comeback_due()
returns table (user_id uuid, email text, given_name text, last_seen timestamptz, questions int, question text, photos int, notes int, joined int)
language sql stable security definer set search_path = public, pg_temp as $$
  with m as (
    select m.user_id, u.email, p.given_name, m.person_id,
           greatest(coalesce(pr.last_seen_at, '-infinity'), coalesce(u.last_sign_in_at, '-infinity'), m.first_signin_at) as seen
      from members m
      join private.family_logins u on u.id = m.user_id
      join persons p on p.id = m.person_id
      left join member_presence pr on pr.family_id = m.family_id and pr.user_id = m.user_id
      left join member_prefs mp on mp.family_id = m.family_id and mp.user_id = m.user_id
      left join comeback_emails c on c.family_id = m.family_id and c.user_id = m.user_id
     where m.status = 'active' and m.first_signin_at is not null and u.email is not null
       and coalesce(mp.email_comeback, true) and not is_minor(m.person_id)
       and (c.sent_at is null or c.sent_at < now() - interval '30 days')
  )
  select m.user_id, m.email, m.given_name, m.seen, q.n, q.title, ph.n, nt.n, jn.n
    from m
    cross join lateral (
      select count(*)::int as n, (array_agg(t.title order by t.created_at desc))[1] as title
        from threads t
       where t.category = 'memories' and m.person_id = any(t.mentions) and t.author is distinct from m.user_id
         and not exists (select 1 from thread_posts tp where tp.thread_id = t.id and tp.author = m.user_id)) q
    cross join lateral (
      select count(*)::int as n from photos ph
       where ph.created_at > m.seen and not exists (select 1 from photo_tags pt where pt.photo_id = ph.id and pt.status = 'declined')) ph
    cross join lateral (select count(*)::int as n from threads t where t.created_at > m.seen) nt
    cross join lateral (select count(*)::int as n from members x where x.status = 'active' and x.first_signin_at > m.seen and x.user_id <> m.user_id) jn
   where m.seen < now() - interval '21 days' and q.n + ph.n + nt.n + jn.n > 0
   order by m.seen
   limit 50
$$;
alter function public.comeback_due() owner to family_owner;

-- the Worker calls this only after the email service has accepted the emails
create or replace function public.comeback_sent(ids uuid[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into comeback_emails(user_id) select unnest(ids)
    on conflict (family_id, user_id) do update set sent_at = now()
$$;
alter function public.comeback_sent(uuid[]) owner to family_owner;
revoke all on function public.comeback_due(), public.comeback_sent(uuid[]) from public, anon, authenticated;
grant execute on function public.comeback_due(), public.comeback_sent(uuid[]) to service_role;
commit;

-- ===================================================== 0080_switch_family_domain.sql
begin;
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
commit;

-- ===================================================== 0081_plan_split.sql
begin;
-- 0081 · A new split between Free, Family and Lifetime (Dec 2026).
-- Free gets a taste of the two things families ask for most: one upcoming family event at a time, and replies to a
-- letter a relative wrote to them (starting a letter stays on the Family plan). In the website itself: star birthdays
-- and shraddhams by tithi, each day's nakshatra and tithi, the photo slideshow and the family health panel move to the
-- Family plan; Lifetime gets 25 GB, the family's own web address and a print-shop file of the tree.
-- As before, nothing a family already has is hidden or deleted when it is on Free.

-- events: on Free, one upcoming (not cancelled, not over) event in the whole family, whoever it's for
create or replace function public.free_event_slot() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select family_paid() or not exists (
    select 1 from events e where e.family_id = current_family() and e.cancelled_at is null
      and coalesce(e.ends_at, e.starts_at) > now())
$$;
alter function public.free_event_slot() owner to family_owner;
revoke all on function public.free_event_slot() from public, anon;
grant execute on function public.free_event_slot() to authenticated, service_role;

drop policy if exists paid_events on public.events;
create policy paid_events on public.events as restrictive for insert to authenticated with check (free_event_slot());

-- letters: on Free, a reply in a conversation where the other person has written (opening a new one is still paid, dm_open)
create or replace function public.dm_they_wrote(conv uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from dm_messages m where m.family_id = current_family() and m.conversation_id = conv
    and m.sender <> auth.uid() and in_conversation(conv))
$$;
alter function public.dm_they_wrote(uuid) owner to family_owner;
revoke all on function public.dm_they_wrote(uuid) from public, anon;
grant execute on function public.dm_they_wrote(uuid) to authenticated, service_role;

drop policy if exists paid_dm_send on public.dm_messages;
create policy paid_dm_send on public.dm_messages as restrictive for insert to authenticated
  with check (family_paid()
    or exists (select 1 from dm_conversations c where c.id = conversation_id and site_admin_uid() in (c.user_a, c.user_b))
    or dm_they_wrote(conversation_id));

-- Lifetime families: at least 25 GB for photos (billing.ts quotaGb sets it from now on)
update public.families set photo_quota_gb = greatest(photo_quota_gb, 25) where plan = 'lifetime';
commit;

-- ===================================================== 0082_own_calendar.sql
begin;
-- 0082 · Days by your own calendar (Dec 2026). Every Indian tradition keeps a person's birthday and the day they are
-- remembered in its own way, so each person can say which calendar their family keeps for them (own_calendar:
-- tithi / tamil / malayali / hijri / parsi / date), with the values that calendar needs when the full date isn't known:
-- birth_tithi and death_tithi ("Bhadrapada|Krishna Panchami", Hindu lunar month), death_star (Malayali sraddham,
-- "Karkidakam" month index as Tamil month name|nakshatram) and feast_day (Catholic name day, "MMDD|Saint").
-- Only calendars and dates: nothing about caste, sub-caste or biradari is ever stored (no field for it exists, by design).

alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam',
  'engagement', 'engaged_to', 'marital_status',
  'naamkaran', 'annaprashan', 'mundan', 'amrit_sanchar', 'dastar_bandi',
  'aqiqah', 'bismillah', 'hajj', 'baptism', 'first_communion', 'confirmation', 'gurdwara',
  'own_calendar', 'birth_tithi', 'death_tithi', 'death_star', 'feast_day'));

alter table public.profile_fields drop constraint if exists profile_fields_own_calendar_format;
alter table public.profile_fields add constraint profile_fields_own_calendar_format check (
  (field <> 'own_calendar' or value in ('tithi', 'tamil', 'malayali', 'hijri', 'parsi', 'date'))
  and (field not in ('birth_tithi', 'death_tithi', 'death_star') or value ~ '^[A-Za-z]+\|[A-Za-z ]{3,40}$')
  and (field <> 'feast_day' or value ~ '^(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])\|.{0,80}$'));
commit;

-- ===================================================== 0083_reminders_own_calendar.sql
begin;
-- 0083 · The admin's daily and monthly reminders follow each person's own calendar (Dec 2026).
-- reminder_feed() also returns own_calendar, birth_tithi, death_tithi, death_star and feast_day, so the Worker can work
-- out star, tithi, Islamic and Parsi birthdays and remembrance days (and feast days) with the website's own rules
-- (web/src/lib/owndays.ts). The Sunday "This week in the family" email was retired the same day: the Worker no longer
-- sends it; its tables and functions stay, unused, and nothing is deleted.

drop function if exists public.reminder_feed();
create function public.reminder_feed()
returns table (
  id text, name text, given_name text, gender text, is_living boolean, birth_year int,
  birth_date text, birth_shared boolean, death_date text, janma_nakshatram text, shraddha_tithi text,
  parents text, partner text,
  own_calendar text, birth_tithi text, death_tithi text, death_star text, feast_day text
)
language sql stable security definer set search_path = public as $$
  select p.id,
         trim(p.given_name || ' ' || p.surname),
         p.given_name, p.gender, p.is_living, p.birth_year,
         bd.value,
         coalesce(bd.visibility = 'family' and (not p.is_living or has_consent(p.id)), false),
         p.death_date,
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'janma_nakshatram'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'shraddha_tithi'),
         (select string_agg(pp.given_name, ' & ' order by pp.gender desc, pp.given_name)
            from parent_links pl join persons pp on pp.family_id = pl.family_id and pp.id = pl.parent_id
           where pl.family_id = p.family_id and pl.child_id = p.id),
         (select q.given_name from partnerships pt
            join persons q on q.family_id = pt.family_id and q.id = case when pt.person_a = p.id then pt.person_b else pt.person_a end
           where pt.family_id = p.family_id and (pt.person_a = p.id or pt.person_b = p.id) and pt.is_current limit 1),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'own_calendar'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'birth_tithi'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'death_tithi'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'death_star'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'feast_day')
    from persons p
    left join profile_fields bd on bd.family_id = p.family_id and bd.person_id = p.id and bd.field = 'birth_date'
   where bd.value is not null or p.death_date is not null
      or exists (select 1 from profile_fields v where v.family_id = p.family_id and v.person_id = p.id
                  and v.field in ('janma_nakshatram', 'shraddha_tithi', 'birth_tithi', 'death_tithi', 'death_star', 'feast_day'))
$$;
alter function public.reminder_feed() owner to family_owner;
revoke all on function public.reminder_feed() from public, anon, authenticated;
grant execute on function public.reminder_feed() to service_role;
comment on function public.reminder_feed() is
  'Server-only feed for the reminders worker: birthdays, remembrance days, and days by each person''s own calendar.';
commit;

-- ===================================================== 0084_ideas.sql
begin;
-- 0084: the ideas board (Dec 2026). Family members suggest what Vatavan should do next and vote on it, inside the
-- family sites only (owner's choice: no public form on vatavan.com). One board for every family on the shared platform,
-- so these two tables are Vatavan's own (no family wall; listed as cross-family in tests/shared/two_family.sql).
-- Members never read them directly, only through the functions below; Vatavan reviews them in #admin (Edge Function, server key).
-- A suggestion is private to Vatavan until Vatavan rewords and publishes it (public_title/public_body, status
-- considering/planned/done), so no family's names or details reach the shared board. Under-18s don't suggest.

create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_id uuid references public.families(id) on delete cascade,      -- private: which family it came from
  submitted_by uuid references auth.users(id) on delete set null,       -- private: the member who sent it
  category text not null default 'other' check (category in ('tree', 'calendar', 'photos', 'notes', 'privacy', 'looks', 'other')),
  title text not null check (char_length(title) between 3 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  status text not null default 'new' check (status in ('new', 'considering', 'planned', 'done', 'declined')),
  public_title text check (public_title is null or char_length(public_title) between 3 and 120),
  public_body text check (public_body is null or char_length(public_body) <= 1000),
  reply text check (reply is null or char_length(reply) <= 1000),        -- Vatavan's note back to whoever sent it
  decided_at timestamptz,
  votes integer not null default 0,
  check (status in ('new', 'declined') or public_title is not null)    -- nothing is shown without Vatavan's own wording
);
create index if not exists ideas_status on public.ideas (status, votes desc);
create index if not exists ideas_by on public.ideas (submitted_by);

create table if not exists public.idea_votes (
  idea_id uuid not null references public.ideas(id) on delete cascade,
  voter text not null check (voter ~ '^u:[0-9a-f-]{36}$'),            -- u:<login id>
  created_at timestamptz not null default now(),
  primary key (idea_id, voter)
);

alter table public.ideas enable row level security;
alter table public.idea_votes enable row level security;
revoke all on public.ideas, public.idea_votes from public, anon, authenticated;

-- a member suggests something (5 a day each, 20 a day per family); the text reaches only Vatavan
create or replace function public.idea_submit(p_title text, p_body text default '', p_category text default 'other')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare nid uuid; t text := btrim(coalesce(p_title, '')); b text := btrim(coalesce(p_body, ''));
begin
  if not is_member() then raise exception 'Only family members can suggest ideas.'; end if;
  if am_minor() then raise exception 'Ask a parent to send this idea for you.'; end if;
  if char_length(t) < 3 then raise exception 'Give your idea a short title.'; end if;
  if char_length(t) > 120 then raise exception 'Keep the title under 120 letters.'; end if;
  if char_length(b) > 2000 then raise exception 'Keep the details under 2,000 letters.'; end if;
  if p_category is null or p_category not in ('tree', 'calendar', 'photos', 'notes', 'privacy', 'looks', 'other') then p_category := 'other'; end if;
  if (select count(*) from ideas where submitted_by = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Thank you for all the ideas! Send more tomorrow.';
  end if;
  if (select count(*) from ideas where family_id = current_family() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Your family has sent a lot of ideas today. Try again tomorrow.';
  end if;
  insert into ideas (family_id, submitted_by, category, title, body)
  values (current_family(), auth.uid(), p_category, t, b) returning id into nid;
  return nid;
end $$;

-- the board as a member sees it: what Vatavan has published (its own wording), and the member's own suggestions
create or replace function public.ideas_board() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me text := 'u:' || coalesce(auth.uid()::text, '');
begin
  if not is_member() then raise exception 'Only family members can see the ideas board.'; end if;
  return jsonb_build_object(
    'ideas', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.public_title, 'body', coalesce(i.public_body, ''),
        'status', i.status, 'category', i.category, 'votes', i.votes,
        'voted', exists (select 1 from idea_votes v where v.idea_id = i.id and v.voter = me))
        order by array_position(array['planned', 'considering', 'done'], i.status), i.votes desc, i.created_at desc)
      from (select * from ideas where status in ('considering', 'planned', 'done') order by votes desc limit 150) i), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'status', m.status, 'reply', m.reply,
        'created_at', m.created_at) order by m.created_at desc)
      from (select * from ideas where submitted_by = auth.uid() order by created_at desc limit 50) m), '[]'::jsonb));
end $$;

-- a member votes for a published idea still open (considering or planned), or takes the vote back
create or replace function public.idea_vote(p_id uuid, p_on boolean) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare me text := 'u:' || auth.uid()::text; n integer;
begin
  if not is_member() then raise exception 'Only family members can vote.'; end if;
  if am_minor() then raise exception 'Ask a parent to vote for this idea.'; end if;
  if not exists (select 1 from ideas where id = p_id and status in ('considering', 'planned')) then
    raise exception 'Voting has closed for that idea.';
  end if;
  if p_on then insert into idea_votes (idea_id, voter) values (p_id, me) on conflict do nothing;
  else delete from idea_votes where idea_id = p_id and voter = me; end if;
  update ideas set votes = (select count(*) from idea_votes where idea_id = p_id) where id = p_id returning votes into n;
  return n;
end $$;

revoke all on function public.idea_submit(text, text, text), public.ideas_board(), public.idea_vote(uuid, boolean) from public, anon;
grant execute on function public.idea_submit(text, text, text), public.ideas_board(), public.idea_vote(uuid, boolean) to authenticated;
grant select, insert, update, delete on public.ideas, public.idea_votes to service_role;
commit;

-- ===================================================== 0085_account_family_stats.sql
begin;
-- 0085 · vatavan.com account page (10 Dec 2026): the counts an admin sees about their own family websites on
-- vatavan.com, for the addresses the Edge Function has already matched to their sign-up. Server key only, counts
-- and dates only: never a name, an email or anything anyone wrote.
create or replace function public.account_family_stats(p_slugs text[])
returns table(slug text, plan text, quota_gb integer, domain text, people integer, living integer, people_7d integer,
              members integer, joined integer, joined_7d integer, active_30d integer, invites_open integer,
              photos integer, photo_bytes bigint, notes integer, events_ahead integer, last_seen timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.slug, f.plan, f.photo_quota_gb, f.domain,
    (select count(*) from persons p where p.family_id = f.id)::int,
    (select count(*) from persons p where p.family_id = f.id and p.is_living)::int,
    (select count(*) from persons p where p.family_id = f.id and p.created_at > now() - interval '7 days')::int,
    (select count(*) from members m where m.family_id = f.id and m.status = 'active')::int,
    (select count(*) from members m where m.family_id = f.id and m.status = 'active' and m.first_signin_at is not null)::int,
    (select count(*) from members m where m.family_id = f.id and m.first_signin_at > now() - interval '7 days')::int,
    (select count(*) from members m join auth.users u on u.id = m.user_id
      where m.family_id = f.id and m.status = 'active' and u.last_sign_in_at > now() - interval '30 days')::int,
    (select count(*) from invitations i where i.family_id = f.id and i.accepted_at is null)::int,
    (select count(*) from photos x where x.family_id = f.id)::int,
    coalesce((select sum(x.bytes) from photo_files x where x.family_id = f.id), 0)::bigint,
    (select count(*) from threads t where t.family_id = f.id)::int,
    (select count(*) from events e where e.family_id = f.id and e.cancelled_at is null and e.starts_at > now())::int,
    (select max(u.last_sign_in_at) from members m join auth.users u on u.id = m.user_id where m.family_id = f.id)
  from families f
  where f.slug = any(p_slugs)
$$;
revoke all on function public.account_family_stats(text[]) from public, anon, authenticated;
grant execute on function public.account_family_stats(text[]) to service_role;
commit;

-- ===================================================== 0086_whatsapp_reminders.sql
begin;
-- Family days on WhatsApp (Dec 2026): an admin may add their own WhatsApp number in My privacy and then gets one short
-- message at 7 am the day before family days (shared birthdays, remembrance days, star birthdays), from Vatavan's
-- WhatsApp Business number through Zoho (template vatavan_family_day). Only names and the kind of day, never years,
-- ages, private birth dates or shraddhams (those stay in the admin's email). Admins only, never under-18s, and only by
-- their own choice: nobody else can add or read someone's number. The number is used for nothing else.
-- whatsapp_numbers is readable only by the server (wa_recipients); members get their own number masked (wa_mine).
-- Audited without the number.

create table if not exists public.whatsapp_numbers (
  family_id    uuid not null default public.current_family() references public.families(id) on delete cascade,
  user_id      uuid not null,
  phone        text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  agreed_at    timestamptz not null default now(),
  last_sent_on date,
  primary key (family_id, user_id),
  foreign key (family_id, user_id) references public.members (family_id, user_id) on delete cascade
);
alter table public.whatsapp_numbers enable row level security;
revoke all on public.whatsapp_numbers from public, anon, authenticated;
drop policy if exists family_wall on public.whatsapp_numbers;
drop policy if exists family_owner_all on public.whatsapp_numbers;
create policy family_wall on public.whatsapp_numbers as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.whatsapp_numbers for all to family_owner using (true) with check (true);
grant select, insert, update, delete on public.whatsapp_numbers to family_owner;

-- who turned it on or off, never the number
create or replace function public.wa_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.whatsapp_numbers := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and old.phone = new.phone then return new; end if; -- the daily "sent" stamp is machine status
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'whatsapp_numbers', r.user_id::text, null, jsonb_build_object('user_id', r.user_id, 'whatsapp', tg_op <> 'DELETE'));
  return r;
end $$;
alter function public.wa_audit() owner to family_owner;
revoke all on function public.wa_audit() from public, anon, authenticated;
drop trigger if exists whatsapp_numbers_audit on public.whatsapp_numbers;
create trigger whatsapp_numbers_audit after insert or update or delete on public.whatsapp_numbers
  for each row execute function public.wa_audit();

-- +91 ••••• ••210
create or replace function public.wa_mask(phone text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when phone is null then null else regexp_replace(left(phone, length(phone) - 3), '[0-9]', '•', 'g') || right(phone, 3) end
$$;

-- an admin adds or changes their own number (a plain 10-digit number is taken as India)
create or replace function public.wa_set(phone text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := regexp_replace(coalesce(phone, ''), '[\s().-]', '', 'g');
begin
  if not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  if am_minor() then raise exception 'Family days on WhatsApp are for adults.'; end if;
  if n ~ '^00' then n := '+' || substr(n, 3); end if;
  if n ~ '^0?[6-9][0-9]{9}$' then n := '+91' || right(n, 10); end if;
  if n !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'That doesn’t look like a phone number. Type it with the country code, like +91 98765 43210.'; end if;
  insert into whatsapp_numbers(user_id, phone) values (auth.uid(), n)
    on conflict (family_id, user_id) do update set phone = excluded.phone, agreed_at = now();
  return wa_mask(n);
end $$;

create or replace function public.wa_clear() returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from whatsapp_numbers w where w.user_id = auth.uid()
$$;

create or replace function public.wa_mine() returns table (phone text, agreed_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select wa_mask(w.phone), w.agreed_at from whatsapp_numbers w where w.user_id = auth.uid()
$$;

-- the server: this family's active admins with a number, not yet messaged for this day
create or replace function public.wa_recipients(day date) returns table (user_id uuid, phone text)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id, w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
   where m.status = 'active' and m.role = 'admin' and (m.person_id is null or not is_minor(m.person_id))
     and (w.last_sent_on is null or w.last_sent_on < day)
$$;

-- called only after Zoho accepted the message
create or replace function public.wa_sent(uid uuid, day date) returns void
language sql security definer set search_path = public, pg_temp as $$
  update whatsapp_numbers w set last_sent_on = day where w.user_id = uid
$$;

alter function public.wa_set(text) owner to family_owner;
alter function public.wa_clear() owner to family_owner;
alter function public.wa_mine() owner to family_owner;
alter function public.wa_recipients(date) owner to family_owner;
alter function public.wa_sent(uuid, date) owner to family_owner;
revoke all on function public.wa_mask(text), public.wa_set(text), public.wa_clear(), public.wa_mine(), public.wa_recipients(date), public.wa_sent(uuid, date) from public, anon, authenticated;
grant execute on function public.wa_set(text), public.wa_clear(), public.wa_mine() to authenticated;
grant execute on function public.wa_recipients(date), public.wa_sent(uuid, date) to service_role;
grant execute on function public.wa_mask(text) to family_owner;
commit;

-- ===================================================== 0087_whatsapp_signin_and_bounces.sql
begin;
-- WhatsApp for every adult member, confirmed first (Dec 2026), and email bounce alerts.
--
-- 1. WhatsApp number, confirmed: any adult member may add their own WhatsApp number (whatsapp_numbers, 0086). Nothing
--    is sent to it until they confirm it with a 6-digit code we send there (wa_issue_code, server only; wa_confirm),
--    so a mistyped number never receives anything meant for them. Then they choose:
--      sign_in     a WhatsApp copy of each sign-in code (the email still goes every time: WhatsApp doesn't work in
--                  every country, so it is only ever an extra copy);
--      family_days admins only: the 7 am family-day message (0086).
--    At most 3 codes a day per person and 5 tries per code. Never under-18s (contact details, invariant 5).
-- 2. Email bounces: the email service tells the shared Worker when an email bounced (signed webhook); the address,
--    hard or soft and a short reason go in private.email_bounces (no family wall: an address is not a family's;
--    server only). Admins see only which of their own family's people or invitations bounced (family_bounces(),
--    person ids and a short reason, never the address), so they can check the spelling or ask for another address.
--    Rows go after 180 days (retention), or when that address later receives an email fine (mail_bounce_clear).

-- ------------------------------------------------------------------ 1. WhatsApp, confirmed
alter table public.whatsapp_numbers add column if not exists verified_at timestamptz;
alter table public.whatsapp_numbers add column if not exists sign_in boolean not null default false;
alter table public.whatsapp_numbers add column if not exists family_days boolean not null default false;
alter table public.whatsapp_numbers add column if not exists code_hash text;
alter table public.whatsapp_numbers add column if not exists code_expires timestamptz;
alter table public.whatsapp_numbers add column if not exists code_tries int not null default 0;
alter table public.whatsapp_numbers add column if not exists codes_on date;
alter table public.whatsapp_numbers add column if not exists codes_sent int not null default 0;
-- numbers saved under 0086 were for family days
update public.whatsapp_numbers set family_days = true where not family_days and verified_at is null and code_hash is null;

-- audit: who turned it on, off, confirmed it or changed their choices; never the number or the code
create or replace function public.wa_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.whatsapp_numbers := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and old.phone = new.phone and old.verified_at is not distinct from new.verified_at
     and old.sign_in = new.sign_in and old.family_days = new.family_days then return new; end if; -- codes and stamps are machine status
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'whatsapp_numbers', r.user_id::text, null,
          jsonb_build_object('user_id', r.user_id, 'whatsapp', tg_op <> 'DELETE', 'confirmed', r.verified_at is not null,
                             'sign_in', r.sign_in, 'family_days', r.family_days));
  return r;
end $$;
alter function public.wa_audit() owner to family_owner;

-- +91 •••••••210: the country code and the last three digits
create or replace function public.wa_mask(phone text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when phone is null then null else left(phone, 3) || regexp_replace(substr(phone, 4, length(phone) - 6), '[0-9]', '•', 'g') || right(phone, 3) end
$$;

drop function if exists public.wa_set(text);
drop function if exists public.wa_mine();

-- add or change my number (a new number needs confirming again); choices left null stay as they are
create or replace function public.wa_set(phone text, sign_in boolean default null, family_days boolean default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := regexp_replace(coalesce(phone, ''), '[\s().-]', '', 'g');
begin
  if not is_member() then raise exception 'Only family members can add a WhatsApp number.'; end if;
  if am_minor() then raise exception 'WhatsApp messages are for adults.'; end if;
  if coalesce(family_days, false) and not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  if n ~ '^00' then n := '+' || substr(n, 3); end if;
  if n ~ '^0?[6-9][0-9]{9}$' then n := '+91' || right(n, 10); end if;
  if n !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'That doesn’t look like a phone number. Type it with the country code, like +91 98765 43210.'; end if;
  insert into whatsapp_numbers as w (user_id, phone, sign_in, family_days)
    values (auth.uid(), n, coalesce(wa_set.sign_in, false), coalesce(wa_set.family_days, false))
    on conflict (family_id, user_id) do update set
      phone = excluded.phone,
      agreed_at = now(),
      verified_at = case when w.phone = excluded.phone then w.verified_at end,
      code_hash = case when w.phone = excluded.phone then w.code_hash end,
      sign_in = coalesce(wa_set.sign_in, w.sign_in),
      family_days = coalesce(wa_set.family_days, w.family_days);
  return wa_mask(n);
end $$;

-- change my choices without retyping the number
create or replace function public.wa_choose(sign_in boolean, family_days boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if family_days and not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  update whatsapp_numbers w set sign_in = wa_choose.sign_in, family_days = wa_choose.family_days where w.user_id = auth.uid();
end $$;

create or replace function public.wa_mine() returns table (phone text, agreed_at timestamptz, confirmed boolean, sign_in boolean, family_days boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select wa_mask(w.phone), w.agreed_at, w.verified_at is not null, w.sign_in, w.family_days from whatsapp_numbers w where w.user_id = auth.uid()
$$;

-- the Worker, with the member's own session: whose number is waiting to be confirmed (theirs only)
create or replace function public.wa_pending() returns table (user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id from whatsapp_numbers w where w.user_id = auth.uid() and w.verified_at is null and is_member() and not am_minor()
$$;

-- the Worker (server key): a fresh code for that member, to send by WhatsApp; never readable by the member
create or replace function public.wa_issue_code(uid uuid) returns table (code text, phone text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.whatsapp_numbers; c text;
begin
  if auth.uid() is not null then raise exception 'Server only.'; end if;
  select * into w from whatsapp_numbers x where x.user_id = uid and x.verified_at is null for update;
  if not found then return; end if;
  if w.codes_on = current_date and w.codes_sent >= 3 then raise exception 'Three codes were sent today. Try again tomorrow.'; end if;
  c := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  update whatsapp_numbers x set code_hash = encode(sha256(convert_to(c, 'UTF8')), 'hex'), code_expires = now() + interval '10 minutes', code_tries = 0,
         codes_sent = case when x.codes_on = current_date then x.codes_sent + 1 else 1 end, codes_on = current_date
   where x.user_id = uid;
  return query select c, w.phone;
end $$;

-- the member types the code they got on WhatsApp
create or replace function public.wa_confirm(code text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.whatsapp_numbers;
begin
  select * into w from whatsapp_numbers x where x.user_id = auth.uid() for update;
  if not found or w.code_hash is null then raise exception 'Ask for a code first.'; end if;
  if w.code_expires < now() then raise exception 'That code has expired. Ask for a new one.'; end if;
  if w.code_tries >= 5 then raise exception 'Too many tries. Ask for a new code.'; end if;
  if encode(sha256(convert_to(coalesce(code, ''), 'UTF8')), 'hex') <> w.code_hash then
    update whatsapp_numbers x set code_tries = x.code_tries + 1 where x.user_id = auth.uid();
    return false;
  end if;
  update whatsapp_numbers x set verified_at = now(), code_hash = null, code_expires = null, code_tries = 0 where x.user_id = auth.uid();
  return true;
end $$;

-- family days go only to confirmed numbers of active admins who chose them
create or replace function public.wa_recipients(day date) returns table (user_id uuid, phone text)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id, w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
   where m.status = 'active' and m.role = 'admin' and (m.person_id is null or not is_minor(m.person_id))
     and w.verified_at is not null and w.family_days
     and (w.last_sent_on is null or w.last_sent_on < day)
$$;

-- the sign-in hook (server key): the confirmed number of this family's active adult member with this email, if they chose it
create or replace function public.wa_signin_number(e text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
    join private.family_logins l on l.id = w.user_id
   where lower(l.email) = lower(e) and m.status = 'active' and (m.person_id is null or not is_minor(m.person_id))
     and w.verified_at is not null and w.sign_in
   limit 1
$$;

alter function public.wa_set(text, boolean, boolean) owner to family_owner;
alter function public.wa_choose(boolean, boolean) owner to family_owner;
alter function public.wa_mine() owner to family_owner;
alter function public.wa_pending() owner to family_owner;
alter function public.wa_issue_code(uuid) owner to family_owner;
alter function public.wa_confirm(text) owner to family_owner;
alter function public.wa_recipients(date) owner to family_owner;
alter function public.wa_signin_number(text) owner to family_owner;
revoke all on function public.wa_set(text, boolean, boolean), public.wa_choose(boolean, boolean), public.wa_mine(), public.wa_pending(),
  public.wa_issue_code(uuid), public.wa_confirm(text), public.wa_recipients(date), public.wa_signin_number(text) from public, anon, authenticated;
grant execute on function public.wa_set(text, boolean, boolean), public.wa_choose(boolean, boolean), public.wa_mine(), public.wa_pending(), public.wa_confirm(text) to authenticated;
grant execute on function public.wa_issue_code(uuid), public.wa_recipients(date), public.wa_signin_number(text), public.wa_pending() to service_role;

-- ------------------------------------------------------------------ 2. Email bounces
create table if not exists private.email_bounces (
  email      text primary key check (email = lower(email) and length(email) <= 320),
  hard       boolean not null,
  reason     text not null default '' check (length(reason) <= 200),
  bounced_at timestamptz not null default now(),
  times      int not null default 1
);
alter table private.email_bounces enable row level security;
revoke all on private.email_bounces from public, anon, authenticated;
grant select on private.email_bounces to family_owner;
drop policy if exists family_owner_read on private.email_bounces;
create policy family_owner_read on private.email_bounces for select to family_owner using (true);

-- the shared Worker, after checking the webhook's signature (an address belongs to no one family, so no family wall)
create or replace function public.mail_bounce_record(e text, hard boolean, why text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is not null then raise exception 'Server only.'; end if;
  insert into private.email_bounces as b (email, hard, reason) values (lower(trim(e)), hard, left(coalesce(why, ''), 200))
    on conflict (email) do update set hard = b.hard or excluded.hard, reason = excluded.reason, bounced_at = now(), times = b.times + 1;
  select count(*) into n from private.email_bounces where bounced_at > now() - interval '1 hour';
  return n; -- bounces in the last hour, for the health alert
end $$;

create or replace function public.mail_bounce_clear(e text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from private.email_bounces where email = lower(trim(e))
$$;

-- admins: which of this family's people or invitations had an email bounce (ids and a short reason, never addresses)
create or replace function public.family_bounces()
returns table (kind text, person_id text, hard boolean, reason text, bounced_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'member', m.person_id, b.hard, b.reason, b.bounced_at
    from members m join private.family_logins l on l.id = m.user_id join private.email_bounces b on b.email = lower(l.email)
   where is_admin() and m.status = 'active' and (l.last_sign_in_at is null or l.last_sign_in_at < b.bounced_at) -- signed in since: mail gets through
  union all
  select 'invitation', i.person_id, b.hard, b.reason, b.bounced_at
    from invitations i join private.email_bounces b on b.email = lower(i.email)
   where is_admin() and i.accepted_at is null
  order by 5 desc
  limit 100
$$;
alter function public.family_bounces() owner to family_owner;

revoke all on function public.mail_bounce_record(text, boolean, text), public.mail_bounce_clear(text), public.family_bounces() from public, anon, authenticated;
grant execute on function public.mail_bounce_record(text, boolean, text), public.mail_bounce_clear(text) to service_role;
grant execute on function public.family_bounces() to authenticated;

-- retention: bounce records go after 180 days
create or replace function public.mail_bounce_tidy() returns int
language sql security definer set search_path = public, pg_temp as $$
  with d as (delete from private.email_bounces where bounced_at < now() - interval '180 days' returning 1) select count(*)::int from d
$$;
revoke all on function public.mail_bounce_tidy() from public, anon, authenticated;
grant execute on function public.mail_bounce_tidy() to service_role;
commit;

-- ===================================================== 0088_short_addresses.sql
begin;
-- Two-letter family addresses (12 Dec 2026, owner's decision: kg.vatavan.com). Only Vatavan gives one, through
-- vatavan.rename_family(); a new sign-up still needs at least 3 letters (family_create(), the sign-up pages).
alter table public.families drop constraint if exists families_slug_check;
alter table public.families add constraint families_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$');
commit;

-- ===================================================== 0089_family_name.sql
begin;
-- The family's name, kept apart from its web address and changed by the family's own admins (12 Dec 2026, owner's
-- request after balasubramanian became kg.vatavan.com, a family that calls itself Kizhakkencherry Gramam).
-- The name shows in the site's title, menus, emails' sender name and the home-screen app name (the shared Worker
-- reads public.families.name, cached for a minute). Only this family's row; audited.
grant update (name) on public.families to family_owner;
drop policy if exists families_own_name on public.families;
create policy families_own_name on public.families for update to family_owner
  using (id = (select public.current_family())) with check (id = (select public.current_family()));

create or replace function public.set_family_name(p_name text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
        was text;
begin
  if not is_admin() then raise exception 'Only the family’s admins can change its name.'; end if;
  if char_length(n) < 2 or char_length(n) > 60 then raise exception 'Use 2 to 60 letters for the family name.'; end if;
  if n ~ '[<>{}\[\]\\|@#$%^*=~`]' or n ~* '(https?:|www\.|\.(com|in|org|net)\b)' then
    raise exception 'Use letters, spaces and simple punctuation (like - or ’) in the family name.';
  end if;
  select name into was from families where id = current_family();
  if was is not distinct from n then return n; end if;
  update families set name = n where id = current_family();
  insert into audit_log(actor, action, table_name, record_key, before, after)
    values (auth.uid(), 'UPDATE', 'families', 'name', jsonb_build_object('name', was), jsonb_build_object('name', n));
  return n;
end $$;
alter function public.set_family_name(text) owner to family_owner;
revoke all on function public.set_family_name(text) from public, anon;
grant execute on function public.set_family_name(text) to authenticated;
commit;

-- ===================================================== 0090_family_admin_contacts.sql
begin;
-- Who to write to about a family's plan (12 Dec 2026): the email and first name of each active admin of one family,
-- for Vatavan's own messages (a voucher offer from vatavan.com's #admin). Server key only; cross-family by design.
create or replace function public.family_admin_contacts(p_slug text)
returns table (email text, first_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.email::text, nullif(split_part(btrim(coalesce(p.given_name, '')), ' ', 1), '')
    from public.families f
    join public.members m on m.family_id = f.id and m.role = 'admin' and m.status = 'active'
    join auth.users u on u.id = m.user_id
    left join public.persons p on p.family_id = f.id and p.id = m.person_id
   where f.slug = p_slug and u.email is not null
   order by m.created_at
$$;
revoke all on function public.family_admin_contacts(text) from public, anon, authenticated;
grant execute on function public.family_admin_contacts(text) to service_role;
commit;
