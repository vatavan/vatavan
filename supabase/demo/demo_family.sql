-- The made-up demo family (demo.vatavan.com): sample notes, letters, events, photos, calendar days and consents so
-- every feature can be shown. Everyone here is invented. Safe to run again: it clears and refills only the demo
-- family's sample content (fixed ids), never touches any other family, and leaves the tree's people as they are.
--
-- Run on the shared database as postgres (Build: the "Reset the demo family" workflow, or by hand).
-- The sample relatives get logins at hello+demo-<name>@vatavan.com with every email and phone notification off, so
-- nothing is ever sent to them; table triggers are paused inside this one transaction so no notifications, audit
-- copies or welcome letters are queued for sample content.

begin;

create or replace function pg_temp.fid() returns uuid language sql stable as
  $$ select f.id from public.families f where f.slug = 'demo' and exists (select 1 from vatavan.families v where v.slug = f.slug and v.demo) $$;
create or replace function pg_temp.u(k text) returns uuid language sql immutable as $$ select md5('vatavan-demo:' || k)::uuid $$;
create or replace function pg_temp.admin() returns uuid language sql stable as
  $$ select m.user_id from public.members m join auth.users x on x.id = m.user_id where m.family_id = pg_temp.fid() and x.email = 'hello@vatavan.com' $$;
create or replace function pg_temp.who(p text) returns uuid language sql stable as
  $$ select case when p = 'P005' then pg_temp.admin() else pg_temp.u('login:' || p) end $$;

do $$ begin
  if pg_temp.fid() is null then raise exception 'No demo family (slug demo, marked demo in vatavan.families).'; end if;
  if pg_temp.admin() is null then raise exception 'The demo family has no hello@vatavan.com admin.'; end if;
end $$;
select set_config('fam.family', pg_temp.fid()::text, true) \g /dev/null

alter table public.persons disable trigger user;
alter table public.members disable trigger user;
alter table public.consents disable trigger user;
alter table public.profile_fields disable trigger user;
alter table public.family_info disable trigger user;
alter table public.member_prefs disable trigger user;
alter table public.events disable trigger user;
alter table public.event_rsvps disable trigger user;
alter table public.threads disable trigger user;
alter table public.thread_posts disable trigger user;
alter table public.reactions disable trigger user;
alter table public.dm_conversations disable trigger user;
alter table public.dm_messages disable trigger user;
alter table public.announcements disable trigger user;
alter table public.photos disable trigger user;
alter table public.photo_tags disable trigger user;
alter table public.photo_files disable trigger user;

-- 1. sample relatives who have "joined" (made-up logins, never emailed)
create temp table demo_people(pid text primary key, given text, role text) on commit drop;
insert into demo_people values
  ('P003', 'ramesh', 'member'), ('P004', 'uma', 'steward'), ('P016', 'lakshmi', 'member'), ('P011', 'kavya', 'steward'),
  ('P006', 'priyanka', 'member'), ('P023', 'karthik', 'member'), ('P024', 'fatima', 'member'), ('P019', 'rohan', 'member'),
  ('P018', 'anjali', 'member'), ('P012', 'harpreet', 'member'), ('P027', 'riya', 'member'), ('P028', 'dev', 'member'),
  ('P026', 'neha', 'member');

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', pg_temp.u('login:' || pid), 'authenticated', 'authenticated',
  'hello+demo-' || given || '@vatavan.com', now(), now() - (row_number() over (order by pid)) * interval '9 hours',
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from demo_people on conflict (id) do nothing;

-- the demo admin is Arjun Ramesh, so "You", relationships and letters have someone to be
update public.members set person_id = 'P005' where family_id = pg_temp.fid() and user_id = pg_temp.admin();
insert into public.members (family_id, user_id, person_id, role, status, created_at, first_signin_at)
select pg_temp.fid(), pg_temp.u('login:' || pid), pid, role::member_role, 'active', now() - interval '40 days', now() - interval '38 days' + (row_number() over (order by pid)) * interval '1 day'
from demo_people
on conflict (family_id, user_id) do update set person_id = excluded.person_id, role = excluded.role, status = 'active', first_signin_at = excluded.first_signin_at;
delete from public.welcome_emails where family_id = pg_temp.fid() and user_id in (select pg_temp.u('login:' || pid) from demo_people);

