-- 0012: four sizes (Dec 2026). Small up to 20 living people ₹2,990 a year / ₹299 a month; Medium up to 75 ₹4,990 / ₹499;
-- Large up to 125 ₹7,990 / ₹799; Clan up to 200 ₹14,990 / ₹1,499; more than 200 by email.
-- Old 'yearly' / 'monthly' rows were ₹14,990 / ₹1,499, which is now Clan. Razorpay plans are made again on first use
-- (billing_plans is keyed by plan and amount, so the old Small/Medium/Large amounts simply stop being used).

alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check check (plan in ('trial', 'pilot', 'monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly', 'clan_yearly', 'clan_monthly'));
alter table public.billing_plans drop constraint if exists billing_plans_plan_check;
alter table public.billing_plans add constraint billing_plans_plan_check check (plan in ('monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly', 'clan_yearly', 'clan_monthly'));

create or replace function public.plan_size(p text)
returns text language sql immutable set search_path = public as $$
  select case when p in ('yearly', 'monthly') then 'clan' when p ~ '^(small|medium|large|clan)_' then split_part(p, '_', 1) end
$$;
revoke all on function public.plan_size(text) from public, anon, authenticated;
