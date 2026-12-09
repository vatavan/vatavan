-- 0082 · Days by your own calendar (Dec 2026). Every Indian tradition keeps a person's birthday and the day they are
-- remembered in its own way, so each person can say which calendar their family keeps for them (own_calendar:
-- tithi / tamil / malayali / hijri / parsi / date), with the values that calendar needs when the full date isn't known:
-- birth_tithi and death_tithi ("Bhadrapada|Krishna Panchami", Hindu lunar month), death_star (Malayali sraddham,
-- "Karkidakam" month index as Tamil month name|nakshatram) and feast_day (Catholic name day, "MMDD|Saint").
-- Only calendars and dates: nothing about caste, sub-caste or biradari is ever stored (no field for it exists, by design).

alter table public.profile_fields drop constraint if exists profile_fields_field_check;
alter table public.profile_fields add constraint profile_fields_field_check check (field in (
  'known_as', 'birth_date', 'birth_place', 'city', 'work', 'organisation',
  'interests', 'about', 'photo', 'phone', 'email', 'address',
  'gothram', 'sutram', 'vedam', 'native_place', 'kuladeivam',
  'janma_nakshatram', 'horoscope', 'shraddha_tithi',
  'upanayanam', 'sashtiabdapoorthi', 'bhimaratha_shanti', 'sathabhishekam',
  'engagement', 'engaged_to', 'marital_status',
  'naamkaran', 'annaprashan', 'mundan', 'amrit_sanchar', 'dastar_bandi',
  'aqiqah', 'bismillah', 'hajj', 'baptism', 'first_communion', 'confirmation', 'gurdwara',
  'own_calendar', 'birth_tithi', 'death_tithi', 'death_star', 'feast_day'));

alter table public.profile_fields drop constraint if exists profile_fields_own_calendar_format;
alter table public.profile_fields add constraint profile_fields_own_calendar_format check (
  (field <> 'own_calendar' or value in ('tithi', 'tamil', 'malayali', 'hijri', 'parsi', 'date'))
  and (field not in ('birth_tithi', 'death_tithi', 'death_star') or value ~ '^[A-Za-z]+\|[A-Za-z ]{3,40}$')
  and (field <> 'feast_day' or value ~ '^(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])\|.{0,80}$'));
