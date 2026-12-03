-- 0057: setting up a family from inside the website (hosted sites have no command line).
--  · import_family(records): an admin adds the family sheet's people, parents, couples and details in one go
--    (the same records scripts/lib/sheet.mjs makes for the command line). Never contact details. Only while
--    no relative has joined yet, so nobody's own profile is overwritten; it adds and corrects, never deletes.
--  · link_me(person): an admin who is in the tree says which person they are (only someone who hasn't joined).
--  · family_info.community / theme / menu_lang: the family's traditions, look and menu language for everyone who hasn't chosen their own
--    (before this they could only be set in site.config.json at build time).

alter table public.family_info add column if not exists community text
  check (community is null or community in ('hindi', 'punjabi', 'bengali', 'marathi', 'gujarati', 'urdu', 'tamil', 'telugu',
    'kannada', 'malayalam', 'odia', 'assamese', 'konkani', 'sindhi', 'kashmiri', 'parsi', 'goan_catholic', 'syrian_christian',
    'nepali', 'manipuri', 'khasi', 'mizo', 'tulu', 'kodava', 'anglo_indian', 'bohra', 'khoja', 'english'));
alter table public.family_info add column if not exists theme text
  check (theme is null or theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus',
    'vatavan', 'clean', 'spotlight', 'playful', 'instagram', 'glass', 'aurora'));

alter table public.family_info add column if not exists menu_lang text
  check (menu_lang is null or menu_lang ~ '^[a-z]{2,3}$');   -- menus in the family's language for everyone who hasn't chosen

create or replace function public.import_family(records jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_people int := 0; n_links int := 0; n_couples int := 0; n_details int := 0;
begin
  if not is_admin() then raise exception 'Only a family admin can import the family tree.'; end if;
  if jsonb_typeof(records->'persons') <> 'array' or jsonb_array_length(records->'persons') = 0 then
    raise exception 'The sheet has no people in it.'; end if;
  if jsonb_array_length(records->'persons') > 5000 then raise exception 'That''s more than 5,000 people. Please split the sheet.'; end if;
  if exists (select 1 from members where person_id is not null and status = 'active' and role <> 'admin') then
    raise exception 'Relatives have already joined, so the sheet can''t be imported again (it could overwrite what they wrote). Add or correct people on their profiles instead.'; end if;

  insert into persons (id, given_name, surname, birth_surname, gender, birth_year, is_living, death_date, sort_key)
  select x.id, x.given_name, coalesce(x.surname, ''), coalesce(x.birth_surname, ''), coalesce(x.gender, ''), x.birth_year,
         coalesce(x.is_living, true), nullif(x.death_date, ''), nullif(x.sort_key, '')
    from jsonb_to_recordset(records->'persons') as x(id text, given_name text, surname text, birth_surname text, gender text,
         birth_year int, is_living boolean, death_date text, sort_key text)
  on conflict (id) do update set given_name = excluded.given_name, surname = excluded.surname, birth_surname = excluded.birth_surname,
     gender = excluded.gender, birth_year = excluded.birth_year, is_living = excluded.is_living, death_date = excluded.death_date,
     sort_key = excluded.sort_key;
  get diagnostics n_people = row_count;

  insert into parent_links (child_id, parent_id, kind)
  select x.child_id, x.parent_id, coalesce(x.kind, 'biological')
    from jsonb_to_recordset(coalesce(records->'links', '[]')) as x(child_id text, parent_id text, kind text)
  on conflict do nothing;
  get diagnostics n_links = row_count;

  insert into partnerships (person_a, person_b, kind, is_current, start_date)
  select x.person_a, x.person_b, coalesce(x.kind, 'married'), coalesce(x.is_current, true), nullif(x.start_date, '')
    from jsonb_to_recordset(coalesce(records->'partners', '[]')) as x(person_a text, person_b text, kind text, is_current boolean, start_date text)
  on conflict do nothing;
  get diagnostics n_couples = row_count;

  -- details: never phone numbers, emails or addresses (each person adds their own after joining and agreeing)
  insert into profile_fields (person_id, field, value, visibility)
  select x.person_id, x.field, left(x.value, 4000), coalesce(x.visibility, 'family')::visibility
    from jsonb_to_recordset(coalesce(records->'fields', '[]')) as x(person_id text, field text, value text, visibility text)
   where x.field not in ('phone', 'email', 'address') and length(trim(coalesce(x.value, ''))) > 0
  on conflict (person_id, field) do update set value = excluded.value, visibility = excluded.visibility;
  get diagnostics n_details = row_count;

  return jsonb_build_object('people', n_people, 'links', n_links, 'couples', n_couples, 'details', n_details);
end $$;
revoke all on function public.import_family(jsonb) from public, anon;
grant execute on function public.import_family(jsonb) to authenticated;

create or replace function public.link_me(p text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only a family admin can do this here.'; end if;
  if not exists (select 1 from persons where id = p and is_living) then raise exception 'Choose a living person from the tree.'; end if;
  if exists (select 1 from members where person_id = p and user_id <> auth.uid()) then raise exception 'Someone else has already joined as this person.'; end if;
  if (select person_id from members where user_id = auth.uid()) is not null then raise exception 'You are already linked to someone in the tree.'; end if;
  update members set person_id = p where user_id = auth.uid();
end $$;
revoke all on function public.link_me(text) from public, anon;
grant execute on function public.link_me(text) to authenticated;
