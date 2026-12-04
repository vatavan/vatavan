-- A sign-up's email is confirmed before a family website is built in its name (security review, Dec 2026):
-- by Google / Microsoft / Yahoo (the helper's /signup/verified) or by a 6-digit code sent to the address (/signup/code, /signup/confirm).
-- Only the code's fingerprint is kept, for 15 minutes, with at most 5 tries and 3 emails an hour.
alter table public.signups
  add column if not exists verified_at timestamptz,
  add column if not exists code_hash text,
  add column if not exists code_expires_at timestamptz,
  add column if not exists code_tries int not null default 0,
  add column if not exists code_sent_at timestamptz,
  add column if not exists code_count int not null default 0;
-- families already asked for were checked by hand
update public.signups s set verified_at = coalesce(s.verified_at, now())
 where exists (select 1 from public.families f where f.signup_id = s.id);
