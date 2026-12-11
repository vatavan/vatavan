-- WhatsApp for every adult member, confirmed first (Dec 2026), and email bounce alerts.
--
-- 1. WhatsApp number, confirmed: any adult member may add their own WhatsApp number (whatsapp_numbers, 0086). Nothing
--    is sent to it until they confirm it with a 6-digit code we send there (wa_issue_code, server only; wa_confirm),
--    so a mistyped number never receives anything meant for them. Then they choose:
--      sign_in     a WhatsApp copy of each sign-in code (the email still goes every time: WhatsApp doesn't work in
--                  every country, so it is only ever an extra copy);
--      family_days admins only: the 7 am family-day message (0086).
--    At most 3 codes a day per person and 5 tries per code. Never under-18s (contact details, invariant 5).
-- 2. Email bounces: the email service tells the shared Worker when an email bounced (signed webhook); the address,
--    hard or soft and a short reason go in private.email_bounces (no family wall: an address is not a family's;
--    server only). Admins see only which of their own family's people or invitations bounced (family_bounces(),
--    person ids and a short reason, never the address), so they can check the spelling or ask for another address.
--    Rows go after 180 days (retention), or when that address later receives an email fine (mail_bounce_clear).

-- ------------------------------------------------------------------ 1. WhatsApp, confirmed
alter table public.whatsapp_numbers add column if not exists verified_at timestamptz;
alter table public.whatsapp_numbers add column if not exists sign_in boolean not null default false;
alter table public.whatsapp_numbers add column if not exists family_days boolean not null default false;
alter table public.whatsapp_numbers add column if not exists code_hash text;
alter table public.whatsapp_numbers add column if not exists code_expires timestamptz;
alter table public.whatsapp_numbers add column if not exists code_tries int not null default 0;
alter table public.whatsapp_numbers add column if not exists codes_on date;
alter table public.whatsapp_numbers add column if not exists codes_sent int not null default 0;
-- numbers saved under 0086 were for family days
update public.whatsapp_numbers set family_days = true where not family_days and verified_at is null and code_hash is null;

-- audit: who turned it on, off, confirmed it or changed their choices; never the number or the code
create or replace function public.wa_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.whatsapp_numbers := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and old.phone = new.phone and old.verified_at is not distinct from new.verified_at
     and old.sign_in = new.sign_in and old.family_days = new.family_days then return new; end if; -- codes and stamps are machine status
  insert into audit_log(actor, action, table_name, record_key, before, after)
  values (auth.uid(), lower(tg_op), 'whatsapp_numbers', r.user_id::text, null,
          jsonb_build_object('user_id', r.user_id, 'whatsapp', tg_op <> 'DELETE', 'confirmed', r.verified_at is not null,
                             'sign_in', r.sign_in, 'family_days', r.family_days));
  return r;
end $$;
alter function public.wa_audit() owner to family_owner;

