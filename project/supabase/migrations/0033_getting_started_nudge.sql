-- Getting started (10 Dec 2026): one branded email when a family's website has stood empty for 2 hours after it was
-- ready, and one to a sign-up who never asked for a website. nudged_at records that it went, so it goes once.
alter table families add column if not exists nudged_at timestamptz;
alter table signups add column if not exists nudged_at timestamptz;
