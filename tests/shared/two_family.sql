-- Two families in one database (0059). Runs after tests/rls_test.sql, whose fixture is the first family.
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.headers', '{}', false);

-- ---------------------------------------------------------------- guard: nothing can slip past the wall
select t.ok(not exists (
  select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname not in ('families', 'closed_families', 'policy_versions', 'ideas', 'idea_votes', 'ops_runs', 'ops_alerts', 'proxy_tokens', 'dev_docs')
    and (not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'family_id' and a.attnotnull)
         or not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'family_wall' and not p.polpermissive))
), 'every family table has family_id and the family wall');
select t.ok(not exists (
  select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef
    and pg_get_userbyid(p.proowner) <> 'family_owner'
    and p.proname not in ('current_family', 'accept_invitation', 'on_auth_user_created', 'note_first_signin', 'auth_user_guard',
      'blocked_email', 'check_request', 'proxy_token_ok', 'proxy_token_set', 'ops_record', 'ops_queues', 'ops_alerts_sync', 'retention_run', 'drop_login_if_unused', 'my_families', 'admin_mfa_run', 'families_for_worker', 'families_with_work', 'create_family', 'close_family', 'closed_photo_folders', 'closed_photo_folder_done', 'family_set_plan', 'admin_family_counts', 'account_family_stats', 'family_set_tradition', 'support_tidy', 'login_signed_in', 'idea_submit', 'ideas_board', 'idea_vote', 'mail_bounce_record', 'mail_bounce_clear', 'mail_bounce_tidy', 'family_admin_contacts')
), 'every security-definer function runs behind the wall (apart from the listed cross-family ones)');
select t.ok(not (select rolbypassrls from pg_roles where rolname = 'family_owner'), 'the function owner does not bypass the wall');
select t.ok(not exists (
  select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and pg_get_userbyid(p.proowner) = 'family_owner' and p.prosrc ~* 'auth\.(users|mfa_factors)'
), 'family functions read logins only through private.family_logins / family_mfa_factors (auth tables have row-level security, 0074)');

-- ---------------------------------------------------------------- the second family
insert into families (id, slug, name, plan) values ('f2000000-0000-0000-0000-000000000002', 'second', 'Second', 'family');
select t.ok((select column_default from information_schema.columns where table_name = 'families' and column_name = 'plan') like '%free%', 'a new family starts on the free plan');
select id as f1 from families where slug = 'family' \gset
\set f2 'f2000000-0000-0000-0000-000000000002'
-- maintenance on one family names it, so audit and notice triggers file their rows there too
select set_config('request.headers', '{"x-fam-family":"f2000000-0000-0000-0000-000000000002"}', false);
-- the same person ids as family one, on purpose
insert into persons(family_id, id, given_name, birth_year, is_living) values
 (:'f2', 'A', 'Anita', 1981, true), (:'f2', 'B', 'Bhanu', 1979, true), (:'f2', 'Zp', 'Second admin', 1960, true);
insert into parent_links(family_id, child_id, parent_id) values (:'f2', 'A', 'Zp');
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000f2', 'second.admin@x.in'), ('00000000-0000-0000-0000-0000000000b2', 'bhanu@x.in');
-- a@x.in belongs to both families (as A in each); the second family has its own admin
insert into members(family_id, user_id, person_id, role) values
 (:'f2', '00000000-0000-0000-0000-00000000000a', 'A', 'member'),
 (:'f2', '00000000-0000-0000-0000-0000000000f2', 'Zp', 'admin'),
 (:'f2', '00000000-0000-0000-0000-0000000000b2', 'B', 'member');
insert into consents(family_id, person_id, given_by, relation, policy_version) select :'f2', 'A', '00000000-0000-0000-0000-00000000000a', 'self', max(version) from policy_versions;
insert into consents(family_id, person_id, given_by, relation, policy_version) select :'f2', 'B', '00000000-0000-0000-0000-0000000000b2', 'self', max(version) from policy_versions;
insert into profile_fields(family_id, person_id, field, value, visibility) values
 (:'f2', 'A', 'city', 'Second-city', 'family'), (:'f2', 'B', 'phone', '+91 90000 22222', 'family');
