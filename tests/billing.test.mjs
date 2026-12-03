// Payments after the free trial (project/supabase/functions/vatavan/billing.ts): Razorpay's signatures are checked,
// charging starts when the trial ends, and webhooks map to plain statuses. Made-up keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PLANS, isPlan, modeOf, checkoutSignatureOk, webhookSignatureOk, startAt, statusFromEvent } from '../project/supabase/functions/vatavan/billing.ts';

const hmac = (k, m) => createHmac('sha256', k).update(m).digest('hex');

test('the two plans: ₹14,999 a year or ₹1,499 a month', () => {
  assert.equal(PLANS.yearly.amount, 1_499_900);
  assert.equal(PLANS.monthly.amount, 149_900);
  assert.ok(isPlan('yearly') && isPlan('monthly') && !isPlan('weekly'));
  assert.equal(modeOf('rzp_live_abc'), 'live');
  assert.equal(modeOf('rzp_test_abc'), 'test');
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

test('charging starts when the trial ends, or now if it already has', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(startAt('2026-12-10T10:00:00Z', now), Date.parse('2026-12-10T10:00:00Z') / 1000);
  assert.equal(startAt('2026-12-01T10:00:00Z', now), undefined);
  assert.equal(startAt(null, now), undefined);
});

test('webhooks become plain statuses', () => {
  assert.deepEqual(statusFromEvent('subscription.authenticated'), { status: 'active' });
  assert.deepEqual(statusFromEvent('subscription.charged', { current_end: 1796000000 }), { status: 'active', current_period_end: new Date(1796000000 * 1000).toISOString() });
  assert.equal(statusFromEvent('subscription.pending').status, 'past_due');
  assert.equal(statusFromEvent('subscription.halted').status, 'paused');
  assert.equal(statusFromEvent('subscription.cancelled').status, 'cancelled');
  assert.equal(statusFromEvent('payment.captured'), null);
});
