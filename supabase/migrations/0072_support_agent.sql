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