insert into family_info(family_id, about) values (:'f2', 'The second family''s story');
select t.as_user('00000000-0000-0000-0000-0000000000f2');
insert into threads(family_id, title, body, category) values (:'f2', 'Second family talk', 'hello', 'general');
select t.as_user('');

\set h1 '{"x-fam-family":"' :f1 '"}'
\set h2 '{"x-fam-family":"f2000000-0000-0000-0000-000000000002"}'

-- ---------------------------------------------------------------- no family named: nothing
set role authenticated;
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', '{}', false);
select t.eq((select count(*) from persons), 0, 'with two families and no family named, a member sees nobody');
select set_config('request.headers', '{"x-fam-family":"not-a-uuid"}', false);
select t.eq((select count(*) from persons), 0, 'a malformed family header shows nothing');
select set_config('request.headers', '{"x-fam-family":"99999999-9999-9999-9999-999999999999"}', false);
select t.eq((select count(*) from persons), 0, 'an unknown family shows nothing');

-- ---------------------------------------------------------------- one login, two families
select set_config('request.headers', :'h1', false);
select t.ok((select given_name from persons where id = 'A') = 'Asha', 'in family one, A is family one''s Asha');
select t.eq((select count(*) from profile_fields where value = 'Second-city'), 0, 'family one never shows family two''s details');
select t.eq((select count(*) from threads where title = 'Second family talk'), 0, 'family one''s Talk has none of family two''s conversations');
select set_config('request.headers', :'h2', false);
select t.ok((select given_name from persons where id = 'A') = 'Anita', 'in family two, the same login is family two''s Anita');
select t.eq((select count(*) from persons), 3, 'family two shows only its own three people');
select t.ok((select value from profile_fields where person_id = 'A' and field = 'city') = 'Second-city', 'family two shows its own details');
select t.eq((select count(*) from threads where title = 'Second family talk'), 1, 'and its own conversations');
select t.ok((select about from family_info) = 'The second family''s story', 'each family has its own family page');
select t.ok(is_member() and not is_admin(), 'the same login is a member in family two, not an admin there');

-- ---------------------------------------------------------------- an admin of one family is nobody in the other
select t.as_user('00000000-0000-0000-0000-0000000000ff');
select set_config('request.headers', :'h2', false);
select t.ok(not is_member(), 'family one''s admin is not a member of family two');
select t.eq((select count(*) from persons), 0, 'and sees none of family two');
select t.refused($$insert into persons(id, given_name) values ('HACK', 'Sneaky')$$, 'and cannot add people to family two');
select t.refused($$select * from profile_log('A')$$, 'and cannot read family two''s change logs');
select set_config('request.headers', :'h1', false);
select t.ok(is_member(), 'family one''s admin is a member of family one');
select t.refused(format($$insert into persons(family_id, id, given_name) values (%L, 'HACK', 'Sneaky')$$, :'f2'), 'from family one, no row can be written into family two');
select t.refused(format($$update persons set given_name = 'hacked' where family_id = %L$$, :'f2'), 'from family one, family two''s rows cannot be changed');
select t.refused(format($$delete from profile_fields where family_id = %L$$, :'f2'), 'from family one, family two''s details cannot be deleted');

-- ---------------------------------------------------------------- links can't cross families
reset role;
select set_config('request.headers', :'h1', false);
select t.refused($$insert into parent_links(child_id, parent_id) values ('A', 'Second admin')$$, 'a link to someone who is only in the other family is impossible');
select t.refused(format($$insert into parent_links(family_id, child_id, parent_id) values (%L, 'K', 'Zp')$$, :'f2'), 'a family-two link to a family-one-only person is impossible');

