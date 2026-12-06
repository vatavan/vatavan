-- 0077 · Tighter table rights (Dec 2026 audit, after moving pbvrfamily.com onto the shared platform).
--
-- 1. No member or visitor ever needs TRUNCATE, TRIGGER or REFERENCES on a table. TRUNCATE in particular skips
--    row-level security, so it must not be granted, even though the data API (PostgREST) has no way to call it.
-- 2. policy_versions (the consent wording) is shared by every family on the shared platform. A family admin
--    could change it for all families. New wording comes only from a migration (CLAUDE.md conventions), so
--    members and admins may only read it.
-- 3. dev_docs (the old DevCenter, removed from the website in Dec 2026) has no family_id, so on the shared
--    platform one family's admin could read what another family's admin wrote. Nobody uses it: lock it.
-- Safe to run twice.

do $$
declare t record;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', t.relname);
  end loop;
end $$;

drop policy if exists policy_admin on public.policy_versions;
revoke insert, update, delete on public.policy_versions from anon, authenticated;

drop policy if exists dev_docs_admin on public.dev_docs;
revoke all on public.dev_docs from anon, authenticated;
