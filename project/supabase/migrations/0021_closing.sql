-- Closing a site nobody paid for (Dec 2026). Trials only (a paid plan that ends keeps its 60 days). After the free trial and 7 days' grace, Vatavan:
--  1. on the day the trial ends, emails the family's admin: the site stays open 7 more days, then closes unless a plan is chosen;
--  2. on the last day, copies the family's records out (family tree file, a printable tree and the photographs) into a
--     private download kept 30 days, emails the admin the files and the link, and deletes the site's database, helper and website.
-- Demo sites never close. Nothing closes while payments are closed (the function's hold).
alter table public.families drop constraint if exists families_status_check;
alter table public.families add constraint families_status_check check (status in
  ('awaiting_payment', 'queued', 'provisioning', 'ready', 'failed', 'paused', 'closing', 'cancelled', 'deleted'));
alter table public.families add column if not exists closing_warned_at timestamptz;
alter table public.families add column if not exists closing_started_at timestamptz;
alter table public.families add column if not exists export_id uuid;
alter table public.families add column if not exists export_cursor integer not null default 0;
alter table public.families add column if not exists export_done_at timestamptz;
alter table public.families add column if not exists closed_mail_at timestamptz;

-- one closed family's download: the token is kept only as a hash; files listed by path inside the private bucket
create table if not exists public.closing_exports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_id uuid not null references public.families(id) on delete cascade,
  export_id uuid not null unique,
  token_hash text unique,
  expires_at timestamptz,
  files jsonb not null default '[]'
);
alter table public.closing_exports enable row level security;
revoke all on public.closing_exports from anon, authenticated;

insert into storage.buckets (id, name, public) values ('closing-exports', 'closing-exports', false) on conflict (id) do nothing;

-- families whose trial has ended (grace running) and who haven't been told yet
create or replace function public.closing_warn_due() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', f.slug, 'family_name', f.family_name, 'admin_email', f.admin_email,
         'grace_ends_at', public.family_standing_plan(f.slug)->>'grace_ends_at')
    from families f
   where f.status = 'ready' and not f.demo and f.closing_warned_at is null
     and public.family_standing_plan(f.slug)->>'state' = 'grace'
     and not exists (select 1 from subscriptions s where s.family_id = f.id and s.provider = 'razorpay' and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended'))   -- trials only: a paid plan that ends keeps its 60 days
$$;
-- the next site to close: one already closing, else a ready one whose grace has ended
create or replace function public.closing_pick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  select * into f from families where status = 'closing' order by closing_started_at limit 1 for update skip locked;
  if not found then
    select * into f from families
     where status = 'ready' and not demo and public.family_standing_plan(slug)->>'state' = 'paused'
       and not exists (select 1 from subscriptions s where s.family_id = families.id and s.provider = 'razorpay' and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended'))
     order by created_at limit 1 for update skip locked;
    if not found then return null; end if;
    update families set status = 'closing', closing_started_at = now(), export_id = gen_random_uuid(), export_cursor = 0,
           export_done_at = null, closed_mail_at = null, updated_at = now() where id = f.id returning * into f;
    insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
    insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: no plan chosen after the trial');
  end if;
  return jsonb_build_object('slug', f.slug, 'build_name', coalesce(f.build_name, 'vatavan-' || f.slug), 'export_id', f.export_id,
    'old_slugs', to_jsonb(f.old_slugs), 'exported', f.export_done_at is not null, 'mailed', f.closed_mail_at is not null);
end $$;
revoke all on function public.closing_warn_due() from public, anon, authenticated;
revoke all on function public.closing_pick() from public, anon, authenticated;
grant execute on function public.closing_warn_due() to service_role;
grant execute on function public.closing_pick() to service_role;
