-- 0014: keep the privacy notice's promise. A sign-up that never became a family website is deleted two years after
-- the person's last visit (last_seen_at, else when they signed up), with its setup steps. Sign-ups behind a family
-- website stay while the family uses it. Runs nightly at 03:30 IST (22:00 UTC) with pg_cron.
create extension if not exists pg_cron;

create or replace function public.retention_run()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with gone as (
    delete from signups s
     where coalesce(s.last_seen_at, s.created_at) < now() - interval '2 years'
       and not exists (select 1 from families f where f.signup_id = s.id)
    returning 1)
  select count(*) into n from gone;
  return n;
end $$;
revoke all on function public.retention_run() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'vatavan-retention';
select cron.schedule('vatavan-retention', '0 22 * * *', 'select public.retention_run()');
