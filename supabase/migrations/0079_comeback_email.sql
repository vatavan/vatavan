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
