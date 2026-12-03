-- The family's progress page (vatavan.com/#ready): live progress while the site is being built, and a promised
-- "ready by" time while it waits in the queue. Families see stages and times only, never the setup's own step
-- messages (they name our providers, which families never deal with).

-- when we promise the site (Vatavan sets it when planning the day; left empty = within a day of the request)
alter table public.families add column if not exists eta_at timestamptz;

create or replace function public.family_progress(p_signup uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', f.slug, 'family_name', f.family_name, 'status', f.status, 'site_url', f.site_url,
    'requested_at', f.created_at,
    'eta_at', coalesce(f.eta_at, f.created_at + interval '24 hours'),
    'ready_at', f.ready_at,
    -- the building run: when it started, how many steps it has finished, when it last reported
    'started_at', (select min(e.at) from provision_events e where e.family_id = f.id and e.status = 'working'
                     and e.at >= coalesce((select max(x.at) from provision_events x where x.family_id = f.id and x.status = 'failed'), '-infinity')),
    'step', coalesce((select e.step from provision_events e where e.family_id = f.id order by e.at desc limit 1), 0),
    'last_at', (select max(e.at) from provision_events e where e.family_id = f.id))
  from families f where f.signup_id = p_signup and f.status not in ('cancelled', 'deleted')
  order by f.created_at desc limit 1;
$$;
revoke all on function public.family_progress(uuid) from public, anon, authenticated;
grant execute on function public.family_progress(uuid) to service_role;
