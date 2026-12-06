-- 0076 · The family's app icon (Dec 2026). Set by the family's admins in Set up your family → App icon, like the
-- family's traditions and look (0057). Empty = the icon of the family's traditions (web/src/lib/appicon.ts): the gopuram
-- for South Indian families, the tradition's floor art for others, the banyan when there is none. The shared Worker
-- serves the chosen style's files under the standard icon names (reminders/src/shared.ts iconPath()).

alter table public.family_info add column if not exists app_icon text;

do $$ begin
  alter table public.family_info add constraint family_info_app_icon_ok
    check (app_icon is null or app_icon in ('banyan', 'gopuram', 'kolam', 'rangoli', 'alpana', 'jali', 'vine', 'diya', 'lotus'));
exception when duplicate_object then null; end $$;

-- the Worker's list of families gains the icon (still no people, no member emails)
drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[],
               reply_to text, app_icon text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files, f.reply_to, i.app_icon
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
