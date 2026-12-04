-- 0026 · Plans on the shared platform (docs/SHARED-DB.md, Dec 2026): Free (2 GB), Family ₹999 a year (10 GB),
-- Lifetime ₹9,999 once (10 GB), extra photo space ₹399 a year per 10 GB, "pay what you like" support, 25%-off vouchers.
-- A shared family is never on trial and never closes for want of a plan: a lapsed Family plan goes back to Free.

alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check check (plan in ('trial', 'pilot', 'monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly', 'clan_yearly', 'clan_monthly',
  'family_yearly', 'storage_yearly'));
alter table public.subscriptions
  add column if not exists quantity int not null default 1 check (quantity between 1 and 20),
  add column if not exists amount int check (amount >= 0),
  add column if not exists voucher text;
alter table public.billing_plans drop constraint if exists billing_plans_plan_check;
alter table public.billing_plans add constraint billing_plans_plan_check check (plan in ('monthly', 'yearly',
  'small_yearly', 'small_monthly', 'medium_yearly', 'medium_monthly', 'large_yearly', 'large_monthly', 'clan_yearly', 'clan_monthly',
  'family_yearly', 'storage_yearly'));

-- one-time payments: Lifetime, and support of any amount (Razorpay orders)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  family_id uuid references public.families (id) on delete set null,
  kind text not null check (kind in ('lifetime', 'support')),
  provider_order_id text not null unique,
  provider_payment_id text,
  amount int not null check (amount > 0),
  voucher text,
  status text not null default 'created' check (status in ('created', 'paid', 'failed', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists payments_family on public.payments (family_id);
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;

-- vouchers Vatavan hands out: a percentage off Family or Lifetime (made only in SQL, by Vatavan)
create table if not exists public.vouchers (
  code text primary key check (code ~ '^[A-Z0-9]{4,20}$'),
  percent int not null default 25 check (percent between 1 and 100),
  plans text[] not null default '{family,lifetime}' check (plans <@ array['family', 'lifetime']),
  uses_left int check (uses_left >= 0),          -- null = no limit
  expires_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);
alter table public.vouchers enable row level security;
revoke all on public.vouchers from anon, authenticated;

-- what a code is worth for this plan (null = not valid); voucher_take also uses one up
create or replace function public.voucher_peek(p_code text, p_plan text) returns int
language sql stable security definer set search_path = public as $$
  select percent from vouchers where code = upper(p_code) and p_plan = any (plans)
     and (uses_left is null or uses_left > 0) and (expires_at is null or expires_at > now())
$$;
create or replace function public.voucher_take(p_code text, p_plan text) returns int
language sql security definer set search_path = public as $$
  update vouchers set uses_left = case when uses_left is null then null else uses_left - 1 end
   where code = upper(p_code) and p_plan = any (plans)
     and (uses_left is null or uses_left > 0) and (expires_at is null or expires_at > now())
  returning percent
$$;
revoke all on function public.voucher_peek(text, text), public.voucher_take(text, text) from public, anon, authenticated;
grant execute on function public.voucher_peek(text, text), public.voucher_take(text, text) to service_role;

-- plan status for a family site: shared families are always 'active' (their plan only decides photo space)
create or replace function public.family_standing(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from families where slug = p_slug and shared and status = 'ready')
      then jsonb_build_object('state', 'active', 'shared', true)
    when exists (select 1 from families where slug = p_slug and demo and status in ('ready', 'queued', 'provisioning'))
      then jsonb_build_object('state', 'active', 'demo', true)
    else public.family_standing_plan(p_slug)
  end
$$;
revoke all on function public.family_standing(text) from public, anon, authenticated;
grant execute on function public.family_standing(text) to service_role;

-- the trial and lapse closing path never touches a shared family (an admin's own delete still does: close_reason 'admin')
create or replace function public.closing_warn_due(p_test_only boolean default false) returns setof jsonb
language sql stable security definer set search_path = public as $$
  with f as (
    select f.*, public.family_standing_plan(f.slug) as st,
           exists (select 1 from subscriptions s where s.family_id = f.id and s.provider = 'razorpay'
                   and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')) as paid
      from families f where f.status = 'ready' and not f.demo and not f.shared and (f.test or not p_test_only))
  select jsonb_build_object('kind', 'trial', 'slug', slug, 'family_name', family_name, 'admin_email', admin_email, 'ends_at', st->>'trial_ends_at')
    from f where not paid and closing_warned_at is null and st->>'state' = 'trial' and (st->>'trial_ends_at')::timestamptz < now() + interval '3 days'
  union all
  select jsonb_build_object('kind', 'ended', 'slug', slug, 'family_name', family_name, 'admin_email', admin_email, 'ends_at', st->>'grace_ends_at')
    from f where paid and lapse_warned_at is null and st->>'state' = 'grace'
$$;
revoke all on function public.closing_warn_due(boolean) from public, anon, authenticated;
grant execute on function public.closing_warn_due(boolean) to service_role;

create or replace function public.closing_pick(p_test_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.families; why text;
begin
  select * into f from families where status = 'closing' and (test or not p_test_only or close_reason = 'admin') order by closing_started_at limit 1 for update skip locked;
  if not found then
    select fam.* into f
      from families fam
      cross join lateral (select exists (select 1 from subscriptions s where s.family_id = fam.id and s.provider = 'razorpay'
                          and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')) as paid) p
     where fam.status = 'ready' and not fam.demo and not fam.shared and (fam.test or not p_test_only)
       and ((not p.paid and public.family_standing_plan(fam.slug)->>'state' in ('grace', 'paused') and public.family_standing_plan(fam.slug)->>'trial_ends_at' is not null)
         or (p.paid and public.family_standing_plan(fam.slug)->>'state' = 'paused'))
     order by fam.created_at limit 1 for update of fam skip locked;
    if not found then return null; end if;
    why := case when exists (select 1 from subscriptions s where s.family_id = f.id and s.provider = 'razorpay'
                             and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')) then 'ended' else 'trial' end;
    update families set status = 'closing', close_reason = why, closing_started_at = now(), export_id = gen_random_uuid(), export_cursor = 0,
           export_done_at = null, closed_mail_at = null, mail_cursor = 0, updated_at = now() where id = f.id returning * into f;
    insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
    insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: ' || case why when 'ended' then 'the plan ended' else 'no plan chosen by the end of the trial' end);
  end if;
  return jsonb_build_object('slug', f.slug, 'build_name', coalesce(f.build_name, 'vatavan-' || f.slug), 'export_id', f.export_id,
    'old_slugs', to_jsonb(f.old_slugs), 'exported', f.export_done_at is not null, 'mailed', f.closed_mail_at is not null, 'test', f.test,
    'reason', coalesce(f.close_reason, 'trial'), 'shared', f.shared);
end $$;
revoke all on function public.closing_pick(boolean) from public, anon, authenticated;
grant execute on function public.closing_pick(boolean) to service_role;

-- the progress page and profile menu: a shared family's plan, photo space and support, from its payments
create or replace function public.family_plan_of(p_family uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'lifetime', exists (select 1 from payments p where p.family_id = p_family and p.kind = 'lifetime' and p.status = 'paid'),
    'family', (select jsonb_build_object('status', s.status, 'paid_until', s.current_period_end) from subscriptions s
                where s.family_id = p_family and s.plan = 'family_yearly' and s.status in ('active', 'cancelling', 'past_due')
                order by s.created_at desc limit 1),
    'packs', coalesce((select sum(s.quantity) from subscriptions s where s.family_id = p_family and s.plan = 'storage_yearly'
                        and s.status in ('active', 'cancelling', 'past_due')), 0),
    'supported', exists (select 1 from payments p where p.family_id = p_family and p.kind = 'support' and p.status = 'paid'))
$$;
revoke all on function public.family_plan_of(uuid) from public, anon, authenticated;
grant execute on function public.family_plan_of(uuid) to service_role;

alter function public.family_progress(uuid) rename to family_progress_demo;
revoke all on function public.family_progress_demo(uuid) from public, anon, authenticated;
create or replace function public.family_progress(p_signup uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p.v is null then null
              else p.v || coalesce((select jsonb_build_object('shared', true, 'plans', public.family_plan_of(f.id))
                                      from families f where f.slug = p.v->>'slug' and f.shared), '{}'::jsonb) end
  from (select public.family_progress_demo(p_signup) as v) p
$$;
revoke all on function public.family_progress(uuid) from public, anon, authenticated;
grant execute on function public.family_progress(uuid) to service_role;
