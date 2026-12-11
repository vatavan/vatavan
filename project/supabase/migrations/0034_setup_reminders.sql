-- Gentle setup reminders (11 Dec 2026): at most four emails per family website, stopping as soon as the admin acts.
--   tree still empty: day 3 and day 7 after the website was ready;
--   people in the tree but nobody invited and nobody joined: 2 days and 10 days after the first person was added.
-- Never demo or test sites; nothing after 30 days. reminders_off = the admin pressed "Stop these reminders".
alter table families add column if not exists remind_tree_n smallint not null default 0;
alter table families add column if not exists remind_invite_n smallint not null default 0;
alter table families add column if not exists reminded_at timestamptz;
alter table families add column if not exists reminders_off boolean not null default false;
