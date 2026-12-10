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
