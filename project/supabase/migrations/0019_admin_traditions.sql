-- Admin dashboard: each family's traditions (from the family row, else its sign-up), demo sites, former addresses;
-- demo sites don't count as trials. Vatavan can set a family's traditions (the sign-in shortcut skipped the question).
create or replace function public.hosted_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  with fam as (select f.*, extract(epoch from (f.ready_at - f.created_at)) / 60 as mins, g.community as signup_community, g.family_size from families f left join signups g on g.id = f.signup_id)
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
      'active', (select count(*) from subscriptions s join families f on f.id = s.family_id where not f.demo and s.status = 'trial' and s.trial_ends_at > now()),
      'ending3', (select count(*) from subscriptions s join families f on f.id = s.family_id where not f.demo and s.status = 'trial' and s.trial_ends_at between now() and now() + interval '3 days'),
      'demo', (select count(*) from families where demo),
      'paid', (select count(*) from subscriptions where status = 'active')),
    'recent', coalesce((select jsonb_agg(r order by r->>'created_at' desc) from (
      select jsonb_build_object('created_at', f.created_at, 'slug', f.slug, 'family_name', f.family_name, 'community', coalesce(f.community, f.signup_community), 'demo', f.demo, 'old_slugs', to_jsonb(f.old_slugs), 'family_size', f.family_size,
        'status', f.status, 'message', f.status_message, 'ready_at', f.ready_at, 'eta_at', f.eta_at, 'attempts', f.attempts,
        'minutes', round(f.mins::numeric, 1),
        'step', (select e.step from provision_events e where e.family_id = f.id and e.step is not null order by e.at desc limit 1),
        'plan', (select s.plan from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
        'subscription', (select s.status from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
        'trial_ends_at', (select s.trial_ends_at from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1)) r
      from fam f order by f.created_at desc limit 200) x), '[]'));
$$;

revoke all on function public.hosted_stats() from public, anon, authenticated;
grant execute on function public.hosted_stats() to service_role;

create or replace function public.family_set_community(p_slug text, p_community text)
returns boolean language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  if p_community !~ '^[a-z_]{2,30}$' then raise exception 'not a tradition: %', p_community; end if;
  update families set community = p_community, status = case when status = 'ready' then 'queued' else status end, updated_at = now()
   where slug = p_slug and status not in ('cancelled', 'deleted') returning id into fid;
  if fid is null then return false; end if;
  insert into provision_events (family_id, status, message) values (fid, 'queued', 'traditions set by Vatavan; rebuilding');
  return true;
end $$;
revoke all on function public.family_set_community(text, text) from public, anon, authenticated;
grant execute on function public.family_set_community(text, text) to service_role;
