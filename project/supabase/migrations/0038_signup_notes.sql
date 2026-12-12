-- Personal notes Vatavan's owner sends to one sign-up from vatavan.com #admin (Send a note…, 13 Dec 2026).
-- Keeps who and when and the subject, never the message. Service role only.
set local search_path = vatavan, public;
create table if not exists signup_notes (
  id bigserial primary key,
  signup_id uuid not null references signups(id) on delete cascade,
  subject text not null,
  sent_at timestamptz not null default now()
);
alter table signup_notes enable row level security;
revoke all on signup_notes from anon, authenticated;
grant usage, select on sequence signup_notes_id_seq to service_role;   -- without it the record silently failed (13 Dec)
