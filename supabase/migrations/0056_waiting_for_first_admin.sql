-- 0056: a new hosted site whose first admin hasn't signed in yet.
-- Someone signing in with a different email used to get the "ask to join" form, which nobody could ever
-- approve (there are no stewards yet). Now the sign-in page says the site is waiting for the person who set it up.
-- Answers yes/no only: no names, emails or counts.
create or replace function public.awaiting_first_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from members where status = 'active')
$$;
revoke all on function public.awaiting_first_admin() from public, anon;
grant execute on function public.awaiting_first_admin() to authenticated;
