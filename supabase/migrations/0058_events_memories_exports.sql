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
