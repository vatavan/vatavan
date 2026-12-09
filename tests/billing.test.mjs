// Payments after the free trial (project/supabase/functions/vatavan/billing.ts): Razorpay's signatures are checked,
// charging starts when the trial ends, and webhooks map to plain statuses. Made-up keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PLANS, STORAGE_PACK, SUPPORT, isPlan, discounted, quotaGb, planFrom, recurringInfo, voucherCode, voucherShape, supportPaise, modeOf,
  checkoutSignatureOk, orderSignatureOk, webhookSignatureOk, statusFromEvent } from '../project/supabase/functions/vatavan/billing.ts';

const hmac = (k, m) => createHmac('sha256', k).update(m).digest('hex');

import * as wizardPlans from '../wizard/src/plans.js';
import * as webPlans from '../web/src/lib/plans.ts';

test('plans: Free 2 GB, Family ₹999 a year with 10 GB, Lifetime ₹4,999 once with 25 GB; ₹399 a year per extra 10 GB', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, [v.gb, v.amount]])), { free: [2, 0], family: [10, 99_900], lifetime: [25, 499_900] });
  assert.deepEqual(STORAGE_PACK, { gb: 10, amount: 39_900, max: 20 });
  assert.ok(isPlan('lifetime') && !isPlan('clan_yearly') && !isPlan(''));
  assert.equal(recurringInfo('family_yearly', 99_900).label, 'Family, ₹999 a year');
  assert.equal(recurringInfo('storage_yearly', 39_900).period, 'yearly');
  assert.equal(modeOf('rzp_live_abc'), 'live');
  assert.equal(modeOf('rzp_test_abc'), 'test');
});

test('profit: every paid price keeps at least 30% over what a family costs us (docs/SHARED-DB.md)', () => {
  // ₹/year per family on the shared platform at 1,000 families: database share, Worker, email and R2 for the plan's space
  const cost = (gb) => 60 + 0.015 * 83 * 12 * gb;   // ~₹60 common share + R2 at $0.015 per GB-month
  const fee = (paise) => paise / 100 * (1 - 0.0236);   // Razorpay 2% + GST on the fee
  assert.ok(fee(PLANS.family.amount) >= cost(10) * 1.3, 'Family');
  assert.ok(fee(discounted(PLANS.family.amount, 25)) >= cost(10) * 1.3, 'Family with a 25% voucher');
  assert.ok(fee(discounted(PLANS.lifetime.amount, 25)) >= cost(10) * 1.3 * 10, 'Lifetime with a voucher still covers 10 years at 10 GB used');
  assert.ok(fee(discounted(PLANS.lifetime.amount, 25)) >= cost(PLANS.lifetime.gb) * 1.3 * 5, 'and 5 years with all 25 GB full');
  assert.ok(fee(STORAGE_PACK.amount) >= (cost(10) - 60) * 1.3, 'each extra 10 GB');
});

test('vouchers, support amounts and photo space', () => {
  assert.equal(discounted(99_900, 25), 74_900, 'rounded down to the rupee');
  assert.equal(discounted(499_900, 25), 374_900);
  assert.equal(discounted(99_900, 0), 99_900);
  assert.equal(discounted(99_900, 150), 0);
  assert.equal(voucherCode(' diwali-25 '), 'DIWALI25');
  assert.ok(voucherShape('DIWALI25') && !voucherShape('A1') && !voucherShape('BAD CODE'));
  assert.equal(supportPaise('499'), 49_900);
  assert.equal(supportPaise(50), null, 'below ₹99');
  assert.equal(supportPaise(60_000), null, 'above ₹50,000');
  assert.equal(supportPaise('abc'), null);
  assert.equal(SUPPORT.min, 9_900);
  assert.equal(quotaGb('free', 5), 2, 'extra space only with a paid plan');
  assert.equal(quotaGb('family', 2), 30);
  assert.equal(quotaGb('lifetime', 99), 25 + 20 * 10, 'at most 20 packs');
});

test('a family’s plan comes from its payments', () => {
  assert.deepEqual(planFrom([], false), { plan: 'free', packs: 0 });
  assert.deepEqual(planFrom([{ plan: 'family_yearly', status: 'active' }], false), { plan: 'family', packs: 0 });
  assert.deepEqual(planFrom([{ plan: 'family_yearly', status: 'cancelling' }, { plan: 'storage_yearly', status: 'active', quantity: 2 }], false), { plan: 'family', packs: 2 });
  assert.deepEqual(planFrom([{ plan: 'family_yearly', status: 'ended' }, { plan: 'storage_yearly', status: 'active', quantity: 2 }], false), { plan: 'free', packs: 0 }, 'a lapsed Family goes back to Free');
  assert.deepEqual(planFrom([{ plan: 'family_yearly', status: 'created' }], false).plan, 'free', 'not paid yet');
  assert.deepEqual(planFrom([{ plan: 'storage_yearly', status: 'active' }], true), { plan: 'lifetime', packs: 1 });
});

