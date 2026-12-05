-- Refunds on receipts (Dec 2026). Vatavan's terms say payments are non-refundable once made; the only refunds are ones
-- Vatavan itself issues from Razorpay as an exception (a mistaken or duplicate charge, a test). Families have no way to ask
-- for one on the site. When Razorpay reports a refund (webhook refund.processed), the receipt records it and the family
-- gets a short note. Nothing about the plan changes automatically: cancelling is a separate, deliberate step.
alter table public.receipts
  add column if not exists refunded_amount int not null default 0 check (refunded_amount >= 0),
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_ids text[] not null default '{}';
