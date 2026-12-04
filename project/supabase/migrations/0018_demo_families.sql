-- Demo families (Vatavan's own showcase sites): never on trial, never charged, never paused.
-- Set only by Vatavan: update families set demo = true where slug = '…';
alter table public.families add column if not exists demo boolean not null default false;

alter function public.family_standing(text) rename to family_standing_plan;
revoke all on function public.family_standing_plan(text) from public, anon, authenticated;

create or replace function public.family_standing(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from families where slug = p_slug and demo and status in ('ready', 'queued', 'provisioning'))
      then jsonb_build_object('state', 'active', 'demo', true)
    else public.family_standing_plan(p_slug)
  end
$$;
revoke all on function public.family_standing(text) from public, anon, authenticated;
grant execute on function public.family_standing(text) to service_role;

alter function public.family_progress(uuid) rename to family_progress_base;
revoke all on function public.family_progress_base(uuid) from public, anon, authenticated;

create or replace function public.family_progress(p_signup uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p.v is null then null
              else p.v || jsonb_build_object('demo', coalesce((select f.demo from families f where f.slug = p.v->>'slug'), false)) end
  from (select public.family_progress_base(p_signup) as v) p
$$;
revoke all on function public.family_progress(uuid) from public, anon, authenticated;
grant execute on function public.family_progress(uuid) to service_role;
