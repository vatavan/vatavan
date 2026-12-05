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
