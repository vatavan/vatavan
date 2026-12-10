-- 0083 · The admin's daily and monthly reminders follow each person's own calendar (Dec 2026).
-- reminder_feed() also returns own_calendar, birth_tithi, death_tithi, death_star and feast_day, so the Worker can work
-- out star, tithi, Islamic and Parsi birthdays and remembrance days (and feast days) with the website's own rules
-- (web/src/lib/owndays.ts). The Sunday "This week in the family" email was retired the same day: the Worker no longer
-- sends it; its tables and functions stay, unused, and nothing is deleted.

drop function if exists public.reminder_feed();
create function public.reminder_feed()
returns table (
  id text, name text, given_name text, gender text, is_living boolean, birth_year int,
  birth_date text, birth_shared boolean, death_date text, janma_nakshatram text, shraddha_tithi text,
  parents text, partner text,
  own_calendar text, birth_tithi text, death_tithi text, death_star text, feast_day text
)
language sql stable security definer set search_path = public as $$
  select p.id,
         trim(p.given_name || ' ' || p.surname),
         p.given_name, p.gender, p.is_living, p.birth_year,
         bd.value,
         coalesce(bd.visibility = 'family' and (not p.is_living or has_consent(p.id)), false),
         p.death_date,
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'janma_nakshatram'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'shraddha_tithi'),
         (select string_agg(pp.given_name, ' & ' order by pp.gender desc, pp.given_name)
            from parent_links pl join persons pp on pp.family_id = pl.family_id and pp.id = pl.parent_id
           where pl.family_id = p.family_id and pl.child_id = p.id),
         (select q.given_name from partnerships pt
            join persons q on q.family_id = pt.family_id and q.id = case when pt.person_a = p.id then pt.person_b else pt.person_a end
           where pt.family_id = p.family_id and (pt.person_a = p.id or pt.person_b = p.id) and pt.is_current limit 1),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'own_calendar'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'birth_tithi'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'death_tithi'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'death_star'),
         (select v.value from profile_fields v where v.family_id = p.family_id and v.person_id = p.id and v.field = 'feast_day')
    from persons p
    left join profile_fields bd on bd.family_id = p.family_id and bd.person_id = p.id and bd.field = 'birth_date'
   where bd.value is not null or p.death_date is not null
      or exists (select 1 from profile_fields v where v.family_id = p.family_id and v.person_id = p.id
                  and v.field in ('janma_nakshatram', 'shraddha_tithi', 'birth_tithi', 'death_tithi', 'death_star', 'feast_day'))
$$;
alter function public.reminder_feed() owner to family_owner;
revoke all on function public.reminder_feed() from public, anon, authenticated;
grant execute on function public.reminder_feed() to service_role;
comment on function public.reminder_feed() is
  'Server-only feed for the reminders worker: birthdays, remembrance days, and days by each person''s own calendar.';
