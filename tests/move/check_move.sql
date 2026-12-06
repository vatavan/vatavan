-- Checks for supabase/move/move_family.sql (run by tests/move/run_move_test.sh). Made-up people only.
create or replace function pg_temp.ok(c boolean, what text) returns void language plpgsql as $$
begin if c then raise notice 'ok  %', what; else raise exception 'FAIL: %', what; end if; end $$;

-- Bala already has a login on the shared platform (another family), with a different id, one that sorts before Asha's,
-- so their conversation's two people swap places
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000000001', 'bala@x.in');

-- 1 · rehearsal: does everything, reports counts, keeps nothing
do $$
declare msg text;
begin
  perform mover.run('family_db', 'madeup', 'Made-up family', true);
  raise exception 'FAIL: the rehearsal kept its work';
exception when others then
  get stacked diagnostics msg = message_text;
  if msg not like 'REHEARSAL (nothing kept):%' then raise; end if;
  perform pg_temp.ok(msg like '%"persons": 6%' and msg like '%"logins": 2%' and msg like '%"logins_already_here": 1%', 'the rehearsal reports what would move');
  perform pg_temp.ok(msg not like '%asha@%' and msg not like '%Bengaluru%' and msg not like '%Asha%', 'and the report holds counts only, never names, emails or details');
end $$;
select pg_temp.ok(not exists (select 1 from public.families where slug = 'madeup'), 'after the rehearsal there is no family');
select pg_temp.ok(not exists (select 1 from auth.users where email = 'asha@x.in'), 'and no new login');

-- 2 · the move
select mover.run('family_db', 'madeup', 'Made-up family', false) as rep \gset
select id as fid from public.families where slug = 'madeup' \gset
select pg_temp.ok((select plan = 'lifetime' and status = 'active' from public.families where id = :'fid'), 'the family is made on Lifetime');
select pg_temp.ok((select count(*) from public.persons where family_id = :'fid') = 6, 'every person moved');
select pg_temp.ok((select count(*) from public.parent_links where family_id = :'fid') = 4, 'every link moved');
select pg_temp.ok((select count(*) from public.partnerships where family_id = :'fid') = 2, 'every couple moved, renumbered');
select pg_temp.ok((select count(*) from public.profile_fields where family_id = :'fid') = 3, 'every detail moved');
select pg_temp.ok((select count(*) from public.consents where family_id = :'fid' and withdrawn_at is null) = 2, 'consents moved as they were');
select pg_temp.ok((select count(*) from public.members where family_id = :'fid') = 3, 'every member moved');
select pg_temp.ok(exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000a' and email = 'asha@x.in'), 'a new login keeps its id');
select pg_temp.ok(exists (select 1 from public.members where family_id = :'fid' and user_id = '00000000-0000-0000-0000-000000000001' and person_id = 'B'),
  'someone who already had a login here keeps it, and their membership points at it');
select pg_temp.ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000000b'), 'no second login is made for them');
select pg_temp.ok((select author = '00000000-0000-0000-0000-000000000001' from public.thread_posts where family_id = :'fid'), 'their notes point at that login too');
select pg_temp.ok((select sender = '00000000-0000-0000-0000-000000000001' from public.dm_messages where family_id = :'fid'), 'and their letters');
select pg_temp.ok((select user_a = '00000000-0000-0000-0000-000000000001' and user_b = '00000000-0000-0000-0000-00000000000a' from public.dm_conversations where family_id = :'fid'), 'and their conversations, with the two people kept in order');
select pg_temp.ok((select owner = '00000000-0000-0000-0000-000000000001' and bytes = 1234 from public.photo_files where family_id = :'fid' and path = 'album/p1.jpg'), 'photo files keep who uploaded them');
select pg_temp.ok((select count(*) from public.photo_files where family_id = :'fid') = 1 and (:'rep'::jsonb ->> 'photo_files_left_out')::int = 1, 'a file in an unexpected folder is counted, not moved');
select pg_temp.ok((select count(*) from auth.identities where user_id = '00000000-0000-0000-0000-00000000000a') = 1, 'sign-in identities move with new logins');
select pg_temp.ok((select count(*) from auth.mfa_factors where user_id = '00000000-0000-0000-0000-0000000000ff') = 1, 'an admin''s verified 2-step factor moves; unfinished ones don''t');
select pg_temp.ok((select count(*) from public.threads where family_id = :'fid') = 1 and (select count(*) from public.photos where family_id = :'fid') = 1, 'notes and photos moved');
select pg_temp.ok((select count(*) from public.welcome_emails where family_id = :'fid') = 1, 'only welcome emails already sent move, so none goes twice');
select pg_temp.ok(not exists (select 1 from public.dev_docs), 'the DevCenter handbook does not move');
select pg_temp.ok((select show_online from public.member_prefs where family_id = :'fid' and user_id = '00000000-0000-0000-0000-00000000000a'), 'members who never chose keep showing as online, as before');
select pg_temp.ok(not (select show_online from public.member_prefs where family_id = :'fid' and user_id = '00000000-0000-0000-0000-000000000001'), 'a member who chose not to stays hidden');
select pg_temp.ok((select about = 'Our made-up story' from public.family_info where family_id = :'fid'), 'the family page moved');
select pg_temp.ok((select count(*) from public.audit_log where family_id = :'fid') = 2, 'the change log moved');
select pg_temp.ok((select record_key::bigint from public.audit_log where family_id = :'fid' and table_name = 'partnerships') in (select id from public.partnerships where family_id = :'fid'),
  'its entries about couples follow the new numbers');
select pg_temp.ok((:'rep'::jsonb -> 'orphans') = '{"tags_without_photo": 0, "details_without_person": 0, "links_without_person": 0, "members_without_login": 0, "consents_without_wording": 0}'::jsonb, 'nothing is left pointing nowhere');
select pg_temp.ok((:'rep'::jsonb ->> 'admins')::int = 1, 'the family keeps its admin');

-- 3 · the family wall holds for the moved family, and it can't be moved twice
select set_config('request.headers', json_build_object('x-fam-family', :'fid')::text, false);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.ok((select count(*) from public.persons) = 6, 'a moved member sees their own family');
reset role;
select set_config('request.headers', '{}', false);
do $$ begin
  perform mover.run('family_db', 'madeup', 'Made-up family', true);
  raise exception 'FAIL: moved twice';
exception when others then
  if sqlerrm not like '%is taken%' then raise; end if;
  raise notice 'ok  the same address can''t be moved into twice';
end $$;
select pg_temp.ok(not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where c.relnamespace = 'public'::regnamespace and not t.tgisinternal and t.tgenabled = 'D'), 'every family table has its triggers back on after the move');
select pg_temp.ok(pg_get_functiondef('mover.run'::regproc) !~ 'session_replication_role''', 'the mover needs no superuser setting (Supabase''s postgres role is not a superuser)');
select 'ALL MOVE TESTS PASSED' as result \gset
\o
\echo :result
