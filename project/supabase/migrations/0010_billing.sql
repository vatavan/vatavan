-- 0010: payments (Razorpay subscriptions) after the 7-day trial.
-- Plans: yearly ₹14,999 or monthly ₹1,499 (amounts in paise below; change them here and the plans are made again).
-- Razorpay's plan ids are made on first use and kept per key mode (test / live), so switching keys needs no manual step.
-- Never holds card or bank details: Razorpay's own Checkout collects them.

alter table public.subscriptions drop constraint if exists subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('created', 'trial', 'active', 'past_due', 'paused', 'cancelling', 'cancelled', 'ended'));

create table if not exists public.billing_plans (
  mode text not null check (mode in ('test', 'live')),
  plan text not null check (plan in ('monthly', 'yearly')),
  amount int not null,                       -- paise
  provider_plan_id text not null,
  created_at timestamptz not null default now(),
  primary key (mode, plan, amount)
);
-- every webhook seen once (Razorpay retries), with no payment details: event name and subscription only
create table if not exists public.billing_events (
  id text primary key,
  event text not null,
  provider_subscription_id text,
  at timestamptz not null default now()
);
alter table public.billing_plans enable row level security;
alter table public.billing_events enable row level security;
revoke all on public.billing_plans, public.billing_events from anon, authenticated;

-- the progress page and profile menu: plan and payment state too (still only for the browser that signed up)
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
    'started_at', case when f.status = 'provisioning' then f.claimed_at end,
    'step', coalesce((select e.step from provision_events e where e.family_id = f.id and e.status <> 'queued' order by e.at desc limit 1), 0),
    'last_at', (select max(e.at) from provision_events e where e.family_id = f.id))
  from families f
  left join lateral (select * from subscriptions x where x.family_id = f.id order by (x.status in ('active', 'cancelling', 'past_due')) desc, x.created_at desc limit 1) s on true
  where f.signup_id = p_signup and f.status not in ('cancelled', 'deleted')
  order by f.created_at desc limit 1;
$$;

-- a family site asks how its subscription stands (by its own address): trial / active / grace / paused. No names or money.
create or replace function public.family_standing(p_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  with f as (select id from families where slug = p_slug and status = 'ready'),
       paid as (select s.status, s.current_period_end from subscriptions s join f on f.id = s.family_id
                 where s.status in ('active', 'cancelling', 'past_due') order by s.created_at desc limit 1),
       tr as (select min(s.trial_ends_at) as ends from subscriptions s join f on f.id = s.family_id)
  select case
    when not exists (select 1 from f) then null
    when exists (select 1 from paid where status in ('active', 'cancelling')) then jsonb_build_object('state', 'active')
    when (select ends from tr) > now() then jsonb_build_object('state', 'trial', 'trial_ends_at', (select ends from tr))
    when (select ends from tr) + interval '7 days' > now() then jsonb_build_object('state', 'grace', 'trial_ends_at', (select ends from tr), 'grace_ends_at', (select ends from tr) + interval '7 days')
    else jsonb_build_object('state', 'paused', 'trial_ends_at', (select ends from tr))
  end
$$;
revoke all on function public.family_standing(text) from public, anon, authenticated;
grant execute on function public.family_standing(text) to service_role;
