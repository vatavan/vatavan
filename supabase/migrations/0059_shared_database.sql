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
