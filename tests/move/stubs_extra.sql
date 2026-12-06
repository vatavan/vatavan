-- Columns and tables real Supabase has that the light stand-ins (tests/supabase_stubs.sql) leave out, which the
-- mover reads or writes. Made-up values only.
alter table auth.users add column if not exists created_at timestamptz default now();
alter table auth.users add column if not exists confirmed_at timestamptz generated always as (last_sign_in_at) stored;
create table if not exists auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade,
  provider text, provider_id text, identity_data jsonb, email text generated always as (lower(identity_data->>'email')) stored);
alter table auth.mfa_factors add column if not exists secret text;
alter table storage.objects add column if not exists metadata jsonb;
alter table storage.objects add column if not exists created_at timestamptz default now();