test('vatavan.com and the family sites use the same plans as the backend', () => {
  const rupees = (p) => '₹' + (p / 100).toLocaleString('en-IN');
  assert.deepEqual(wizardPlans.ORDER, Object.keys(PLANS));
  for (const k of Object.keys(PLANS)) {
    assert.equal(wizardPlans.PLANS[k].gb, PLANS[k].gb);
    assert.equal(wizardPlans.PLANS[k].price, rupees(PLANS[k].amount));
    assert.equal(webPlans.PLAN_GB[k], PLANS[k].gb);
  }
  assert.equal(wizardPlans.STORAGE_PACK.price, rupees(STORAGE_PACK.amount));
  assert.deepEqual(webPlans.FREE_FEATURES, wizardPlans.FREE_FEATURES, 'the family site lists the same Free features');
  assert.deepEqual(webPlans.PAID_FEATURES, wizardPlans.PAID_FEATURES, 'and the same paid ones');
  assert.deepEqual(webPlans.LIFETIME_FEATURES, wizardPlans.LIFETIME_FEATURES, 'and the same Lifetime extras');
  assert.deepEqual(webPlans.STORAGE_PACK, wizardPlans.STORAGE_PACK);
  assert.equal(wizardPlans.STORAGE_PACK.gb, STORAGE_PACK.gb);
  assert.equal(wizardPlans.SUPPORT.min * 100, SUPPORT.min);
  assert.equal(wizardPlans.SUPPORT.max * 100, SUPPORT.max);
  assert.equal(wizardPlans.quotaGb('family', 1), quotaGb('family', 1));
  assert.deepEqual(wizardPlans.SIZE_CHOICES.map((c) => c[1]), ['Up to 20', '21 to 75', '76 to 125', '126 to 200', 'Over 200']);
});

test('Checkout answers are accepted only with the right signature', async () => {
  const secret = 'made-up-key-secret';
  const sig = hmac(secret, 'pay_1|sub_1');
  assert.equal(await checkoutSignatureOk('pay_1', 'sub_1', sig, secret), true);
  assert.equal(await checkoutSignatureOk('pay_1', 'sub_2', sig, secret), false, 'another subscription');
  assert.equal(await checkoutSignatureOk('pay_1', 'sub_1', sig, 'other-secret'), false, 'another key');
  assert.equal(await checkoutSignatureOk('pay_1', 'sub_1', '', secret), false, 'no signature');
});

test('webhooks are accepted only when Razorpay signed the exact body', async () => {
  const body = JSON.stringify({ event: 'subscription.charged' });
  assert.equal(await webhookSignatureOk(body, hmac('hook', body), 'hook'), true);
  assert.equal(await webhookSignatureOk(body + ' ', hmac('hook', body), 'hook'), false, 'body changed');
  assert.equal(await webhookSignatureOk(body, hmac('hook', body), ''), false, 'no secret set');
});

test('one-time payments (Lifetime, support) are accepted only with the right signature', async () => {
  const secret = 'made-up-key-secret';
  const sig = hmac(secret, 'order_1|pay_1');
  assert.equal(await orderSignatureOk('order_1', 'pay_1', sig, secret), true);
  assert.equal(await orderSignatureOk('order_2', 'pay_1', sig, secret), false, 'another order');
  assert.equal(await orderSignatureOk('order_1', 'pay_1', sig, ''), false, 'no key');
});

test('webhooks become plain statuses', () => {
  assert.deepEqual(statusFromEvent('subscription.authenticated'), { status: 'active' });
  assert.deepEqual(statusFromEvent('subscription.charged', { current_end: 1796000000 }), { status: 'active', current_period_end: new Date(1796000000 * 1000).toISOString() });
  assert.equal(statusFromEvent('subscription.pending').status, 'past_due');
  assert.equal(statusFromEvent('subscription.halted').status, 'paused');
  assert.equal(statusFromEvent('subscription.cancelled').status, 'cancelled');
  assert.equal(statusFromEvent('payment.captured'), null);
});
