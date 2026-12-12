-- The family's name, kept apart from its web address and changed by the family's own admins (12 Dec 2026, owner's
-- request after balasubramanian became kg.vatavan.com, a family that calls itself Kizhakkencherry Gramam).
-- The name shows in the site's title, menus, emails' sender name and the home-screen app name (the shared Worker
-- reads public.families.name, cached for a minute). Only this family's row; audited.
grant update (name) on public.families to family_owner;
drop policy if exists families_own_name on public.families;
create policy families_own_name on public.families for update to family_owner
  using (id = (select public.current_family())) with check (id = (select public.current_family()));

create or replace function public.set_family_name(p_name text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
        was text;
begin
  if not is_admin() then raise exception 'Only the family’s admins can change its name.'; end if;
  if char_length(n) < 2 or char_length(n) > 60 then raise exception 'Use 2 to 60 letters for the family name.'; end if;
  if n ~ '[<>{}\[\]\\|@#$%^*=~`]' or n ~* '(https?:|www\.|\.(com|in|org|net)\b)' then
    raise exception 'Use letters, spaces and simple punctuation (like - or ’) in the family name.';
  end if;
  select name into was from families where id = current_family();
  if was is not distinct from n then return n; end if;
  update families set name = n where id = current_family();
  insert into audit_log(actor, action, table_name, record_key, before, after)
    values (auth.uid(), 'UPDATE', 'families', 'name', jsonb_build_object('name', was), jsonb_build_object('name', n));
  return n;
end $$;
alter function public.set_family_name(text) owner to family_owner;
revoke all on function public.set_family_name(text) from public, anon;
grant execute on function public.set_family_name(text) to authenticated;
