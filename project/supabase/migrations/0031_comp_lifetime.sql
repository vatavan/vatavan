-- Complimentary Lifetime (5 Dec 2026): Vatavan may give a family Lifetime without a payment.
-- It is a payments row like a paid Lifetime (so family_plan_of and syncPlan treat it the same), with amount 0 and an
-- order id starting 'comp:' so it never counts as money, never gets a receipt and can't come from Razorpay.
-- Made only by Vatavan in SQL:
--   insert into vatavan.payments (family_id, kind, provider_order_id, amount, voucher, status, paid_at)
--   values ('<family id>', 'lifetime', 'comp:<slug>', 0, 'COMP', 'paid', now());
-- then set the shared plan: select public.family_set_plan('<slug>', 'lifetime', 10);
alter table vatavan.payments drop constraint if exists payments_amount_check;
alter table vatavan.payments add constraint payments_amount_check
  check (amount > 0 or (amount = 0 and provider_order_id like 'comp:%'));