-- +91 •••••••210: the country code and the last three digits
create or replace function public.wa_mask(phone text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when phone is null then null else left(phone, 3) || regexp_replace(substr(phone, 4, length(phone) - 6), '[0-9]', '•', 'g') || right(phone, 3) end
$$;

drop function if exists public.wa_set(text);
drop function if exists public.wa_mine();

-- add or change my number (a new number needs confirming again); choices left null stay as they are
create or replace function public.wa_set(phone text, sign_in boolean default null, family_days boolean default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := regexp_replace(coalesce(phone, ''), '[\s().-]', '', 'g');
begin
  if not is_member() then raise exception 'Only family members can add a WhatsApp number.'; end if;
  if am_minor() then raise exception 'WhatsApp messages are for adults.'; end if;
  if coalesce(family_days, false) and not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  if n ~ '^00' then n := '+' || substr(n, 3); end if;
  if n ~ '^0?[6-9][0-9]{9}$' then n := '+91' || right(n, 10); end if;
  if n !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'That doesn’t look like a phone number. Type it with the country code, like +91 98765 43210.'; end if;
  insert into whatsapp_numbers as w (user_id, phone, sign_in, family_days)
    values (auth.uid(), n, coalesce(wa_set.sign_in, false), coalesce(wa_set.family_days, false))
    on conflict (family_id, user_id) do update set
      phone = excluded.phone,
      agreed_at = now(),
      verified_at = case when w.phone = excluded.phone then w.verified_at end,
      code_hash = case when w.phone = excluded.phone then w.code_hash end,
      sign_in = coalesce(wa_set.sign_in, w.sign_in),
      family_days = coalesce(wa_set.family_days, w.family_days);
  return wa_mask(n);
end $$;

-- change my choices without retyping the number
create or replace function public.wa_choose(sign_in boolean, family_days boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if family_days and not is_admin() then raise exception 'Family days on WhatsApp are for admins of this family website.'; end if;
  update whatsapp_numbers w set sign_in = wa_choose.sign_in, family_days = wa_choose.family_days where w.user_id = auth.uid();
end $$;

create or replace function public.wa_mine() returns table (phone text, agreed_at timestamptz, confirmed boolean, sign_in boolean, family_days boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select wa_mask(w.phone), w.agreed_at, w.verified_at is not null, w.sign_in, w.family_days from whatsapp_numbers w where w.user_id = auth.uid()
$$;

-- the Worker, with the member's own session: whose number is waiting to be confirmed (theirs only)
create or replace function public.wa_pending() returns table (user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id from whatsapp_numbers w where w.user_id = auth.uid() and w.verified_at is null and is_member() and not am_minor()
$$;

-- the Worker (server key): a fresh code for that member, to send by WhatsApp; never readable by the member
create or replace function public.wa_issue_code(uid uuid) returns table (code text, phone text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.whatsapp_numbers; c text;
begin
  if auth.uid() is not null then raise exception 'Server only.'; end if;
  select * into w from whatsapp_numbers x where x.user_id = uid and x.verified_at is null for update;
  if not found then return; end if;
  if w.codes_on = current_date and w.codes_sent >= 3 then raise exception 'Three codes were sent today. Try again tomorrow.'; end if;
  c := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  update whatsapp_numbers x set code_hash = encode(sha256(convert_to(c, 'UTF8')), 'hex'), code_expires = now() + interval '10 minutes', code_tries = 0,
         codes_sent = case when x.codes_on = current_date then x.codes_sent + 1 else 1 end, codes_on = current_date
   where x.user_id = uid;
  return query select c, w.phone;
end $$;

-- the member types the code they got on WhatsApp
create or replace function public.wa_confirm(code text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.whatsapp_numbers;
begin
  select * into w from whatsapp_numbers x where x.user_id = auth.uid() for update;
  if not found or w.code_hash is null then raise exception 'Ask for a code first.'; end if;
  if w.code_expires < now() then raise exception 'That code has expired. Ask for a new one.'; end if;
  if w.code_tries >= 5 then raise exception 'Too many tries. Ask for a new code.'; end if;
  if encode(sha256(convert_to(coalesce(code, ''), 'UTF8')), 'hex') <> w.code_hash then
    update whatsapp_numbers x set code_tries = x.code_tries + 1 where x.user_id = auth.uid();
    return false;
  end if;
  update whatsapp_numbers x set verified_at = now(), code_hash = null, code_expires = null, code_tries = 0 where x.user_id = auth.uid();
  return true;
end $$;

-- family days go only to confirmed numbers of active admins who chose them
create or replace function public.wa_recipients(day date) returns table (user_id uuid, phone text)
language sql stable security definer set search_path = public, pg_temp as $$
  select w.user_id, w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
   where m.status = 'active' and m.role = 'admin' and (m.person_id is null or not is_minor(m.person_id))
     and w.verified_at is not null and w.family_days
     and (w.last_sent_on is null or w.last_sent_on < day)
$$;

-- the sign-in hook (server key): the confirmed number of this family's active adult member with this email, if they chose it
create or replace function public.wa_signin_number(e text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select w.phone from whatsapp_numbers w
    join members m on m.family_id = w.family_id and m.user_id = w.user_id
    join private.family_logins l on l.id = w.user_id
   where lower(l.email) = lower(e) and m.status = 'active' and (m.person_id is null or not is_minor(m.person_id))
     and w.verified_at is not null and w.sign_in
   limit 1
$$;

alter function public.wa_set(text, boolean, boolean) owner to family_owner;
alter function public.wa_choose(boolean, boolean) owner to family_owner;
alter function public.wa_mine() owner to family_owner;
alter function public.wa_pending() owner to family_owner;
alter function public.wa_issue_code(uuid) owner to family_owner;
alter function public.wa_confirm(text) owner to family_owner;
alter function public.wa_recipients(date) owner to family_owner;
alter function public.wa_signin_number(text) owner to family_owner;
revoke all on function public.wa_set(text, boolean, boolean), public.wa_choose(boolean, boolean), public.wa_mine(), public.wa_pending(),
  public.wa_issue_code(uuid), public.wa_confirm(text), public.wa_recipients(date), public.wa_signin_number(text) from public, anon, authenticated;
grant execute on function public.wa_set(text, boolean, boolean), public.wa_choose(boolean, boolean), public.wa_mine(), public.wa_pending(), public.wa_confirm(text) to authenticated;
grant execute on function public.wa_issue_code(uuid), public.wa_recipients(date), public.wa_signin_number(text), public.wa_pending() to service_role;

-- ------------------------------------------------------------------ 2. Email bounces
create table if not exists private.email_bounces (
  email      text primary key check (email = lower(email) and length(email) <= 320),
  hard       boolean not null,
  reason     text not null default '' check (length(reason) <= 200),
  bounced_at timestamptz not null default now(),
  times      int not null default 1
);
alter table private.email_bounces enable row level security;
revoke all on private.email_bounces from public, anon, authenticated;
grant select on private.email_bounces to family_owner;
drop policy if exists family_owner_read on private.email_bounces;
create policy family_owner_read on private.email_bounces for select to family_owner using (true);

-- the shared Worker, after checking the webhook's signature (an address belongs to no one family, so no family wall)
create or replace function public.mail_bounce_record(e text, hard boolean, why text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is not null then raise exception 'Server only.'; end if;
  insert into private.email_bounces as b (email, hard, reason) values (lower(trim(e)), hard, left(coalesce(why, ''), 200))
    on conflict (email) do update set hard = b.hard or excluded.hard, reason = excluded.reason, bounced_at = now(), times = b.times + 1;
  select count(*) into n from private.email_bounces where bounced_at > now() - interval '1 hour';
  return n; -- bounces in the last hour, for the health alert
end $$;

create or replace function public.mail_bounce_clear(e text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from private.email_bounces where email = lower(trim(e))
$$;

-- admins: which of this family's people or invitations had an email bounce (ids and a short reason, never addresses)
create or replace function public.family_bounces()
returns table (kind text, person_id text, hard boolean, reason text, bounced_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'member', m.person_id, b.hard, b.reason, b.bounced_at
    from members m join private.family_logins l on l.id = m.user_id join private.email_bounces b on b.email = lower(l.email)
   where is_admin() and m.status = 'active' and (l.last_sign_in_at is null or l.last_sign_in_at < b.bounced_at) -- signed in since: mail gets through
  union all
  select 'invitation', i.person_id, b.hard, b.reason, b.bounced_at
    from invitations i join private.email_bounces b on b.email = lower(i.email)
   where is_admin() and i.accepted_at is null
  order by 5 desc
  limit 100
$$;
alter function public.family_bounces() owner to family_owner;

revoke all on function public.mail_bounce_record(text, boolean, text), public.mail_bounce_clear(text), public.family_bounces() from public, anon, authenticated;
grant execute on function public.mail_bounce_record(text, boolean, text), public.mail_bounce_clear(text) to service_role;
grant execute on function public.family_bounces() to authenticated;

-- retention: bounce records go after 180 days
create or replace function public.mail_bounce_tidy() returns int
language sql security definer set search_path = public, pg_temp as $$
  with d as (delete from private.email_bounces where bounced_at < now() - interval '180 days' returning 1) select count(*)::int from d
$$;
revoke all on function public.mail_bounce_tidy() from public, anon, authenticated;
grant execute on function public.mail_bounce_tidy() to service_role;
