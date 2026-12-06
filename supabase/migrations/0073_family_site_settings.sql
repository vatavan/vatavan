-- 0073 · A family's own site settings on the shared platform (Dec 2026, for bringing pbvrfamily.com onto Vatavan).
-- Set only by Vatavan (server key); members can't read or change them. Every column is optional: a family without
-- them looks exactly as before (<slug>.vatavan.com, the shared sender, "the Family Admin", the abstract sign-in art).
--   domain       the family's own address (e.g. pbvrfamily.com), served alongside <slug>.vatavan.com
--   email_from   the family's own sender (its domain must be verified with the email service first)
--   admin_name   how help and emails name the admin; admin_short a shorter form; admin_phone for help and email footers
--   site_files   which of the family's own public files the Worker serves instead of the shared ones (the pre-blurred
--                sign-in backdrop and the link-preview image). Never a sharp photo of a person: see invariant 1.

alter table public.families
  add column if not exists domain      text,
  add column if not exists email_from  text,
  add column if not exists admin_name  text,
  add column if not exists admin_short text,
  add column if not exists admin_phone text,
  add column if not exists site_files  text[] not null default '{}';

do $$ begin
  alter table public.families add constraint families_domain_ok
    check (domain is null or (domain ~ '^([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$' and length(domain) <= 100 and domain !~ '(^|\.)vatavan\.com$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_domain_unique unique (domain);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.families add constraint families_email_from_ok
    check (email_from is null or (email_from ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$' and length(email_from) <= 120));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_admin_ok
    check (coalesce(length(admin_name), 0) <= 80 and coalesce(length(admin_short), 0) <= 40
       and (admin_phone is null or admin_phone ~ '^\+?[0-9 ()-]{6,24}$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.families add constraint families_site_files_ok
    check (site_files <@ array['login/a.jpg', 'login/b.jpg', 'og-image.jpg']::text[]);
exception when duplicate_object then null; end $$;

-- the Worker's list of families gains these settings (still no people, no member emails)
drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[])
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
