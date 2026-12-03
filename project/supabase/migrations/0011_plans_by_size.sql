-- 0011: plans by family size (Dec 2026) and a 14-day trial.
-- Small (up to 50 living people) ₹4,990 a year / ₹499 a month; Medium (up to 200) ₹7,990 / ₹799; Large (up to 600) ₹14,990 / ₹1,499.
-- Founding prices for the first 25 families (checked in the function). Old 'yearly' / 'monthly' rows mean Large.
-- The family site counts its own people; that number never comes here. Only the plan's size goes back to the site.

alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check check (plan in ('trial', 'pilot', 'monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly'));
alter table public.billing_plans drop constraint if exists billing_plans_plan_check;
alter table public.billing_plans add constraint billing_plans_plan_check check (plan in ('monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly'));

-- a plan's size, for the site and the pages
create or replace function public.plan_size(p text)
returns text language sql immutable set search_path = public as $$
  select case when p in ('yearly', 'monthly') then 'large' when p ~ '^(small|medium|large)_' then split_part(p, '_', 1) end
$$;

-- new requests: a 14-day trial
create or replace function public.family_queue(p_family uuid)
returns void language sql security definer set search_path = public as $$
  update families set status = 'queued', eta_at = now() + interval '60 minutes', updated_at = now() where id = p_family;
  insert into subscriptions (family_id, provider, plan, status, trial_ends_at)
    values (p_family, 'manual', 'trial', 'trial', now() + interval '14 days');
  insert into provision_events (family_id, status, message) values (p_family, 'queued', 'in the queue');
$$;

-- the progress page and profile menu: also the rough size given at sign-up (to suggest a plan) and founding places left
create or replace function public.family_progress(p_signup uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', f.slug, 'family_name', f.family_name, 'status', f.status, 'site_url', f.site_url,
    'requested_at', f.created_at,
    'admin_email', f.admin_email,
    'eta_at', coalesce(f.eta_at, f.created_at + interval '24 hours'),
    'ready_at', f.ready_at,
    'trial_ends_at', (select min(s.trial_ends_at) from subscriptions s where s.family_id = f.id),
    'plan', s.plan, 'subscription', s.status, 'paid_until', s.current_period_end,
    'family_size', (select g.family_size from signups g where g.id = f.signup_id),
    'founding_left', greatest(0, 25 - (select count(distinct x.family_id) from subscriptions x where x.provider = 'razorpay' and x.status in ('active', 'cancelling', 'past_due'))),
    'started_at', case when f.status = 'provisioning' then f.claimed_at end,
    'step', coalesce((select e.step from provision_events e where e.family_id = f.id and e.status <> 'queued' order by e.at desc limit 1), 0),
    'last_at', (select max(e.at) from provision_events e where e.family_id = f.id))
  from families f
  left join lateral (select * from subscriptions x where x.family_id = f.id order by (x.status in ('active', 'cancelling', 'past_due')) desc, x.created_at desc limit 1) s on true
  where f.signup_id = p_signup and f.status not in ('cancelled', 'deleted')
  order by f.created_at desc limit 1;
$$;

-- the family site also learns its plan's size (to tell admins when the family has outgrown it). No names or money.
create or replace function public.family_standing(p_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  with f as (select id from families where slug = p_slug and status = 'ready'),
       paid as (select s.status, s.plan, s.current_period_end from subscriptions s join f on f.id = s.family_id
                 where s.status in ('active', 'cancelling', 'past_due') order by s.created_at desc limit 1),
       tr as (select min(s.trial_ends_at) as ends from subscriptions s join f on f.id = s.family_id)
  select case
    when not exists (select 1 from f) then null
    when exists (select 1 from paid where status in ('active', 'cancelling')) then jsonb_build_object('state', 'active', 'size', (select plan_size(plan) from paid))
    when (select ends from tr) > now() then jsonb_build_object('state', 'trial', 'trial_ends_at', (select ends from tr))
    when (select ends from tr) + interval '7 days' > now() then jsonb_build_object('state', 'grace', 'trial_ends_at', (select ends from tr), 'grace_ends_at', (select ends from tr) + interval '7 days')
    else jsonb_build_object('state', 'paused', 'trial_ends_at', (select ends from tr))
  end
$$;
revoke all on function public.family_standing(text) from public, anon, authenticated;
grant execute on function public.family_standing(text) to service_role;
revoke all on function public.plan_size(text) from public, anon, authenticated;