-- ---------------------------------------------------------------- definer functions see only the family named
set role authenticated;
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', :'h2', false);
select t.eq((select count(*) from profile_log('A') where new_value = 'Pune' or old_value = 'Pune'), 0, 'change logs in family two show nothing of family one');
select t.ok(not exists (select 1 from signed_in_people() s where s not in (select id from persons)), 'signed-in people come only from the family named');
select set_config('request.headers', :'h1', false);
select t.eq((select count(*) from profile_log('A') where new_value = 'Second-city'), 0, 'change logs in family one show nothing of family two');
reset role;

-- ---------------------------------------------------------------- server jobs only pair a family's data with that family
reset role;
update auth.users set last_sign_in_at = now() where email = 'bhanu@x.in';   -- welcomes wait for the first sign-in (0074)
set role service_role;
select set_config('request.headers', :'h1', false);
select t.eq((select count(*) from welcome_due() w where w.email = 'bhanu@x.in'), 0, 'family one''s welcome emails never include family two''s people');
select set_config('request.headers', :'h2', false);
select t.ok((select count(*) from welcome_due() w where w.email = 'bhanu@x.in') = 1, 'family two''s welcome email is queued in family two');
reset role;
set role family_owner;
select t.eq((select count(*) from private.family_logins l where exists (select 1 from members m where m.user_id = l.id and m.family_id = :'f1')
              and not exists (select 1 from members m where m.user_id = l.id and m.family_id = :'f2')), 0, 'family two''s code sees no login that belongs only to family one');
select set_config('request.headers', '{}', false);
select t.eq((select count(*) from private.family_logins), 0, 'with no family named, family code sees no logins');
reset role;
select set_config('request.headers', '{}', false);
select set_config('request.jwt.claim.sub', '', false);

-- ---------------------------------------------------------------- a new login from the sign-in server joins the right family
select set_config('request.headers', :'h2', false);
insert into persons(family_id, id, given_name, birth_year, is_living) values (:'f2', 'N2', 'Newbie', 1995, true);
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
insert into invitations(email, person_id, role) values ('newbie@x.in', 'N2', 'member');
reset role;
select t.as_user('');
select t.ok((select approved_at is not null and family_id = :'f2' from invitations where email = 'newbie@x.in'), 'an admin''s invitation is filed in their own family');
select set_config('request.headers', '{}', false);      -- the sign-in server sends no family
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000e2', 'newbie@x.in');
select t.ok((select family_id from members where user_id = '00000000-0000-0000-0000-0000000000e2') = :'f2',
  'a new login joins the family whose invitation it accepted, even though the sign-in server names no family');
select t.ok((select count(*) from welcome_emails where user_id = '00000000-0000-0000-0000-0000000000e2' and family_id = :'f2') = 1,
  'and its welcome email is queued in that family');
select t.eq((select count(*) from members where user_id = '00000000-0000-0000-0000-0000000000e2' and family_id <> :'f2'), 0,
  'and it joins no other family');

-- ---------------------------------------------------------------- one account, many family trees
set role authenticated;
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', :'h2', false);
select t.ok((select array_agg(slug order by slug) from my_families()) = array['family', 'second'], 'a login in two families sees both in its family switcher');
select t.ok((select slug from my_families() where current) = 'second', 'and knows which one it is in');
select t.ok((select bool_and(plan in ('free', 'family', 'lifetime')) from my_families()), 'and each family''s plan (0069)');
select t.ok((select count(*) = 2 from my_families() where domain is null or domain <> ''), 'and each family''s own domain when it has one (0080)');
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select t.ok((select array_agg(slug) from my_families()) = array['second'], 'someone in one family sees only that one');
reset role;
set role anon;
select t.refused($$select * from my_families()$$, 'signed-out visitors cannot list families');
reset role;
select t.as_user('');

