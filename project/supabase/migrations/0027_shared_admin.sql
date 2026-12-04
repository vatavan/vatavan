-- 0027 · Traditions chosen on #admin for a family on the shared platform: nothing to rebuild (the family's site reads it
-- at once from the shared database), so the family stays ready. Older per-family sites were rebuilt with it.
create or replace function public.family_set_community(p_slug text, p_community text)
returns boolean language plpgsql security definer set search_path = public as $$
declare fid uuid; sh boolean;
begin
  if p_community !~ '^[a-z_]{2,30}$' then raise exception 'not a tradition: %', p_community; end if;
  select id, shared into fid, sh from families where slug = p_slug and status not in ('cancelled', 'deleted');
  if fid is null then return false; end if;
  update families set community = p_community, updated_at = now(),
         status = case when status = 'ready' and not sh then 'queued' else status end where id = fid;
  insert into provision_events (family_id, status, message)
    values (fid, case when sh then 'ready' else 'queued' end, case when sh then 'traditions set by Vatavan' else 'traditions set by Vatavan; rebuilding' end);
  return true;
end $$;
revoke all on function public.family_set_community(text, text) from public, anon, authenticated;
grant execute on function public.family_set_community(text, text) to service_role;