insert into public.member_prefs (family_id, user_id, email_mentions, email_news, email_weekly, email_comeback, show_online,
  push_messages, push_mentions, push_occasions, push_festivals, push_admin, push_news, push_family, push_talk, push_photos)
select pg_temp.fid(), pg_temp.u('login:' || pid), false, false, false, false, true, false, false, false, false, false, false, false, false, false from demo_people
on conflict (family_id, user_id) do update set email_mentions = false, email_news = false, email_weekly = false, email_comeback = false,
  push_messages = false, push_mentions = false, push_occasions = false, push_festivals = false, push_admin = false, push_news = false,
  push_family = false, push_talk = false, push_photos = false;

-- 2. consent for every living relative (themselves if they've joined, a parent for children, otherwise the admin as steward)
delete from public.consents where family_id = pg_temp.fid();
insert into public.consents (family_id, person_id, given_by, relation, policy_version, show_photo, allow_tags, include_in_exports, granted_at)
select pg_temp.fid(), p.id,
  case when p.id = 'P005' then pg_temp.admin()
       when d.pid is not null then pg_temp.u('login:' || p.id)
       when p.id in ('P009', 'P010') then pg_temp.admin()
       when p.id = 'P015' then pg_temp.u('login:P011')
       when p.id = 'P022' then pg_temp.u('login:P018')
       else pg_temp.admin() end,
  case when p.id = 'P005' or d.pid is not null then 'self' when p.id in ('P009', 'P010', 'P015', 'P022') then 'guardian' else 'steward' end,
  (select max(version) from public.policy_versions), true, true, true, now() - interval '30 days'
from public.persons p left join demo_people d on d.pid = p.id
where p.family_id = pg_temp.fid() and p.is_living;

-- 3. full dates of passing (for remembrance days by each one's own calendar)
update public.persons set death_date = '20080314' where family_id = pg_temp.fid() and id = 'P001';
update public.persons set death_date = '20161105' where family_id = pg_temp.fid() and id = 'P002';
update public.persons set death_date = '20200817' where family_id = pg_temp.fid() and id = 'P029';

-- 4. traditions, calendars and birthdays: one family, many ways of keeping days
create temp table demo_fields(pid text, field text, value text, vis text) on commit drop;
insert into demo_fields values
  ('P001', 'own_calendar', 'tamil', 'family'), ('P002', 'own_calendar', 'tamil', 'family'),
  ('P003', 'janma_nakshatram', 'Aippasi|Thiruvonam', 'close'), ('P004', 'janma_nakshatram', 'Margazhi|Thiruvathirai', 'close'),
  ('P005', 'janma_nakshatram', 'Thai|Poosam', 'close'), ('P011', 'janma_nakshatram', 'Purattasi|Revathi', 'close'),
  ('P017', 'own_calendar', 'malayali', 'family'), ('P017', 'janma_nakshatram', 'Chithirai|Uthiram', 'close'),
  ('P023', 'own_calendar', 'malayali', 'family'), ('P023', 'janma_nakshatram', 'Margazhi|Avittam', 'close'),
  ('P007', 'own_calendar', 'tithi', 'family'), ('P008', 'own_calendar', 'tithi', 'family'),
  ('P008', 'birth_tithi', 'Kartika|Shukla Panchami', 'close'),
  ('P020', 'own_calendar', 'tithi', 'family'), ('P021', 'own_calendar', 'tithi', 'family'), ('P019', 'own_calendar', 'tithi', 'family'),
  ('P018', 'own_calendar', 'tithi', 'family'), ('P026', 'own_calendar', 'tithi', 'family'),
  ('P013', 'own_calendar', 'date', 'family'), ('P014', 'own_calendar', 'date', 'family'), ('P012', 'own_calendar', 'date', 'family'),
  ('P024', 'own_calendar', 'hijri', 'family'),
  ('P004', 'birth_date', '19601222', 'family'), ('P016', 'birth_date', '19590120', 'family'), ('P023', 'birth_date', '19900105', 'family'),
  ('P024', 'birth_date', '19910118', 'family'), ('P019', 'birth_date', '19830128', 'family'), ('P018', 'birth_date', '19851230', 'family'),
  ('P012', 'birth_date', '19870214', 'family'), ('P027', 'birth_date', '19941224', 'family'), ('P028', 'birth_date', '19970302', 'family'),
  ('P026', 'birth_date', '19660110', 'family'), ('P009', 'birth_date', '20150117', 'family'), ('P010', 'birth_date', '20191219', 'family'),
  ('P022', 'birth_date', '20160211', 'family'), ('P015', 'birth_date', '20200901', 'family'),
  ('P003', 'about', 'Retired from the railways. Keeps the family''s old letters in a steel trunk and will tell you about every one of them.', 'family'),
  ('P004', 'about', 'Makes the best vathal kuzhambu in Chennai, and the kolam outside our door every morning.', 'family'),
  ('P012', 'about', 'Software by day, bhangra at every family wedding by night.', 'family'),
  ('P024', 'about', 'Architect in Bengaluru. Draws the family tree on paper for every new baby.', 'family'),
  ('P005', 'about', 'Started this website so the cousins stop asking who is whose aunt.', 'family'),
  ('P001', 'about', 'Taught mathematics in Kumbakonam for 38 years. Walked to the temple every evening, rain or shine.', 'family');
delete from public.profile_fields f using demo_fields d where f.family_id = pg_temp.fid() and f.person_id = d.pid and f.field = d.field;
insert into public.profile_fields (family_id, person_id, field, value, visibility, updated_by, updated_at)
select pg_temp.fid(), pid, field, value, vis::visibility, pg_temp.admin(), now() from demo_fields;

-- 5. the family page: story, roots, festivals for a mixed family, banner photos
update public.family_info set
  about = E'## Where we come from\n\nIt all began in **Kumbakonam**, where Seshadri Thatha taught mathematics and Kamakshi Paati ran a house that was never without guests. Their children went to Chennai, Delhi and Bengaluru, married into Bengali, Punjabi, Malayali, Gujarati and Marwari families, and the family grew into what it is today.\n\n## What we keep\n\n- Pongal in Chennai, Lohri in Amritsar and Durga Puja in Kolkata: whoever is nearest goes.\n- A shraddham for Thatha and Paati every year, by the Tamil calendar.\n- The steel trunk of old letters, now with Ramesh Mama.\n\n*Add your own memories in Family notes, and correct anything here that isn''t quite right.*',
  roots_person_id = 'P001', gothram = 'Bharadwaja', sutram = 'Apastamba', vedam = 'Yajur', kuladeivam = 'Swamimalai Murugan',
  festivals = array['national', 'hindu', 'tamil', 'kerala', 'north', 'bengal', 'punjab', 'sikh', 'muslim', 'gujarat'],
  hero_photos = '[{"path":"family/demo-hero-banyan.jpg","caption":"Where it all began"},{"path":"family/demo-hero-lights.jpg","caption":"Deepavali at the Mylapore house"},{"path":"family/demo-hero-river.jpg","caption":"The ghats at Kumbakonam"}]'::jsonb,
  welcome_dm_on = true, welcome_dm = E'Welcome, {name}! So glad you''re here. Start with Is this right about you? on Home, then have a look at the family tree.',
  welcome_dm_from = 'P005', app_icon = 'gopuram'
where family_id = pg_temp.fid();

-- 6. clear earlier sample content (fixed ids only)
delete from public.reactions where family_id = pg_temp.fid() and user_id in (select pg_temp.who(pid) from demo_people union select pg_temp.admin());
delete from public.thread_posts where family_id = pg_temp.fid() and id in (select pg_temp.u('post:' || g) from generate_series(1, 40) g);
delete from public.threads where family_id = pg_temp.fid() and id in (select pg_temp.u('thread:' || g) from generate_series(1, 20) g);
delete from public.dm_messages where family_id = pg_temp.fid() and id in (select pg_temp.u('dm:' || g) from generate_series(1, 60) g);
delete from public.dm_conversations where family_id = pg_temp.fid() and id in (select pg_temp.u('conv:' || g) from generate_series(1, 10) g);
delete from public.event_rsvps where family_id = pg_temp.fid() and event_id in (select pg_temp.u('event:' || g) from generate_series(1, 10) g);
delete from public.photo_tags where family_id = pg_temp.fid() and photo_id in (select pg_temp.u('photo:' || g) from generate_series(1, 20) g);
delete from public.photos where family_id = pg_temp.fid() and id in (select pg_temp.u('photo:' || g) from generate_series(1, 20) g);
delete from public.events where family_id = pg_temp.fid() and id in (select pg_temp.u('event:' || g) from generate_series(1, 10) g);
delete from public.announcements where family_id = pg_temp.fid() and id in (select pg_temp.u('notice:' || g) from generate_series(1, 5) g);

-- 7. events: coming up and just past
insert into public.events (family_id, id, title, kind, starts_at, ends_at, all_day, place, map_url, details, to_persons, rsvp_by, created_by, created_person, created_at) values
  (pg_temp.fid(), pg_temp.u('event:1'), 'Kavya & Harpreet''s housewarming', 'function', '2026-12-20 11:00+05:30', '2026-12-20 16:00+05:30', false,
   'Sector 57, Gurugram', null, E'Griha pravesh pooja at 11, lunch after. Kids welcome: there''s a terrace!', null, '2026-12-17', pg_temp.who('P011'), 'P011', now() - interval '12 days'),
  (pg_temp.fid(), pg_temp.u('event:2'), 'Pongal at Amma''s', 'function', '2027-01-15 07:00+05:30', null, false,
   'Mylapore, Chennai', null, 'Pongal at sunrise, kolam competition for the kids, lunch on banana leaf.', null, null, pg_temp.who('P004'), 'P004', now() - interval '6 days'),
  (pg_temp.fid(), pg_temp.u('event:3'), 'Ishaan turns 12', 'birthday', '2027-01-17 16:00+05:30', '2027-01-17 19:00+05:30', false,
   'Indiranagar, Bengaluru', null, 'Cake, cricket and chaos. Cousins please come early.', null, '2027-01-12', pg_temp.who('P006'), 'P006', now() - interval '3 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), 'Kumbakonam family reunion', 'reunion', '2027-05-22 10:00+05:30', '2027-05-24 13:00+05:30', false,
   'Kumbakonam', null, E'Three days at the old town: temple visits, the Mahamaham tank, and a big lunch at the house where Thatha taught. Rooms are booked near the station: tell us how many of you are coming by 15 April.', null, '2027-04-15', pg_temp.admin(), 'P005', now() - interval '20 days'),
  (pg_temp.fid(), pg_temp.u('event:5'), 'Deepavali at Mylapore', 'function', '2026-11-08 06:00+05:30', null, false,
   'Mylapore, Chennai', null, 'Oil bath at 4, crackers at 6, breakfast after.', null, null, pg_temp.who('P004'), 'P004', now() - interval '45 days'),
  (pg_temp.fid(), pg_temp.u('event:6'), 'Remembering Paati: tenth year', 'pooja', '2026-11-28 09:00+05:30', null, false,
   'Mylapore, Chennai', null, 'Shraddham at home, then lunch together.', null, null, pg_temp.who('P003'), 'P003', now() - interval '30 days');

insert into public.event_rsvps (family_id, event_id, user_id, person_id, answer, adults, kids, note, updated_at) values
  (pg_temp.fid(), pg_temp.u('event:1'), pg_temp.admin(), 'P005', 'yes', 2, 2, 'Bringing the kids'' gift for the house!', now() - interval '10 days'),
  (pg_temp.fid(), pg_temp.u('event:1'), pg_temp.who('P004'), 'P004', 'yes', 2, 0, '', now() - interval '9 days'),
  (pg_temp.fid(), pg_temp.u('event:1'), pg_temp.who('P016'), 'P016', 'maybe', 1, 0, 'Depends on flights from Delhi', now() - interval '8 days'),
  (pg_temp.fid(), pg_temp.u('event:1'), pg_temp.who('P019'), 'P019', 'yes', 2, 1, '', now() - interval '7 days'),
  (pg_temp.fid(), pg_temp.u('event:1'), pg_temp.who('P028'), 'P028', 'no', 0, 0, 'Exams, sorry! Send photos', now() - interval '5 days'),
  (pg_temp.fid(), pg_temp.u('event:2'), pg_temp.admin(), 'P005', 'yes', 2, 2, '', now() - interval '4 days'),
  (pg_temp.fid(), pg_temp.u('event:2'), pg_temp.who('P011'), 'P011', 'maybe', 2, 1, '', now() - interval '2 days'),
  (pg_temp.fid(), pg_temp.u('event:3'), pg_temp.who('P004'), 'P004', 'yes', 2, 0, '', now() - interval '2 days'),
  (pg_temp.fid(), pg_temp.u('event:3'), pg_temp.who('P023'), 'P023', 'yes', 2, 0, 'We''ll bring the cake', now() - interval '1 day'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P003'), 'P003', 'yes', 2, 0, '', now() - interval '18 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P004'), 'P004', 'yes', 0, 0, '', now() - interval '18 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P016'), 'P016', 'yes', 2, 0, '', now() - interval '15 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P012'), 'P012', 'yes', 2, 1, 'First time in Kumbakonam!', now() - interval '14 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P024'), 'P024', 'maybe', 2, 0, '', now() - interval '12 days'),
  (pg_temp.fid(), pg_temp.u('event:4'), pg_temp.who('P027'), 'P027', 'yes', 1, 0, '', now() - interval '9 days');

-- 8. photos (made-up illustrations; the files are uploaded by the workflow to <family_id>/<path>)
create temp table demo_photos(n int, file text, caption text, yr int, by_p text, ev int, bytes int, tags text[]) on commit drop;
insert into demo_photos values
  (1, 'deepavali-steps', 'Diyas on the steps, Deepavali morning', 2026, 'P004', 5, 73400, array['P004', 'P003']),
  (2, 'kolam-doorstep', 'Amma''s kolam for Deepavali', 2026, 'P004', 5, 55327, array['P004']),
  (3, 'banana-leaf', 'Deepavali lunch at Mylapore', 2026, 'P011', 5, 45368, array['P011', 'P012', 'P015']),
  (4, 'pongal-pot', 'Pongal 2026: it boiled over towards the east!', 2026, 'P004', null, 44224, array[]::text[]),
  (5, 'temple-sunset', 'Evening at the temple, Kumbakonam', 2025, 'P005', null, 36758, array['P005', 'P006']),
  (6, 'beach-trip', 'Cousins'' trip to Mahabalipuram', 2024, 'P027', null, 42232, array['P027', 'P028', 'P023']),
  (7, 'birthday-cake', 'Mira turns six', 2025, 'P006', null, 34794, array['P010', 'P009']),
  (8, 'wedding-mandap', 'Karthik and Fatima''s wedding', 2021, 'P016', null, 46737, array['P023', 'P024']),
  (9, 'lohri-bonfire', 'Lohri at the Gills'', Amritsar', 2026, 'P012', null, 36994, array['P012', 'P013']),
  (10, 'old-house', 'The Mylapore house, 1975', 1975, 'P003', null, 39048, array['P001', 'P002']);
insert into public.photo_files (family_id, path, owner, bytes, created_at)
select pg_temp.fid(), 'album/demo-' || file || '.jpg', pg_temp.who(by_p), bytes, now() - (11 - n) * interval '3 days' from demo_photos
on conflict (family_id, path) do update set bytes = excluded.bytes;
insert into public.photo_files (family_id, path, owner, bytes) values
  (pg_temp.fid(), 'family/demo-hero-banyan.jpg', pg_temp.admin(), 53893),
  (pg_temp.fid(), 'family/demo-hero-lights.jpg', pg_temp.admin(), 69411),
  (pg_temp.fid(), 'family/demo-hero-river.jpg', pg_temp.admin(), 30718)
on conflict (family_id, path) do update set bytes = excluded.bytes;
insert into public.photos (family_id, id, path, caption, taken_year, uploaded_by, created_at, event_id)
select pg_temp.fid(), pg_temp.u('photo:' || n), 'album/demo-' || file || '.jpg', caption, yr, pg_temp.who(by_p), now() - (11 - n) * interval '3 days',
  case when ev is null then null else pg_temp.u('event:' || ev) end from demo_photos;
insert into public.photo_tags (family_id, photo_id, person_id, status, tagged_by, decided_by, decided_at, created_at)
select pg_temp.fid(), pg_temp.u('photo:' || n), t, 'approved', pg_temp.who(by_p), pg_temp.who(by_p), now() - interval '2 days', now() - interval '3 days'
from demo_photos, unnest(tags) t;

-- 9. family notes, replies and reactions
insert into public.threads (family_id, id, title, body, category, author, author_person, pinned, locked, reply_count, created_at, last_activity_at) values
  (pg_temp.fid(), pg_temp.u('thread:1'), 'Kumbakonam reunion: 22 to 24 May 2027',
   E'It''s on! Three days in Kumbakonam, where it all began. Please reply on the **event page** so we can book rooms: #/events\n\nIdeas for the programme welcome below.', 'news', pg_temp.admin(), 'P005', true, false, 3, now() - interval '20 days', now() - interval '2 days'),
  (pg_temp.fid(), pg_temp.u('thread:2'), 'Paati''s vathal kuzhambu, the way Amma makes it',
   E'Everyone keeps asking, so here it is.\n\n## You need\n- Tamarind, a lemon-sized ball\n- Sundakkai vathal, a handful\n- Sambar powder, 2 spoons\n- Gingelly oil, generously\n\n## How\n1. Fry the vathal in oil till it puffs.\n2. Add mustard, curry leaves, a pinch of hing.\n3. Pour in the tamarind water and the powder, and let it boil down till the oil floats.\n\nPaati always said: *don''t rush it*.', 'recipes', pg_temp.who('P004'), 'P004', false, false, 3, now() - interval '16 days', now() - interval '4 days'),
  (pg_temp.fid(), pg_temp.u('thread:3'), 'How did Thatha and Paati meet?',
   E'@[Ramesh Seshadri](person:P003), you''re the only one who would know the whole story. How did Thatha and Paati meet?', 'memories', pg_temp.admin(), 'P005', false, false, 2, now() - interval '14 days', now() - interval '6 days'),
  (pg_temp.fid(), pg_temp.u('thread:4'), 'Lohri, Pongal and Bihu: who''s celebrating what this January?',
   E'Our side does Lohri on the 13th, Pongal is the 14th and 15th. Here''s last year''s bonfire:\n\n![Lohri at our place last year](photo:' || pg_temp.u('photo:9') || E')\n\nWho''s going where?', 'festivals', pg_temp.who('P012'), 'P012', false, false, 3, now() - interval '9 days', now() - interval '1 day'),
  (pg_temp.fid(), pg_temp.u('thread:5'), 'Our gothram and kuladeivam, for the kids',
   E'Noor asked me what a gothram is, and I realised I wasn''t sure of ours either. Ramesh Mama, can you explain for the next generation?', 'traditions', pg_temp.who('P011'), 'P011', false, false, 1, now() - interval '7 days', now() - interval '5 days'),
  (pg_temp.fid(), pg_temp.u('thread:6'), 'The Mylapore house',
   E'Found this in the steel trunk. The house on the corner, with the neem tree we all climbed.\n\n![The Mylapore house, 1975](photo:' || pg_temp.u('photo:10') || E')\n\nWho remembers the swing on the verandah?', 'memories', pg_temp.who('P016'), 'P016', false, false, 2, now() - interval '5 days', now() - interval '3 hours');

insert into public.thread_posts (family_id, id, thread_id, reply_to, body, author, author_person, created_at) values
  (pg_temp.fid(), pg_temp.u('post:1'), pg_temp.u('thread:1'), null, 'Count us in, all four! Can we do a temple walk on the Saturday morning?', pg_temp.who('P012'), 'P012', now() - interval '18 days'),
  (pg_temp.fid(), pg_temp.u('post:2'), pg_temp.u('thread:1'), null, 'I''ll bring the old photo albums. Maybe we could find the house where Appa taught?', pg_temp.who('P003'), 'P003', now() - interval '10 days'),
  (pg_temp.fid(), pg_temp.u('post:3'), pg_temp.u('thread:1'), pg_temp.u('post:2'), 'Yes please! The kids have never seen it.', pg_temp.who('P027'), 'P027', now() - interval '2 days'),
  (pg_temp.fid(), pg_temp.u('post:4'), pg_temp.u('thread:2'), null, 'Made it in Delhi last Sunday. Vinod had three helpings. Thank you Uma!', pg_temp.who('P016'), 'P016', now() - interval '12 days'),
  (pg_temp.fid(), pg_temp.u('post:5'), pg_temp.u('thread:2'), null, 'Can I use manathakkali vathal instead of sundakkai?', pg_temp.who('P018'), 'P018', now() - interval '8 days'),
  (pg_temp.fid(), pg_temp.u('post:6'), pg_temp.u('thread:2'), pg_temp.u('post:5'), 'Of course, it''s a little more bitter. Add a pinch of jaggery at the end.', pg_temp.who('P004'), 'P004', now() - interval '4 days'),
  (pg_temp.fid(), pg_temp.u('post:7'), pg_temp.u('thread:3'), null,
   E'Appa was teaching in Kumbakonam and Amma''s family lived two streets away. Her brother was his student! Appa used to say he went to their house to check homework and stayed for the coffee. They married in 1953, in the Thai month.', pg_temp.who('P003'), 'P003', now() - interval '12 days'),
  (pg_temp.fid(), pg_temp.u('post:8'), pg_temp.u('thread:3'), pg_temp.u('post:7'), 'And the coffee was the reason he came every day, Amma always said. I''m crying a little, Anna.', pg_temp.who('P016'), 'P016', now() - interval '6 days'),
  (pg_temp.fid(), pg_temp.u('post:9'), pg_temp.u('thread:4'), null, 'We''re in Chennai for Pongal this year. Harpreet, come along and see a real kolam competition!', pg_temp.who('P004'), 'P004', now() - interval '8 days'),
  (pg_temp.fid(), pg_temp.u('post:10'), pg_temp.u('thread:4'), null, 'Bengaluru gang is doing Sankranti with ellu bella. Fatima''s making the sugar figurines.', pg_temp.who('P023'), 'P023', now() - interval '5 days'),
  (pg_temp.fid(), pg_temp.u('post:11'), pg_temp.u('thread:4'), pg_temp.u('post:10'), 'Trying, at least! Last year''s elephants looked like potatoes.', pg_temp.who('P024'), 'P024', now() - interval '1 day'),
  (pg_temp.fid(), pg_temp.u('post:12'), pg_temp.u('thread:5'), null,
   E'A gothram is the line of a rishi that a family traces itself to. Ours is **Bharadwaja**, passed down from father to son. Our kuladeivam, the family deity, is **Swamimalai Murugan**: Thatha took every child there for their first tonsure. You''ll see both on the family page.', pg_temp.who('P003'), 'P003', now() - interval '5 days'),
  (pg_temp.fid(), pg_temp.u('post:13'), pg_temp.u('thread:6'), null, 'The swing! Suresh fell off it and blamed me for a week.', pg_temp.who('P003'), 'P003', now() - interval '2 days'),
  (pg_temp.fid(), pg_temp.u('post:14'), pg_temp.u('thread:6'), null, 'Can we print this one big for the reunion?', pg_temp.who('P011'), 'P011', now() - interval '3 hours');

insert into public.reactions (family_id, target_id, target_kind, thread_id, emoji, user_id, person_id, created_at)
select pg_temp.fid(), pg_temp.u(t), k, pg_temp.u(th), e, pg_temp.who(p), p, now() - interval '1 day' from (values
  ('thread:1', 'thread', 'thread:1', '👍', 'P004'), ('thread:1', 'thread', 'thread:1', '👏', 'P012'), ('thread:1', 'thread', 'thread:1', '❤️', 'P016'),
  ('thread:2', 'thread', 'thread:2', '❤️', 'P016'), ('thread:2', 'thread', 'thread:2', '❤️', 'P018'), ('thread:2', 'thread', 'thread:2', '🙏', 'P005'),
  ('post:7', 'post', 'thread:3', '❤️', 'P005'), ('post:7', 'post', 'thread:3', '🙏', 'P011'), ('post:7', 'post', 'thread:3', '❤️', 'P027'),
  ('post:11', 'post', 'thread:4', '😂', 'P012'), ('post:11', 'post', 'thread:4', '😂', 'P023'), ('thread:6', 'thread', 'thread:6', '😮', 'P028'),
  ('post:13', 'post', 'thread:6', '😂', 'P016')) v(t, k, th, e, p);

-- 10. letters: private notes between two relatives (the demo admin is Arjun)
create temp table demo_conv(n int, other text) on commit drop;
insert into demo_conv values (1, 'P004'), (2, 'P023'), (3, 'P011');
insert into public.dm_conversations (family_id, id, user_a, user_b, a_read_at, b_read_at, created_at, last_message_at)
select pg_temp.fid(), pg_temp.u('conv:' || n), least(pg_temp.admin(), pg_temp.who(other)), greatest(pg_temp.admin(), pg_temp.who(other)),
  case when n = 3 then now() - interval '1 day' else now() end, now(), now() - interval '20 days', now() - interval '1 day'
from demo_conv;
insert into public.dm_messages (family_id, id, conversation_id, sender, body, created_at)
select pg_temp.fid(), pg_temp.u('dm:' || n), pg_temp.u('conv:' || c), case when me then pg_temp.admin() else pg_temp.who(o) end, body, now() - (age || ' hours')::interval
from (values
  (1, 1, 'P004', false, 'Kanna, did you book the tickets for Pongal? Don''t forget Ishaan''s school holidays.', 120),
  (2, 1, 'P004', true, 'Booked, Amma! Reaching on the 13th night. Priyanka wants to learn the kolam this time.', 118),
  (3, 1, 'P004', false, 'Wonderful. I''ll start her with a small pulli kolam. Bring warm clothes for Mira, it''s cold in the mornings.', 100),
  (4, 1, 'P004', true, 'Cold in Chennai? 😄 Okay okay, will pack.', 99),
  (5, 1, 'P004', false, 'Also, please put Thatha''s photo in the reunion folder on the website. Ramesh Mama found it.', 30),
  (6, 2, 'P023', false, 'Bro, are you coming to Kumbakonam? Fatima wants to sketch the temple gopurams.', 70),
  (7, 2, 'P023', true, 'Wouldn''t miss it. Tell her the Sarangapani gopuram is the one to draw.', 66),
  (8, 2, 'P023', false, 'Done. Also, can you add my nakshatram? I never know what to pick in the form.', 40),
  (9, 2, 'P023', true, 'Ask Lakshmi Athai, she''ll know. Then you just choose it in Edit profile.', 38),
  (10, 3, 'P011', false, 'Thank you for helping with the housewarming list! Harpreet''s parents are flying in.', 30),
  (11, 3, 'P011', true, 'Of course. Shall I send the invite to the cousins who aren''t on the site yet? I can share it on WhatsApp.', 28),
  (12, 3, 'P011', false, 'Yes please, that''d be great. The event page has the button for it.', 24)) v(n, c, o, me, body, age);

-- 11. notices to everyone
insert into public.announcements (family_id, id, title, body, url, created_by, created_person, created_at, to_persons, emailed) values
  (pg_temp.fid(), pg_temp.u('notice:1'), 'Reunion rooms: please reply by 15 April', 'We''re booking rooms near Kumbakonam station. Tap to say how many of you are coming.', '#/events', pg_temp.admin(), 'P005', now() - interval '2 days', null, false),
  (pg_temp.fid(), pg_temp.u('notice:2'), 'Check your details', 'Please open your page and check your birthday and city. Takes a minute.', '#/', pg_temp.admin(), 'P005', now() - interval '12 days', null, false);

-- anything a disabled trigger would have queued stays empty; double-check no email or push is waiting for sample logins
delete from public.mention_emails where family_id = pg_temp.fid();
delete from public.push_queue where family_id = pg_temp.fid();

alter table public.persons enable trigger user;
alter table public.members enable trigger user;
alter table public.consents enable trigger user;
alter table public.profile_fields enable trigger user;
alter table public.family_info enable trigger user;
alter table public.member_prefs enable trigger user;
alter table public.events enable trigger user;
alter table public.event_rsvps enable trigger user;
alter table public.threads enable trigger user;
alter table public.thread_posts enable trigger user;
alter table public.reactions enable trigger user;
alter table public.dm_conversations enable trigger user;
alter table public.dm_messages enable trigger user;
alter table public.announcements enable trigger user;
alter table public.photos enable trigger user;
alter table public.photo_tags enable trigger user;
alter table public.photo_files enable trigger user;

select (select count(*) from public.members where family_id = pg_temp.fid()) as members,
       (select count(*) from public.consents where family_id = pg_temp.fid()) as consents,
       (select count(*) from public.events where family_id = pg_temp.fid()) as events,
       (select count(*) from public.threads where family_id = pg_temp.fid()) as notes,
       (select count(*) from public.dm_messages where family_id = pg_temp.fid()) as letters,
       (select count(*) from public.photos where family_id = pg_temp.fid()) as photos;
commit;