-- ---------------------------------------------------------------- replacing a login in one family keeps it in the other
select t.ok(exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000a'), 'the shared login exists');
select set_config('request.headers', :'h2', false);
delete from members where family_id = :'f2' and user_id = '00000000-0000-0000-0000-00000000000a';
select private.drop_login_if_unused('00000000-0000-0000-0000-00000000000a');
select t.ok(exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000a'), 'leaving one family never deletes a login another family still has');
select set_config('request.headers', '{}', false);

-- ---------------------------------------------------------------- the sign-in page's look, and each family's plan
set role anon;
select set_config('request.headers', :'h2', false);
select t.ok((select name from family_public()) = 'Second', 'a signed-out visitor sees only the family''s name and look');
select t.refused($$select * from persons$$, 'and still nobody in it');
select t.refused($$select * from family_plan()$$, 'signed-out visitors cannot see the plan');
reset role;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select t.ok((select plan from family_plan()) = 'family', 'a family sees its own plan');
select set_config('request.headers', :'h1', false);
select t.eq((select count(*) from family_plan()), 0, 'someone outside a family cannot see its plan');
select t.as_user('00000000-0000-0000-0000-0000000000ff');
select t.ok((select plan from family_plan()) = 'family', 'an existing site keeps every feature');
reset role;
select t.as_user('');

-- ---------------------------------------------------------------- messages stay inside a family
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select set_config('request.headers', :'h2', false);
select dm_open('B') as conv2 \gset
insert into dm_messages(conversation_id, body) values (:'conv2', 'Second family secret');
select t.as_user('00000000-0000-0000-0000-00000000000b');
select set_config('request.headers', :'h1', false);
select t.eq((select count(*) from dm_messages where body = 'Second family secret'), 0, 'family one''s Bala never sees family two''s messages to Bhanu');
select t.refused(format($$insert into dm_messages(conversation_id, body) values (%L, 'sneak')$$, :'conv2'), 'and cannot post into a family-two conversation');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h2', false);
select t.eq((select count(*) from dm_messages where body = 'Second family secret'), 1, 'family two''s Bhanu reads it');
select set_config('request.headers', :'h1', false);
select t.refused($$select dm_open('A')$$, 'someone in family two only cannot open chats in family one');

-- ---------------------------------------------------------------- join requests are per family
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h1', false);
insert into join_requests(full_name, note) values ('Bhanu', 'I am family two''s Bhanu, asking to join family one');
select set_config('request.headers', :'h2', false);
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select t.eq((select count(*) from join_requests where full_name = 'Bhanu'), 0, 'family two''s admin never sees a request made to family one');
select t.as_user('00000000-0000-0000-0000-0000000000ff');
select set_config('request.jwt.claim.aal', 'aal2', false);   -- family one's admin set up 2-step earlier
select set_config('request.headers', :'h1', false);
reset role;   -- (the privacy tests demoted family one's admin in the 2-step checks; make them admin again)
update members set role = 'admin', admin_since = now() where user_id = '00000000-0000-0000-0000-0000000000ff' and family_id = :'f1';
set role authenticated;
select t.eq((select count(*) from join_requests where full_name = 'Bhanu'), 1, 'family one''s admin sees it');
select set_config('request.jwt.claim.aal', '', false);

-- ---------------------------------------------------------------- photos, tags, events and notices
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select set_config('request.headers', :'h2', false);
insert into photos(id, path, caption) values ('22222222-2222-2222-2222-222222222222', 'album/f2-p1.jpg', 'Second family picnic');
insert into events(title, kind, starts_at, place) values ('Second family reunion', 'reunion', now() + interval '20 days', 'Kochi');
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', :'h1', false);
select t.eq((select count(*) from photos where caption = 'Second family picnic'), 0, 'family one never sees family two''s photos');
select t.eq((select count(*) from events where title = 'Second family reunion'), 0, 'or its events');
select t.refused($$insert into photo_tags(photo_id, person_id) values ('22222222-2222-2222-2222-222222222222', 'A')$$, 'nobody can tag into another family''s photo');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h2', false);
select t.eq((select count(*) from photos where caption = 'Second family picnic'), 1, 'family two''s members see them');
select t.eq((select count(*) from events where title = 'Second family reunion'), 1, 'and its events');
-- notices to everyone, and change logs, stay in their family
select t.as_user('00000000-0000-0000-0000-0000000000ff');
select set_config('request.jwt.claim.aal', 'aal2', false);
select set_config('request.headers', :'h1', false);
select announce('Family one news', 'only for family one', '#/');
select set_config('request.jwt.claim.aal', '', false);
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h2', false);
select t.eq((select count(*) from announcements where title = 'Family one news'), 0, 'a notice to everyone in family one never reaches family two');
select t.ok(not exists (select 1 from recent_joins() r where r.person_id not in (select id from persons)), 'the bell''s new-joins list comes only from this family');
select t.ok(not exists (select 1 from export_left_out() x where x not in (select id from persons)), 'family books leave out only this family''s people');
reset role;
select t.as_user('');

-- ---------------------------------------------------------------- nightly jobs run once per family
set role service_role;
select set_config('request.headers', '{}', false);
select retention_run() as ret \gset
reset role;
select t.ok((:'ret'::jsonb) ? 'family' and (:'ret'::jsonb) ? 'second', 'the nightly clean-up runs once for each family');
select t.ok(jsonb_typeof((:'ret'::jsonb)->'second') = 'object', 'and reports each family separately');
set role service_role;
select admin_mfa_run() as mfa \gset
reset role;
select t.ok((:'mfa'::jsonb) ? 'family' and (:'mfa'::jsonb) ? 'second', 'the 2-step reminder job runs once for each family');
select t.ok(not exists (select 1 from dm_messages m join dm_conversations c on c.id = m.conversation_id where m.family_id <> c.family_id), 'every message sits in its own conversation''s family');
select t.ok(not exists (select 1 from push_queue q where not exists (select 1 from members m where m.user_id = q.user_id and m.family_id = q.family_id)), 'every phone notice goes only to a member of the family it is about');
select set_config('request.headers', '{}', false);

-- ---------------------------------------------------------------- the shared Worker's view
set role service_role;
select set_config('request.headers', '{}', false);
select t.ok((select count(*) from families_for_worker()) = 2, 'the Worker lists every family');
select t.ok(exists (select 1 from families_with_work() where family_id = :'f2' and emails > 0), 'and knows which families have emails waiting');
select set_config('request.headers', :'h2', false);
select t.ok((select array_agg(e) from family_admin_emails() e) = array['second.admin@x.in'], 'a family''s admin emails come only from that family');
reset role;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select t.refused($$select * from families_for_worker()$$, 'members cannot list families');
select t.refused($$select * from family_admin_emails()$$, 'or read admin emails');
select t.refused($$select domain, admin_phone from families$$, 'or read the family''s own site settings');
select t.refused(format($$update families set domain = 'evil.example' where id = %L$$, :'f2'), 'or change them');
reset role;
select t.as_user('');
select set_config('request.headers', '{}', false);

-- ---------------------------------------------------------------- a family's own site settings (0073)
update families set domain = 'secondfamily.in', admin_name = 'Asha Raman', admin_short = 'Asha', admin_phone = '+91 98450 00000',
                    email_from = 'family@secondfamily.in', site_files = array['login/a.jpg', 'og-image.jpg'] where id = :'f2';
set role service_role;
select t.ok((select domain = 'secondfamily.in' and admin_short = 'Asha' and site_files = array['login/a.jpg', 'og-image.jpg'] from families_for_worker() where id = :'f2'),
  'the Worker gets the family''s own address, admin and files');
reset role;
select t.refused(format($$update families set domain = 'secondfamily.in' where id = %L$$, :'f1'), 'two families can''t share an address');
select t.refused(format($$update families set domain = 'x.vatavan.com' where id = %L$$, :'f1'), 'a family''s own address can''t be one of Vatavan''s');
select t.refused(format($$update families set site_files = array['index.html'] where id = %L$$, :'f1'), 'only the backdrop and link image can be replaced');
select t.refused(format($$update families set admin_phone = 'call me' where id = %L$$, :'f1'), 'the admin phone is a phone number');
select t.refused(format($$update families set reply_to = 'not an address' where id = %L$$, :'f1'), 'replies go to a real email address (0075)');
update families set reply_to = 'family@secondfamily.in' where id = :'f2';
select t.ok((select reply_to = 'family@secondfamily.in' from families_for_worker() where id = :'f2'), 'the Worker gets where replies go');
select t.ok((select count(*) = 0 from families_for_worker() where app_icon is not null and app_icon not in ('banyan','gopuram','kolam','rangoli','alpana','jali','vine','diya','lotus')), 'the Worker gets each family''s app icon (0076)');
update families set reply_to = null where id = :'f2';
update families set domain = null, admin_name = null, admin_short = null, admin_phone = null, email_from = null, site_files = '{}' where id = :'f2';

-- ---------------------------------------------------------------- photo files (R2) follow the same rules as Storage did
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select set_config('request.headers', :'h2', false);
select set_config('request.jwt.claim.aal', '', false);
select t.ok((select array_agg(x) from photo_access(array['album/f2-p1.jpg', 'family/banner.jpg', 'Zp/me.jpg'], 'read') x) = array['album/f2-p1.jpg', 'family/banner.jpg', 'Zp/me.jpg'],
  'family two''s admin may read its album photo, its banner and their own profile photo');
select photo_file_put('album/f2-new.jpg', 1000);
select t.ok((select count(*) from photo_access(array['album/f2-new.jpg'], 'write')) = 0, 'nobody can write over a file that is already there');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select t.eq((select count(*) from photo_access(array['album/f2-new.jpg'], 'delete')), 0, 'only the uploader or an admin may delete a shared photo');
select t.eq((select count(*) from photo_access(array['family/x.jpg'], 'write')), 0, 'only admins change the family page pictures');
select t.eq((select count(*) from photo_access(array['Zp/me.jpg'], 'write')), 0, 'nobody changes someone else''s profile photo');
select t.eq((select count(*) from photo_access(array['../etc/passwd', 'album/../x.jpg'], 'read')), 0, 'paths that try to climb out are refused');
select t.refused($$select * from photo_files$$, 'members cannot list the file records');
select t.eq((select count(*) from family_storage()), 0, 'members don''t see the family''s plan and photo space (admins only, 0069)');
select set_config('request.headers', :'h1', false);
select t.as_user('00000000-0000-0000-0000-00000000000a');
select t.eq((select count(*) from photo_access(array['album/f2-p1.jpg', 'album/f2-new.jpg'], 'read')), 0, 'family one can read none of family two''s photos');
select t.eq((select count(*) from photo_access(array['album/f2-new.jpg'], 'delete')), 0, 'or delete them');
reset role;
update families set photo_quota_gb = 0 where id = :'f2';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000f2');
select set_config('request.headers', :'h2', false);
select t.refused($$select photo_file_put('album/f2-big.jpg', 5000)$$, 'a family''s photo allowance is enforced');
select t.ok((select quota_gb = 0 and used_bytes > 0 and photos > 0 from family_storage()), 'an admin sees the plan, allowance and space used (0069)');
reset role;
select t.as_user('');
select set_config('request.headers', '{}', false);

-- ---------------------------------------------------------------- a family is born and closed in seconds
set role service_role;
select set_config('request.headers', '{}', false);
select create_family('third', 'Third', 'tamil', 'second.admin@x.in', 'free', 2) as f3 \gset
reset role;
select t.ok((select family_id = :'f3' and role = 'admin' from members where user_id = '00000000-0000-0000-0000-0000000000f2' and family_id = :'f3'),
  'a new family''s first admin who already has a login (one account, many families) is its admin at once');
select t.ok((select community from family_info where family_id = :'f3') = 'tamil', 'with its traditions');
set role service_role;
select t.refused($$select create_family('third', 'Again', '', 'x@y.in')$$, 'an address can only be used once');
select t.refused($$select create_family('Bad Slug!', 'X', '', 'x@y.in')$$, 'and must be a proper address');
reset role;
-- closing one family removes all of it, and nothing of the others
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000f3', 'only.third@x.in');
select set_config('request.headers', '{"x-fam-family":"' || :'f3' || '"}', false);
insert into persons(family_id, id, given_name, birth_year, is_living) values (:'f3', 'T1', 'Third person', 1990, true);
insert into members(family_id, user_id, person_id, role) values (:'f3', '00000000-0000-0000-0000-0000000000f3', 'T1', 'member');
select set_config('request.headers', '{}', false);
set role service_role;
select close_family('third') as closed \gset
reset role;
select t.ok((:'closed'::jsonb)->>'closed' = 'true', 'closing a family reports it closed');
select t.eq((select count(*) from persons where family_id = :'f3'), 0, 'every person of the closed family is gone');
select t.eq((select count(*) from members where family_id = :'f3'), 0, 'and every membership');
select t.ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000f3'), 'a login that belonged only to it is deleted');
select t.ok(exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000f2'), 'a login that belongs to another family stays');
select t.ok((select count(*) from persons where family_id = :'f2') >= 3, 'the other families are untouched');
select t.ok(exists (select 1 from closed_families where id = :'f3' and purged_at is null), 'its photo folder is queued for emptying');
select set_config('request.headers', '{}', false);


-- ---------------------------------------------------------------- paid features (0067): family two goes back to Free
reset role;
update families set plan = 'free' where id = :'f2';
select set_config('request.headers', :'h2', false);
insert into persons(family_id, id, given_name, birth_year, is_living) values (:'f2', 'Cc', 'Chitra', 1985, true);
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000c7', 'chitra7@x.in') on conflict do nothing;
insert into members(family_id, user_id, person_id, role) values (:'f2', '00000000-0000-0000-0000-0000000000c7', 'Cc', 'member');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', :'h1', false);
select t.ok(family_paid(), 'family one (Family plan) has the paid features');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h2', false);
select t.ok(is_member() and not family_paid(), 'family two (now Free) does not');
select t.eq((select count(*) from dm_messages where body = 'Second family secret'), 1, 'its earlier private notes stay readable');
select t.refused($$insert into events(title, kind, starts_at) values ('Free family event', 'function', now() + interval '3 days')$$, 'a Free family can''t plan a second upcoming event (0081)');
select t.refused($$select ai_allow('rewrite')$$, 'nor use writing help');
select t.refused($$select dm_open('Cc')$$, 'nor start private notes with a relative');
select t.ok(dm_open('Zp') = :'conv2', 'an earlier conversation still opens, to read');
insert into dm_messages(conversation_id, body) values (:'conv2', 'A reply on Free');
select t.eq((select count(*) from dm_messages where body = 'A reply on Free'), 1, 'but can reply to a letter a relative wrote (0081)');
reset role;
-- a conversation where only Chitra has written: on Free she can't add to it
insert into dm_conversations(family_id, user_a, user_b) values (:'f2', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c7') returning id as conv3 \gset
insert into dm_messages(family_id, conversation_id, sender, body) values (:'f2', :'conv3', '00000000-0000-0000-0000-0000000000c7', 'Hello Bhanu');
update events set cancelled_at = now() where family_id = :'f2' and title = 'Second family reunion';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c7');
select t.refused(format($$insert into dm_messages(conversation_id, body) values (%L, 'Are you there?')$$, :'conv3'), 'nor write again where only they have written');
insert into events(title, kind, starts_at) values ('Free family lunch', 'function', now() + interval '5 days');
select t.eq((select count(*) from events where title = 'Free family lunch'), 1, 'with nothing else coming up, Free plans one event');
select t.refused($$insert into events(title, kind, starts_at) values ('Another lunch', 'function', now() + interval '9 days')$$, 'but only one at a time');
select set_config('request.headers', '{}', false);
select t.as_user('');
reset role;

-- ---------------------------------------------------------------- the ideas board (0084): private until Vatavan publishes its own wording
set role authenticated;
select t.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('request.headers', :'h1', false);
select idea_submit('Print our tree on a wall', 'For Asha''s 60th, with the Pune cousins') as idea1 \gset
select t.refused($$select * from ideas$$, 'members can''t read the ideas table directly');
select t.refused($$select * from idea_votes$$, 'nor the votes');
select t.ok((select jsonb_array_length(ideas_board()->'mine')) >= 1, 'a member sees their own suggestion under Mine');
select t.eq((select jsonb_array_length(ideas_board()->'ideas')), 0, 'nothing is on the shared board until Vatavan publishes it');
select t.refused(format($$select idea_vote(%L, true)$$, :'idea1'), 'an unpublished idea can''t be voted on');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select set_config('request.headers', :'h2', false);
select t.eq((select jsonb_array_length(ideas_board()->'mine')), 0, 'another family''s member doesn''t see it as theirs');
select t.eq((select count(*) from jsonb_array_elements(ideas_board()->'ideas') e where e->>'title' ilike '%Pune%' or e->>'body' ilike '%Asha%'), 0, 'and never sees the private wording');
reset role;
update ideas set status = 'considering', public_title = 'Print the family tree for a wall', public_body = 'A big printable chart.' where id = :'idea1';
select t.refused(format($$update ideas set status = 'planned', public_title = null where id = %L$$, :'idea1'), 'a published idea always has Vatavan''s own title');
set role authenticated;
select t.ok((select e->>'title' from jsonb_array_elements(ideas_board()->'ideas') e) = 'Print the family tree for a wall', 'once published, other families see Vatavan''s wording only');
select t.ok(idea_vote(:'idea1', true) = 1 and idea_vote(:'idea1', true) = 1, 'a member votes once, however many times they press');
select t.ok((select (e->>'voted')::boolean from jsonb_array_elements(ideas_board()->'ideas') e), 'and sees their vote');
select t.ok(idea_vote(:'idea1', false) = 0, 'and can take it back');
select set_config('request.headers', '{}', false);
select t.refused($$select idea_submit('No family named', '')$$, 'with no family named, nobody can suggest');
select t.as_user('');
reset role;
set role anon;
select t.refused($$select ideas_board()$$, 'signed-out visitors can''t call the board');
reset role;

-- ---------------------------------------------------------------- the family's name (0089)
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000ff');
select set_config('request.headers', :'h1', false);
set role authenticated;
select t.ok(set_family_name('  Kizhakkencherry   Gramam ') = 'Kizhakkencherry Gramam', 'a family''s admin names it, spaces tidied');
select t.refused($$select set_family_name('x')$$, 'a name needs at least 2 letters');
select t.refused($$select set_family_name('Visit https://spam.example')$$, 'and no web links');
select set_config('request.headers', :'h2', false);
select t.refused($$select set_family_name('Hacked')$$, 'an admin of one family can''t rename another');
select t.as_user('00000000-0000-0000-0000-00000000000a');
select t.refused($$select set_family_name('Hacked')$$, 'a member who isn''t an admin can''t rename it');
select t.refused($$update families set name = 'Hacked'$$, 'and nobody writes the name directly');
reset role;
select t.ok((select name from families where id = :'f2') = 'Second', 'the other family keeps its name');
select t.ok((select name from families where id = :'f1') = 'Kizhakkencherry Gramam', 'the renamed family has its new name');
select t.as_user('');

-- ---------------------------------------------------------------- admin contacts for Vatavan's own messages (0090)
set role authenticated;
select t.refused($$select * from family_admin_contacts('second')$$, 'signed-in members can''t list any family''s admin emails');
reset role;
set role anon;
select t.refused($$select * from family_admin_contacts('second')$$, 'nor can visitors');
reset role;
select t.ok((select count(*) from family_admin_contacts('second')) >= 1 and not exists (select 1 from family_admin_contacts('second') c where c.email = 'a@x.in'), 'the server gets only that family''s active admins');

\echo ALL TWO-FAMILY TESTS PASSED
