-- Prototype: does "restrictive family policy + definer functions owned by a non-bypass role" scope everything?
create role authenticated nologin; create role family_owner nologin;
create table families (id uuid primary key default gen_random_uuid(), slug text unique);
create or replace function current_family() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-fam-family', '')::uuid $$;
create table persons (family_id uuid not null default current_family() references families on delete cascade, id text, name text, primary key (family_id, id));
create table profile_fields (family_id uuid not null default current_family(), person_id text, field text, value text,
  primary key (family_id, person_id, field), foreign key (family_id, person_id) references persons on delete cascade);
alter table persons enable row level security; alter table profile_fields enable row level security;
-- existing-style permissive policies (unchanged)
create policy p_read on persons for select to authenticated using (true);
create policy f_read on profile_fields for select to authenticated using (field <> 'secret');
-- the one new thing per table: restrictive family wall for everyone, and the definer role sees its family
create policy fam_wall on persons as restrictive for all to public using (family_id = current_family()) with check (family_id = current_family());
create policy fam_wall on profile_fields as restrictive for all to public using (family_id = current_family()) with check (family_id = current_family());
create policy owner_all on persons for all to family_owner using (true) with check (true);
create policy owner_all on profile_fields for all to family_owner using (true) with check (true);
grant select, insert, update, delete on persons, profile_fields to authenticated, family_owner;
grant select on families to family_owner;
-- a definer function that reads a hidden field (like has_consent does today)
create function secret_of(p text) returns text language sql stable security definer set search_path = public as $$
  select value from profile_fields where person_id = p and field = 'secret' $$;
alter function secret_of(text) owner to family_owner;
grant execute on function secret_of(text) to authenticated;

insert into families (id, slug) values ('00000000-0000-0000-0000-00000000000a','a'), ('00000000-0000-0000-0000-00000000000b','b');
insert into persons values ('00000000-0000-0000-0000-00000000000a','P001','Asha (A)'), ('00000000-0000-0000-0000-00000000000b','P001','Bina (B)');
insert into profile_fields values ('00000000-0000-0000-0000-00000000000a','P001','secret','A-secret'), ('00000000-0000-0000-0000-00000000000b','P001','secret','B-secret'),
  ('00000000-0000-0000-0000-00000000000a','P001','city','Pune');

set role authenticated;
select set_config('request.headers', '{"x-fam-family":"00000000-0000-0000-0000-00000000000a"}', false);
\echo 1. as family A: persons (expect only Asha)
select name from persons;
\echo 2. A: profile fields (expect only city, secret hidden by normal policy)
select field, value from profile_fields;
\echo 3. A: definer function sees only family A's secret
select secret_of('P001');
\echo 4. A tries to insert into B (expect refused)
insert into persons values ('00000000-0000-0000-0000-00000000000b','P002','sneaky');
set role authenticated;
select set_config('request.headers', '{"x-fam-family":"00000000-0000-0000-0000-00000000000a"}', false);
\echo 5. A: insert without a family id (refused here: this prototype gives members no insert policy)
insert into persons (id, name) values ('P002','Ravi (A)'); select family_id, name from persons;
\echo 6. A tries to update B row (expect 0 rows)
update persons set name='hacked' where name like 'Bina%';
\echo 7. no family header: nothing visible, definer sees nothing
select set_config('request.headers', '{}', false); select count(*) from persons; select secret_of('P001');
\echo 8. family B view
select set_config('request.headers', '{"x-fam-family":"00000000-0000-0000-0000-00000000000b"}', false); select name from persons; select secret_of('P001');
