-- The family's admin can delete the family's website themselves (vatavan.com → Privacy → Delete your family's website,
-- confirmed with a 6-digit code to the admin's email). It goes through the same closing as an unpaid trial: the
-- records are emailed first, then the site is deleted. Payments already made aren't refunded; renewal stops.
alter table public.families add column if not exists close_reason text check (close_reason in ('trial', 'admin'));

create or replace function public.family_close_request(p_family uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  select * into f from families where id = p_family for update;
  if not found or f.status not in ('ready', 'paused', 'failed') or f.demo then return false; end if;
  update families set status = 'closing', close_reason = 'admin', closing_started_at = now(), export_id = gen_random_uuid(),
         export_cursor = 0, export_done_at = null, closed_mail_at = null, updated_at = now() where id = f.id returning * into f;
  insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
  insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: the admin asked to delete the website');
  return true;
end $$;
revoke all on function public.family_close_request(uuid) from public, anon, authenticated;
grant execute on function public.family_close_request(uuid) to service_role;

create or replace function public.closing_pick(p_test_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  -- an admin's own request is carried out even while payments are closed
  select * into f from families where status = 'closing' and (test or not p_test_only or close_reason = 'admin') order by closing_started_at limit 1 for update skip locked;
  if not found then
    select * into f from families
     where status = 'ready' and not demo and (test or not p_test_only)
       and public.family_standing_plan(slug)->>'state' in ('grace', 'paused')
       and (public.family_standing_plan(slug)->>'trial_ends_at') is not null
       and not exists (select 1 from subscriptions s where s.family_id = families.id and s.provider = 'razorpay'
                       and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended'))
     order by created_at limit 1 for update skip locked;
    if not found then return null; end if;
    update families set status = 'closing', close_reason = 'trial', closing_started_at = now(), export_id = gen_random_uuid(), export_cursor = 0,
           export_done_at = null, closed_mail_at = null, updated_at = now() where id = f.id returning * into f;
    insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
    insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: no plan chosen by the end of the trial');
  end if;
  return jsonb_build_object('slug', f.slug, 'build_name', coalesce(f.build_name, 'vatavan-' || f.slug), 'export_id', f.export_id,
    'old_slugs', to_jsonb(f.old_slugs), 'exported', f.export_done_at is not null, 'mailed', f.closed_mail_at is not null, 'test', f.test,
    'reason', coalesce(f.close_reason, 'trial'));
end $$;
revoke all on function public.closing_pick(boolean) from public, anon, authenticated;
grant execute on function public.closing_pick(boolean) to service_role;
