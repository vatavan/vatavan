-- Who to write to about a family's plan (12 Dec 2026): the email and first name of each active admin of one family,
-- for Vatavan's own messages (a voucher offer from vatavan.com's #admin). Server key only; cross-family by design.
create or replace function public.family_admin_contacts(p_slug text)
returns table (email text, first_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.email::text, nullif(split_part(btrim(coalesce(p.given_name, '')), ' ', 1), '')
    from public.families f
    join public.members m on m.family_id = f.id and m.role = 'admin' and m.status = 'active'
    join auth.users u on u.id = m.user_id
    left join public.persons p on p.family_id = f.id and p.id = m.person_id
   where f.slug = p_slug and u.email is not null
   order by m.created_at
$$;
revoke all on function public.family_admin_contacts(text) from public, anon, authenticated;
grant execute on function public.family_admin_contacts(text) to service_role;
