-- Admin dashboard: how much build time each family's site has used (GitHub Actions minutes, from the build's own
-- start and finish events; every attempt counts, retries included). Machine timings only, no family data.
alter function public.hosted_stats() rename to hosted_stats_base;
revoke all on function public.hosted_stats_base() from public, anon, authenticated;

create or replace function public.hosted_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  with runs as (
    select e.family_id, e.at as began,
           (select min(x.at) from provision_events x where x.family_id = e.family_id and x.at > e.at and x.status in ('ready', 'failed')) as ended
      from provision_events e where e.message = 'build started'),
  done as (select family_id, extract(epoch from (ended - began)) / 60 as mins from runs where ended is not null and ended - began < interval '45 minutes'),
  per as (select f.slug, round(sum(d.mins)::numeric, 1) as minutes, count(*) as builds from done d join families f on f.id = d.family_id group by f.slug)
  select public.hosted_stats_base() || jsonb_build_object('compute', jsonb_build_object(
    'by_family', coalesce((select jsonb_object_agg(slug, jsonb_build_object('minutes', minutes, 'builds', builds)) from per), '{}'),
    'minutes', coalesce((select round(sum(mins)::numeric, 1) from done), 0),
    'builds', (select count(*) from done)))
$$;
revoke all on function public.hosted_stats() from public, anon, authenticated;
grant execute on function public.hosted_stats() to service_role;
