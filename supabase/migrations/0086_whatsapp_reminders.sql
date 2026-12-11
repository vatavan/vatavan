-- Family days on WhatsApp (Dec 2026): an admin may add their own WhatsApp number in My privacy and then gets one short
-- message at 7 am the day before family days (shared birthdays, remembrance days, star birthdays), from Vatavan's
-- WhatsApp Business number through Zoho (template vatavan_family_day). Only names and the kind of day, never years,
-- ages, private birth dates or shraddhams (those stay in the admin's email). Admins only, never under-18s, and only by
-- their own choice: nobody else can add or read someone's number. The number is used for nothing else.
-- whatsapp_numbers is readable only by the server (wa_recipients); members get their own number masked (wa_mine).
-- Audited without the number.

create table if not exists public.whatsapp_numbers (
  family_id    uuid not null default public.current_family() references public.families(id) on delete cascade,
  user_id      uuid not null,
  phone        text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  agreed_at    timestamptz not null default now(),
  last_sent_on date,
  primary key (family_id, user_id),
  foreign key (family_id, user_id) references public.members (family_id, user_id) on delete cascade
);
alter table public.whatsapp_numbers enable row level security;
revoke all on public.whatsapp_numbers from public, anon, authenticated;
drop policy if exists family_wall on public.whatsapp_numbers;
drop policy if exists family_owner_all on public.whatsapp_numbers;
create policy family_wall on public.whatsapp_numbers as restrictive for all to public using (family_id = (select public.current_family())) with check (family_id = (select public.current_family()));
create policy family_owner_all on public.whatsapp_numbers for all to family_owner using (true) with check (true);
grant select, insert, update, delete on public.whatsapp_numbers to family_owner;

-- who turned it on or off, never the number
create or replace function public.wa_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.whatsapp_numbers := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and old.phone = new.phone then return new; end if; -- the daily "sent" stamp is machine status
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'whatsapp_numbers', r.user_id::text, null, jsonb_build_object('user_id', r.user_id, 'whatsapp', tg_op <> 'DELETE'));
  return r;
end $$;
alter function public.wa_audit() owner to family_owner;
revoke all on function public.wa_audit() from public, anon, authenticated;
drop trigger if exists whatsapp_numbers_audit on public.whatsapp_numbers;
create trigger whatsapp_numbers_audit after insert or update or delete on public.whatsapp_numbers
  for each row execute function public.wa_audit();

-- +91 ••••• ••210
create or replace function public.wa_mask(phone text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when phone is null then null else regexp_replace(left(phone, length(phone) - 3), '[0-9]', '•', 'g') || right(phone, 3) end
$$;

-- an admin adds or changes their own number (a plain 10-digit number is taken as India)
create or replace function public.wa_set(phone text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := regexp_replace(coalesce(phone, ''), '[\s().-]', '', 'g');
begin
  if not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  if am_minor() then raise exception 'Family days on WhatsApp are for adults.'; end if;
  if n ~ '^00' then n := '+' || substr(n, 3); end if;
  if n ~ '^0?[6-9][0-9]{9}$' then n := '+91' || right(n, 10); end if;
  if n !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'That doesn’t look like a phone number. Type it with the country code, like +91 98765 43210.'; end if;
  insert into whatsapp_numbers(user_id, phone) values (auth.uid(), n)
    on conflict (family_id, user_id) do update set phone = excluded.phone, agreed_at = now();
  return wa_mask(n);
end $$;

create or replace function public.wa_clear() returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from whatsapp_numbers w where w.user_id = auth.uid()
$$;

create or replace function public.wa_mine() returns table (phone text, agreed_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select wa_mask(w.phone), w.agreed_at from whatsapp_numbers w where w.user_id = auth.uid()
$$;

-- the server: this family's active admins with a number, not yet messaged for this day
create or replace function public.wa_recipients(day date) returns table (user_id uuid, phone text)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id, w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
   where m.status = 'active' and m.role = 'admin' and (m.person_id is null or not is_minor(m.person_id))
     and (w.last_sent_on is null or w.last_sent_on < day)
$$;

-- called only after Zoho accepted the message
create or replace function public.wa_sent(uid uuid, day date) returns void
language sql security definer set search_path = public, pg_temp as $$
  update whatsapp_numbers w set last_sent_on = day where w.user_id = uid
$$;

alter function public.wa_set(text) owner to family_owner;
alter function public.wa_clear() owner to family_owner;
alter function public.wa_mine() owner to family_owner;
alter function public.wa_recipients(date) owner to family_owner;
alter function public.wa_sent(uuid, date) owner to family_owner;
revoke all on function public.wa_mask(text), public.wa_set(text), public.wa_clear(), public.wa_mine(), public.wa_recipients(date), public.wa_sent(uuid, date) from public, anon, authenticated;
grant execute on function public.wa_set(text), public.wa_clear(), public.wa_mine() to authenticated;
grant execute on function public.wa_recipients(date), public.wa_sent(uuid, date) to service_role;
grant execute on function public.wa_mask(text) to family_owner;
