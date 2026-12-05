-- 0028 · #admin gets a second step (Dec 2026 security plan): after the password, a 6-digit code is emailed to the
-- owner; only then is a 12-hour session issued (kept only as a SHA-256 fingerprint), and every sign-in sends an
-- alert email. Service role only, like every table here. On the shared platform this lives in the vatavan schema.
alter table public.admin_key add column if not exists code_hash text;
alter table public.admin_key add column if not exists code_at timestamptz;
alter table public.admin_key add column if not exists code_tries int not null default 0;

create table if not exists public.admin_sessions (
  token_hash text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.admin_sessions enable row level security;
revoke all on public.admin_sessions from anon, authenticated;
