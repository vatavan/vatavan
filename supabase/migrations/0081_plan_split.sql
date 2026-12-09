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
