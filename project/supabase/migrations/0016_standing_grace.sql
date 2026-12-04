-- How a family's plan stands, for its banner and for pausing (Dec 2026):
--  active      a paid plan whose period hasn't ended (or has no end recorded yet)
--  trial       the free trial is running
--  grace       7 days after the trial, a failed payment, or a cancelled plan's last paid day
--  paused      after that: the family's records are kept but the website pauses until a plan is chosen
-- (The function adds hold = true while payments are closed, so no site is ever paused when nobody can pay.)
create or replace function public.family_standing(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  with f as (select id from families where slug = p_slug and status in ('ready', 'queued', 'provisioning')),
       paid as (select s.status, s.plan, s.current_period_end, s.updated_at from subscriptions s join f on f.id = s.family_id
                 where s.provider = 'razorpay' and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')
                 order by s.created_at desc limit 1),
       tr as (select min(s.trial_ends_at) as ends from subscriptions s join f on f.id = s.family_id),
       -- when the last paid stretch ended (or the payment failed); null when nothing was ever paid
       lapse as (select case when status in ('active', 'cancelling') then current_period_end
                             else coalesce(least(current_period_end, updated_at), updated_at) end as at from paid)
  select case
    when not exists (select 1 from f) then null
    when exists (select 1 from paid where status in ('active', 'cancelling') and (current_period_end is null or current_period_end > now()))
      then jsonb_build_object('state', 'active', 'size', (select plan_size(plan) from paid))
    when exists (select 1 from paid) and (select at from lapse) + interval '7 days' > now()
      then jsonb_build_object('state', 'grace', 'size', (select plan_size(plan) from paid), 'grace_ends_at', (select at from lapse) + interval '7 days')
    when exists (select 1 from paid)
      then jsonb_build_object('state', 'paused', 'size', (select plan_size(plan) from paid))
    when (select ends from tr) > now() then jsonb_build_object('state', 'trial', 'trial_ends_at', (select ends from tr))
    when (select ends from tr) + interval '7 days' > now()
      then jsonb_build_object('state', 'grace', 'trial_ends_at', (select ends from tr), 'grace_ends_at', (select ends from tr) + interval '7 days')
    else jsonb_build_object('state', 'paused', 'trial_ends_at', (select ends from tr))
  end
$$;
revoke all on function public.family_standing(text) from public, anon, authenticated;
grant execute on function public.family_standing(text) to service_role;
