set session_replication_role = replica;   -- fixtures as stored rows, no stamping triggers
-- A made-up family in its own database (one-family schema). Made-up people only.
insert into persons(id, given_name, birth_year, is_living) values
 ('G','Grandpa',1930,false), ('GM','Grandma',1935,true), ('A','Asha',1980,true), ('B','Bala',1983,true), ('C','Chitra',1982,true), ('Zp','Admin',1970,true);
insert into parent_links(child_id,parent_id) values ('A','G'),('A','GM'),('B','G'),('B','GM');
insert into partnerships(person_a,person_b) values ('G','GM'),('A','C');
insert into auth.users(id,email,last_sign_in_at) values
 ('00000000-0000-0000-0000-00000000000a','asha@x.in', now()), ('00000000-0000-0000-0000-00000000000b','bala@x.in', null),
 ('00000000-0000-0000-0000-0000000000ff','admin@x.in', now());
insert into auth.identities(user_id, provider, provider_id, identity_data) values ('00000000-0000-0000-0000-00000000000a','email','a','{"email":"asha@x.in"}');
insert into auth.mfa_factors(user_id, factor_type, status, secret) values ('00000000-0000-0000-0000-0000000000ff','totp','verified','made-up'), ('00000000-0000-0000-0000-0000000000ff','totp','unverified','x');
insert into members(user_id,person_id,role) values
 ('00000000-0000-0000-0000-00000000000a','A','member'), ('00000000-0000-0000-0000-00000000000b','B','member'), ('00000000-0000-0000-0000-0000000000ff','Zp','admin');
insert into consents(person_id,given_by,relation,policy_version) values ('A','00000000-0000-0000-0000-00000000000a','self',1), ('B','00000000-0000-0000-0000-00000000000b','self',1);
insert into profile_fields(person_id,field,value,visibility) values ('A','city','Bengaluru','family'), ('B','city','Chennai','family'), ('G','about','Loved music','family');
insert into member_prefs(user_id, show_online) values ('00000000-0000-0000-0000-00000000000b', false) on conflict (user_id) do update set show_online = false;
insert into threads(id, title, body, category, author, author_person) values
 ('10000000-0000-0000-0000-000000000001', 'Hello', 'First note @[Bala](person:B)', 'general', '00000000-0000-0000-0000-00000000000a', 'A');
insert into thread_posts(id, thread_id, body, author, author_person) values
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Reply', '00000000-0000-0000-0000-00000000000b', 'B');
insert into photos(id, path, caption, uploaded_by) values ('30000000-0000-0000-0000-000000000001', 'album/p1.jpg', 'Picnic', '00000000-0000-0000-0000-00000000000b');
insert into storage.objects(bucket_id, name, owner_id, metadata) values
 ('photos', 'album/p1.jpg', '00000000-0000-0000-0000-00000000000b', '{"size": 1234}'),
 ('photos', 'deep/folder/x.jpg', '00000000-0000-0000-0000-00000000000b', '{"size": 10}');
insert into dm_conversations(id, user_a, user_b) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
insert into dm_messages(conversation_id, sender, body) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Hi');
insert into welcome_emails(user_id, sent_at) values ('00000000-0000-0000-0000-00000000000a', now()), ('00000000-0000-0000-0000-00000000000b', null);
insert into dev_docs(id, title, body) values ('handbook', 'Handbook', 'private notes');
update family_info set about = 'Our made-up story', gothram = 'Made-up';
insert into audit_log(actor, action, table_name, record_key, after) values
 ('00000000-0000-0000-0000-00000000000a', 'INSERT', 'profile_fields', 'A/city', '{"value":"made-up"}'),
 ('00000000-0000-0000-0000-0000000000ff', 'INSERT', 'partnerships', (select min(id)::text from partnerships), '{}');
