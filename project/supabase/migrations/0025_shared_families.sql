-- 0025 · The shared platform (docs/SHARED-DB.md): a family lives in the one shared database and its site is ready in
-- seconds; one account may start several families (each with its own plan), so the one-per-sign-up rule goes.
alter table public.families add column if not exists shared boolean not null default false;
drop index if exists public.families_one_per_signup;
-- still: one family per address, and no two families on the way at once from the same sign-up (a double click)
create unique index if not exists families_one_building_per_signup on public.families (signup_id)
  where status in ('requested', 'queued', 'provisioning');
