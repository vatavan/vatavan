-- 0009: the ready page says which email to sign in with (the one the site was requested with, which is
-- the first admin's invitation). family_progress is keyed by the requester's own sign-up token.
create or replace function public.family_progress(p_signup uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', f.slug, 'family_name', f.family_name, 'status', f.status, 'site_url', f.site_url,
    'requested_at', f.created_at,
    'admin_email', f.admin_email,   -- only ever shown to the browser that asked (its sign-up token): "sign in with …"
    'eta_at', coalesce(f.eta_at, f.created_at + interval '24 hours'),
    'ready_at', f.ready_at,
    'trial_ends_at', (select s.trial_ends_at from subscriptions s where s.family_id = f.id order by s.created_at desc limit 1),
    'started_at', case when f.status = 'provisioning' then f.claimed_at end,
    'step', coalesce((select e.step from provision_events e where e.family_id = f.id and e.status <> 'queued' order by e.at desc limit 1), 0),
    'last_at', (select max(e.at) from provision_events e where e.family_id = f.id))
  from families f where f.signup_id = p_signup and f.status not in ('cancelled', 'deleted')
  order by f.created_at desc limit 1;
$$;
