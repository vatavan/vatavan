-- the "page not found" page is counted too (vatavan.com launch checklist, Dec 2026)
alter table public.page_views drop constraint if exists page_views_page_check;
alter table public.page_views add constraint page_views_page_check
  check (page in ('home', 'signup', 'start', 'ready', 'privacy', 'terms', 'notfound', 'sheet', 'settings', 'database', 'accounts'));
