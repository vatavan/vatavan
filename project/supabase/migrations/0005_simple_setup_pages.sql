-- 0005 (2 Dec 2026): the simple setup (choose an address, tick the promises, we build it) and the legal pages are counted too.
alter table public.page_views drop constraint if exists page_views_page_check;
alter table public.page_views add constraint page_views_page_check
  check (page in ('home', 'signup', 'start', 'ready', 'privacy', 'terms', 'sheet', 'settings', 'database', 'accounts'));
