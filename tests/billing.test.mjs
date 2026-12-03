// Payments after the free trial (project/supabase/functions/vatavan/billing.ts): Razorpay's signatures are checked,
// charging starts when the trial ends, and webhooks map to plain statuses. Made-up keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { SIZES, FOUNDING_PLACES, planInfo, sizeOf, periodOf, isPlan, modeOf, checkoutSignatureOk, webhookSignatureOk, startAt, statusFromEvent } from '../project/supabase/functions/vatavan/billing.ts';

const hmac = (k, m) => createHmac('sha256', k).update(m).digest('hex');

import * as wizardPlans from '../wizard/src/plans.js';
import { LIMITS } from '../web/src/lib/plans.ts';

test('four sizes: Small ₹2,990, Medium ₹4,990, Large ₹7,990, Clan ₹14,990 a year; monthly a tenth', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(SIZES).map(([z, v]) => [z, v.people])), { small: 20, medium: 75, large: 125, clan: 200 });
  assert.equal(planInfo('small_yearly').amount, 299_000);
  assert.equal(planInfo('medium_yearly').amount, 499_000);
  assert.equal(planInfo('large_yearly').amount, 799_000);
  assert.equal(planInfo('clan_yearly').amount, 1_499_000);
  for (const z of Object.keys(SIZES)) assert.equal(SIZES[z].yearly, SIZES[z].monthly * 10, `${z}: yearly = 10 months`);
  assert.equal(planInfo('medium_monthly').label, 'Medium, ₹499 a month');
  assert.equal(planInfo('clan_yearly').total, 10);
  assert.ok(isPlan('clan_monthly') && !isPlan('yearly') && !isPlan('huge_yearly') && !isPlan('small_weekly'));
  assert.equal(sizeOf('yearly'), 'clan', 'old plans were ₹14,990, now Clan');
  assert.equal(periodOf('medium_monthly'), 'monthly');
  assert.equal(FOUNDING_PLACES, 25);
  assert.equal(modeOf('rzp_live_abc'), 'live');
  assert.equal(modeOf('rzp_test_abc'), 'test');
});

test('vatavan.com and the family sites use the same sizes and prices as the backend', () => {
  const rupees = (p) => '₹' + (p / 100).toLocaleString('en-IN');
  assert.deepEqual(wizardPlans.ORDER, Object.keys(SIZES));
  for (const z of Object.keys(SIZES)) {
    assert.equal(wizardPlans.SIZES[z].people, SIZES[z].people);
    assert.equal(LIMITS[z], SIZES[z].people);
    assert.equal(wizardPlans.SIZES[z].yearly, rupees(SIZES[z].yearly));
    assert.equal(wizardPlans.SIZES[z].monthly, rupees(SIZES[z].monthly));
  }
  assert.equal(wizardPlans.FOUNDING_PLACES, FOUNDING_PLACES);
  assert.equal(wizardPlans.suggestedSize('small', '200-plus'), 'small', 'the family site’s count wins');
  assert.equal(wizardPlans.suggestedSize(undefined, 'large'), 'large', 'else the size given at sign-up');
  assert.equal(wizardPlans.suggestedSize(undefined, 'bigger'), 'clan');
  assert.equal(wizardPlans.suggestedSize(undefined, '50-200'), 'large', 'older sign-ups still map');
  assert.deepEqual(wizardPlans.SIZE_CHOICES.map((c) => c[1]), ['Up to 20', '21 to 75', '76 to 125', '126 to 200', 'Over 200'], 'sign-up choices follow the plans');
  assert.equal(wizardPlans.suggestedSize('huge', ''), 'medium');
  assert.equal(wizardPlans.planName('yearly'), 'Clan yearly');
  assert.equal(wizardPlans.planPrice('small_monthly'), '₹299 a month');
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
