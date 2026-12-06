-- 0075 · Where replies to a family's emails go (Dec 2026, for pbvrfamily.com on Vatavan's shared sender).
-- Set only by Vatavan (server key), like the 0073 settings; members can't read or change it. Empty = no Reply-To, as
-- before. The address must receive mail (e.g. family@pbvrfamily.com, forwarded to the admin by Cloudflare Email Routing).

alter table public.families add column if not exists reply_to text;

do $$ begin
  alter table public.families add constraint families_reply_to_ok
    check (reply_to is null or (reply_to ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$' and length(reply_to) <= 120));
exception when duplicate_object then null; end $$;

drop function if exists public.families_for_worker();
create function public.families_for_worker()
returns table (id uuid, slug text, name text, status text, plan text, community text, old_slugs text[],
               domain text, email_from text, admin_name text, admin_short text, admin_phone text, site_files text[],
               reply_to text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.id, f.slug, f.name, f.status, f.plan, i.community, f.old_slugs,
         f.domain, f.email_from, f.admin_name, f.admin_short, f.admin_phone, f.site_files, f.reply_to
    from families f left join family_info i on i.family_id = f.id
   order by f.created_at
$$;
revoke all on function public.families_for_worker() from public, anon, authenticated;
grant execute on function public.families_for_worker() to service_role;
