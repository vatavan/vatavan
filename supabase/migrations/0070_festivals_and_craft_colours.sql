-- 0070 (Dec 2026): "Which festivals does your family keep?" and craft colours.
--  · family_info.festivals: the festival groups the family keeps (several at once, so mixed families see all of theirs).
--    It only decides what the calendar, greetings and reminders show; nobody's faith is stored on a person.
--  · five colours named after textiles and building arts (indigo, kalamkari, ikat, jali, mural), never after faiths.
alter table public.family_info add column if not exists festivals text[]
  check (festivals is null or festivals <@ array['national', 'hindu', 'north', 'tamil', 'kerala', 'bengal', 'punjab', 'maharashtra',
    'gujarat', 'telugu', 'karnataka', 'sikh', 'muslim', 'christian', 'jain', 'buddhist', 'odisha', 'assam', 'sindhi', 'parsi',
    'goa', 'kerala_christian']::text[]);

alter table public.family_info drop constraint if exists family_info_theme_check;
alter table public.family_info add constraint family_info_theme_check
  check (theme is null or theme in ('blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'indigo', 'kalamkari', 'ikat', 'jali', 'mural',
    'vatavan', 'clean', 'spotlight', 'playful', 'instagram', 'glass', 'aurora'));

alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('', 'blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'indigo', 'kalamkari', 'ikat', 'jali', 'mural',
    'vatavan', 'instagram', 'glass', 'aurora', 'clean', 'spotlight', 'playful'));
