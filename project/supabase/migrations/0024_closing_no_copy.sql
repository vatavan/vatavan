-- Closing keeps no copy (owner's decision, 4 Dec 2026): the family's records go to the admin as email attachments,
-- in as many emails as the photographs need, and the working copy is deleted as soon as the last email is sent.
-- A paid plan that ends closes the same way: 7 days after it lapses (payment failed, or cancelled and the paid
-- period over), with a warning when it lapses. Unpaid trials still close on their last day.
alter table public.families add column if not exists mail_cursor integer not null default 0;
alter table public.families drop constraint if exists families_close_reason_check;
alter table public.families add constraint families_close_reason_check check (close_reason in ('trial', 'admin', 'ended'));
alter table public.families add column if not exists lapse_warned_at timestamptz;

drop function if exists public.closing_warn_due(boolean);
create or replace function public.closing_warn_due(p_test_only boolean default false) returns setof jsonb
language sql stable security definer set search_path = public as $$
  with f as (
    select f.*, public.family_standing_plan(f.slug) as st,
           exists (select 1 from subscriptions s where s.family_id = f.id and s.provider = 'razorpay'
                   and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')) as paid
      from families f where f.status = 'ready' and not f.demo and (f.test or not p_test_only))
  -- a trial in its last 3 days
  select jsonb_build_object('kind', 'trial', 'slug', slug, 'family_name', family_name, 'admin_email', admin_email, 'ends_at', st->>'trial_ends_at')
    from f where not paid and closing_warned_at is null and st->>'state' = 'trial' and (st->>'trial_ends_at')::timestamptz < now() + interval '3 days'
  union all
  -- a paid plan that has just lapsed (7 days to renew)
  select jsonb_build_object('kind', 'ended', 'slug', slug, 'family_name', family_name, 'admin_email', admin_email, 'ends_at', st->>'grace_ends_at')
    from f where paid and lapse_warned_at is null and st->>'state' = 'grace'
$$;

create or replace function public.closing_pick(p_test_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.families; why text;
begin
  select * into f from families where status = 'closing' and (test or not p_test_only or close_reason = 'admin') order by closing_started_at limit 1 for update skip locked;
  if not found then
    select fam.*, case when p.paid then 'ended' else 'trial' end into f
      from families fam
      cross join lateral (select exists (select 1 from subscriptions s where s.family_id = fam.id and s.provider = 'razorpay'
                          and s.status in ('active', 'cancelling', 'past_due', 'paused', 'cancelled', 'ended')) as paid) p
     where fam.status = 'ready' and not fam.demo and (fam.test or not p_test_only)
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
    'reason', coalesce(f.close_reason, 'trial'));
end $$;
revoke all on function public.closing_warn_due(boolean) from public, anon, authenticated;
revoke all on function public.closing_pick(boolean) from public, anon, authenticated;
grant execute on function public.closing_warn_due(boolean) to service_role;
grant execute on function public.closing_pick(boolean) to service_role;

-- family_close_request also resets the mail cursor
create or replace function public.family_close_request(p_family uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare f public.families;
begin
  select * into f from families where id = p_family for update;
  if not found or f.status not in ('ready', 'paused', 'failed') or f.demo then return false; end if;
  update families set status = 'closing', close_reason = 'admin', closing_started_at = now(), export_id = gen_random_uuid(),
         export_cursor = 0, export_done_at = null, closed_mail_at = null, mail_cursor = 0, updated_at = now() where id = f.id returning * into f;
  insert into closing_exports (family_id, export_id) values (f.id, f.export_id);
  insert into provision_events (family_id, status, message) values (f.id, 'working', 'closing: the admin asked to delete the website');
  return true;
end $$;
revoke all on function public.family_close_request(uuid) from public, anon, authenticated;
grant execute on function public.family_close_request(uuid) to service_role;
