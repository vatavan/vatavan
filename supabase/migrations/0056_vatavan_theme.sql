-- 0056: the project is now called Vatavan (2 Dec 2026). The house style keeps its colours but takes the new name:
-- saved 'aangan' choices become 'vatavan'. 'aangan' stays allowed so a phone still running the old site can save.
alter table public.member_prefs drop constraint if exists member_prefs_theme_check;
alter table public.member_prefs add constraint member_prefs_theme_check
  check (theme in ('', 'blue', 'kumkum', 'turmeric', 'peacock', 'tulsi', 'lotus', 'vatavan', 'aangan', 'instagram', 'glass', 'aurora', 'clean', 'spotlight', 'playful'));
update public.member_prefs set theme = 'vatavan' where theme = 'aangan';
