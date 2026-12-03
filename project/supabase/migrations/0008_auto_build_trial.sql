-- Faster builds and a 7-day trial (Dec 2026).
-- A family's request goes straight into the build queue (status 'queued') with a 7-day trial, instead of waiting for
-- payment. The build job (.github/workflows/provision.yml) claims the oldest queued family with claim_next_family().
-- The admin dashboard gets intake numbers (hosted_stats()).

alter table public.families drop constraint if exists families_status_check;
alter table public.families add constraint families_status_check check (status in
  ('awaiting_payment', 'queued', 'provisioning', 'ready', 'failed', 'paused', 'cancelled', 'deleted'));
alter table public.families add column if not exists claimed_at timestamptz;   -- when a build run picked it up
alter table public.families add column if not exists attempts int not null default 0;

-- requests already waiting for payment join the queue (early families are on the trial too)
update public.families set status = 'queued', eta_at = coalesce(eta_at, now() + interval '60 minutes'), updated_at = now()
  where status = 'awaiting_payment';
insert into public.subscriptions (family_id, provider, plan, status, trial_ends_at)
  select f.id, 'manual', 'trial', 'trial', now() + interval '7 days' from public.families f
  where f.status = 'queued' and not exists (select 1 from public.subscriptions s where s.family_id = f.id);

-- a new request: queued with a 7-day trial and a promise of an hour (the build itself takes about 10 minutes)
create or replace function public.family_queue(p_family uuid)
returns void language sql security definer set search_path = public as $$
  update families set status = 'queued', eta_at = now() + interval '60 minutes', updated_at = now() where id = p_family;
  insert into subscriptions (family_id, provider, plan, status, trial_ends_at)
    values (p_family, 'manual', 'trial', 'trial', now() + interval '7 days');
  insert into provision_events (family_id, status, message) values (p_family, 'queued', 'in the queue');
$$;

-- the build job takes the oldest queued family (or one whose run went quiet for 40 minutes, up to 3 tries).
-- Returns only what the build needs; the run reports its steps through provision_report().
create or replace function public.claim_next_family()
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.families; s public.signups;
begin
  select * into f from families
   where (status = 'queued')
      or (status = 'provisioning' and attempts < 3 and coalesce(
            (select max(at) from provision_events e where e.family_id = families.id), claimed_at) < now() - interval '40 minutes')
   order by created_at limit 1 for update skip locked;
  if not found then return null; end if;
  update families set status = 'provisioning', claimed_at = now(), attempts = attempts + 1, updated_at = now() where id = f.id;
  insert into provision_events (family_id, status, step, message) values (f.id, 'working', 0, 'build started');
  select * into s from signups where id = f.signup_id;
  return jsonb_build_object('slug', f.slug, 'family_name', f.family_name, 'community', coalesce(f.community, s.community, 'english'),
    'admin_email', f.admin_email, 'admin_name', coalesce(nullif(s.name, ''), split_part(f.admin_email, '@', 1)));
end $$;

-- a failed or stuck build, back into the queue (admin dashboard "Try again")
create or replace function public.requeue_family(p_slug text)
returns boolean language sql security definer set search_path = public as $$
  with u as (update families set status = 'queued', attempts = 0, eta_at = now() + interval '60 minutes', updated_at = now()
             where slug = p_slug and status in ('failed', 'provisioning', 'awaiting_payment', 'queued') returning id)
  insert into provision_events (family_id, status, message) select id, 'queued', 'queued again by Vatavan' from u returning true;
$$;

-- the progress page: a run that started (claim_next_family writes a 'working' step 0) counts as building
create or replace function public.family_progress(p_signup uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', f.slug, 'family_name', f.family_name, 'status', f.status, 'site_url', f.site_url,
    'requested_at', f.created_at,
    'eta_at', coalesce(f.eta_at, f.created_at + interval '24 hours'),
    'ready_at', f.ready_at,
    'trial_ends_at', (select s.trial_ends_at from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
    'started_at', case when f.status = 'provisioning' then f.claimed_at end,
    'step', coalesce((select e.step from provision_events e where e.family_id = f.id and e.status <> 'queued' order by e.at desc limit 1), 0),
    'last_at', (select max(e.at) from provision_events e where e.family_id = f.id))
  from families f where f.signup_id = p_signup and f.status not in ('cancelled', 'deleted')
  order by f.created_at desc limit 1;
$$;

-- the admin dashboard: intake and how long building takes (names of families, never their relatives' data)
create or replace function public.hosted_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  with fam as (select f.*, extract(epoch from (f.ready_at - f.created_at)) / 60 as mins from families f)
  select jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from families group by 1) x), '{}'),
    'funnel', jsonb_build_object(
      'visits', (select coalesce(sum(views), 0) from page_views where page = 'home'),
      'signup_views', (select coalesce(sum(views), 0) from page_views where page = 'signup'),
      'signups', (select count(*) from signups),
      'requests', (select count(*) from families),
      'ready', (select count(*) from families where status = 'ready' or ready_at is not null)),
    'today', jsonb_build_object(
      'signups', (select count(*) from signups where (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
      'requests', (select count(*) from families where (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
      'ready', (select count(*) from families where (ready_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date)),
    'minutes_to_ready', jsonb_build_object(
      'median', (select round(percentile_cont(0.5) within group (order by mins)::numeric, 1) from fam where mins is not null),
      'p90', (select round(percentile_cont(0.9) within group (order by mins)::numeric, 1) from fam where mins is not null),
      'under60', (select count(*) from fam where mins is not null and mins <= 60),
      'measured', (select count(*) from fam where mins is not null)),
    'intake_by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'signups', su, 'requests', rq, 'ready', rd) order by d) from (
        select d::date d,
          (select count(*) from signups where (created_at at time zone 'Asia/Kolkata')::date = d::date) su,
          (select count(*) from families where (created_at at time zone 'Asia/Kolkata')::date = d::date) rq,
          (select count(*) from families where (ready_at at time zone 'Asia/Kolkata')::date = d::date) rd
        from generate_series((now() at time zone 'Asia/Kolkata')::date - 29, (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d) x), '[]'),
    'trials', jsonb_build_object(
      'active', (select count(*) from subscriptions where status = 'trial' and trial_ends_at > now()),
      'ending3', (select count(*) from subscriptions where status = 'trial' and trial_ends_at between now() and now() + interval '3 days'),
      'paid', (select count(*) from subscriptions where status = 'active')),
    'recent', coalesce((select jsonb_agg(r order by r->>'created_at' desc) from (
      select jsonb_build_object('created_at', f.created_at, 'slug', f.slug, 'family_name', f.family_name, 'community', f.community,
        'status', f.status, 'message', f.status_message, 'ready_at', f.ready_at, 'eta_at', f.eta_at, 'attempts', f.attempts,
        'minutes', round(f.mins::numeric, 1),
        'step', (select e.step from provision_events e where e.family_id = f.id and e.step is not null order by e.at desc limit 1),
        'plan', (select s.plan from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
        'subscription', (select s.status from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
        'trial_ends_at', (select s.trial_ends_at from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1)) r
      from fam f order by f.created_at desc limit 200) x), '[]'));
$$;

revoke all on function public.family_queue(uuid), public.claim_next_family(), public.requeue_family(text),
  public.family_progress(uuid), public.hosted_stats() from public, anon, authenticated;
grant execute on function public.family_queue(uuid), public.claim_next_family(), public.requeue_family(text),
  public.family_progress(uuid), public.hosted_stats() to service_role;
