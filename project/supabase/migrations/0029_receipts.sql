-- Receipts (Dec 2026): one numbered receipt for every payment Razorpay confirms (Family, extra storage, Lifetime, a gift),
-- emailed to the family's admin by the function. Numbers run VTV-<year>-00001 upward and are never reused.
-- Vatavan isn't GST-registered, so this is a receipt (no tax), not a tax invoice. Service role only, like every table here.
create sequence if not exists public.receipt_seq;
create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('VTV-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || lpad(nextval('public.receipt_seq')::text, 5, '0')),
  family_id uuid references public.families (id) on delete set null,
  kind text not null check (kind in ('family', 'storage', 'lifetime', 'support')),
  description text not null,
  amount int not null check (amount > 0),              -- paise
  voucher text,
  provider_payment_id text not null unique,             -- one receipt per Razorpay payment, however many times the webhook arrives
  provider_order_id text,
  provider_subscription_id text,
  method text,
  period_end timestamptz,
  billed_to_name text,
  billed_to_email text,
  paid_at timestamptz not null default now(),
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists receipts_family on public.receipts (family_id, paid_at desc);
alter table public.receipts enable row level security;
revoke all on public.receipts from anon, authenticated;
revoke all on sequence public.receipt_seq from anon, authenticated;
grant all on public.receipts to service_role;
grant usage, select on sequence public.receipt_seq to service_role;
