-- 0013: the sign-up's family size follows the plans (living people): small (up to 20), medium (21–75), large (76–125),
-- clan (126–200), bigger (more than 200). Older sign-ups keep under-50 / 50-200 / 200-plus.
alter table public.signups drop constraint if exists signups_family_size_check;
alter table public.signups add constraint signups_family_size_check
  check (family_size in ('small', 'medium', 'large', 'clan', 'bigger', 'under-50', '50-200', '200-plus'));
