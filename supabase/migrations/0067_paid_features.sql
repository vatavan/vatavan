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
