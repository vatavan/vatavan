-- Unpaid trials close when the 14-day trial ends (no extra week): the admin is warned 3 days before, and on the last
-- day gets the family's records and the site is deleted. Test families (made-up data, set only by Vatavan) can be
-- closed even while payments are closed, so the whole path can be tried end to end.
alter table public.families add column if not exists test boolean not null default false;

drop function if exists public.closing_warn_due();
drop function if exists public.closing_pick();

create or replace function public.closing_warn_due(p_test_only boolean default false) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', f.slug, 'family_name', f.family_name, 'admin_email', f.admin_email,
         'trial_ends_at', public.family_standing_plan(f.slug)->>'trial_ends_at')
    from families f
   where f.status = 'ready' and not f.demo and f.closing_warned_at is null and (f.test or not p_test_only)
     and public.family_standing_plan(f.slug)->>'state' = 'trial'
     and (public.family_standing_plan(f.slug)->>'trial_ends_at')::timestamptz < now() + interval '3 days'
     and not exists (select 1 from subscriptions s where s.family_id = f.id and s.provider = 'razorpay'
                     and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended'))
$$;

create or replace function public.closing_pick(p_test_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  select * into f from families where status = 'closing' and (test or not p_test_only) order by closing_started_at limit 1 for update skip locked;
  if not found then
    select * into f from families
     where status = 'ready' and not demo and (test or not p_test_only)
       and public.family_standing_plan(slug)->>'state' in ('grace', 'paused')
       and (public.family_standing_plan(slug)->>'trial_ends_at') is not null
       and not exists (select 1 from subscriptions s where s.family_id = families.id and s.provider = 'razorpay'
                       and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended'))
     order by created_at limit 1 for update skip locked;
    if not found then return null; end if;
    update families set status = 'closing', closing_started_at = now(), export_id = gen_random_uuid(), export_cursor = 0,
           export_done_at = null, closed_mail_at = null, updated_at = now() where id = f.id returning * into f;
    insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
    insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: no plan chosen by the end of the trial');
  end if;
  return jsonb_build_object('slug', f.slug, 'build_name', coalesce(f.build_name, 'vatavan-' || f.slug), 'export_id', f.export_id,
    'old_slugs', to_jsonb(f.old_slugs), 'exported', f.export_done_at is not null, 'mailed', f.closed_mail_at is not null, 'test', f.test);
end $$;
revoke all on function public.closing_warn_due(boolean) from public, anon, authenticated;
revoke all on function public.closing_pick(boolean) from public, anon, authenticated;
grant execute on function public.closing_warn_due(boolean) to service_role;
grant execute on function public.closing_pick(boolean) to service_role;
