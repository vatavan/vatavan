// The "on its way" page: what a family sees at each moment of their website's build (wizard/src/progress.js).
process.env.TZ = 'Asia/Kolkata';   // the expected times below are Indian times
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressView, when, RUN_STEPS } from '../wizard/src/progress.js';

const now = new Date('2026-12-03T10:00:00+05:30');
const ago = (m) => new Date(now.getTime() - m * 60_000).toISOString();
const base = { slug: 'kumar', requested_at: ago(60), eta_at: new Date(now.getTime() + 23 * 3600_000).toISOString() };

test('waiting in the queue: a ready-by time, not a countdown', () => {
  const v = progressView({ ...base, status: 'awaiting_payment', step: 0 }, now);
  assert.equal(v.kind, 'queued'); assert.equal(v.stage, 1);
  assert.match(v.headline, /^Ready by tomorrow, /);
});

test('building: minutes left while under the usual run', () => {
  const v = progressView({ ...base, status: 'provisioning', started_at: ago(3), last_at: ago(0.2), step: 4 }, now);
  assert.equal(v.kind, 'building'); assert.match(v.headline, /^About \d+ minutes? left\.$/);
  assert.ok(v.pct > 20 && v.pct < 60, String(v.pct)); assert.equal(v.stage, 1);
});

test('a run past 15 minutes gives a time instead', () => {
  const v = progressView({ ...base, status: 'provisioning', started_at: ago(18), last_at: ago(1), step: RUN_STEPS - 1 }, now);
  assert.equal(v.kind, 'slow'); assert.match(v.headline, /^Ready by today, /); assert.equal(v.stage, 3);
  assert.ok(v.pct <= 95);
});

test('a run that went quiet falls back to the promised time', () => {
  const v = progressView({ ...base, status: 'provisioning', started_at: ago(50), last_at: ago(45), step: 9 }, now);
  assert.equal(v.kind, 'slow'); assert.match(v.headline, /^Ready by tomorrow, /);
});

test('a promise already past is never shown', () => {
  const v = progressView({ ...base, eta_at: ago(120), status: 'awaiting_payment', step: 0 }, now);
  assert.match(v.headline, /^Ready by today, 10:30 am\.$/);
});

test('ready and failed', () => {
  assert.equal(progressView({ ...base, status: 'ready', ready_at: ago(2), step: RUN_STEPS }, now).pct, 100);
  const f = progressView({ ...base, status: 'failed', step: 5 }, now);
  assert.equal(f.kind, 'failed'); assert.match(f.detail, /Nothing for you to do/);
  assert.equal(progressView(null, now).kind, 'unknown');
});

test('times read naturally', () => {
  assert.match(when(new Date('2026-12-03T16:30:00+05:30'), now), /^today, 4:30 pm$/);
  assert.match(when(new Date('2026-12-04T09:15:00+05:30'), now), /^tomorrow, 9:15 am$/);
});

test('each stage shows its own progress', async () => {
  const { stageParts, STAGE_STEPS } = await import('../wizard/src/progress.js');
  const step = STAGE_STEPS[2][0] + 2;   // three steps into the second building stage
  const v = progressView({ ...base, status: 'provisioning', started_at: ago(4), last_at: ago(0.1), step }, now);
  const parts = stageParts(v, step);
  assert.deepEqual(parts.map((p) => p.state), ['done', 'done', 'now', 'next', 'next']);
  assert.equal(parts[1].pct, 100); assert.equal(parts[2].done, 3); assert.equal(parts[3].pct, 0);
  const q = stageParts(progressView({ ...base, status: 'awaiting_payment', step: 0 }, now), 0);
  assert.equal(q[1].state, 'now'); assert.equal(q[1].done, 0);
  assert.ok(stageParts(progressView({ ...base, status: 'ready', step: RUN_STEPS }, now), RUN_STEPS).every((p) => p.state === 'done'));
});

// ---- the profile menu's plan line (wizard/src/profile.js) ----
import { planLine } from '../wizard/src/profile.js';
test('the profile menu says where the plan stands, in plain words', () => {
  const now = new Date('2026-12-03T10:00:00+05:30').getTime();
  assert.equal(planLine(null, now).plan, 'No website yet');
  assert.deepEqual(planLine({ status: 'ready', demo: true, trial_ends_at: '2020-01-01' }, now), { plan: 'Demo site', detail: 'Never expires. No plan needed.' });
  assert.equal(planLine({ status: 'queued' }, now).plan, 'Free trial');
  const live = planLine({ status: 'ready', trial_ends_at: '2026-12-10T10:00:00+05:30' }, now);
  assert.equal(live.plan, 'Free trial'); assert.match(live.detail, /^7 days left, until Thu, 10 Dec/);
  assert.equal(planLine({ status: 'ready', trial_ends_at: '2026-12-01T10:00:00+05:30' }, now).plan, 'Trial ended');
});

// ---- the billing page and the plan line once a plan is chosen ----
import { planState } from '../wizard/src/billing.js';
test('the billing page knows where the plan stands', () => {
  const now = new Date('2026-12-08T10:00:00+05:30').getTime();
  assert.equal(planState(null, now).kind, 'none');
  assert.equal(planState({ status: 'ready', subscription: 'trial', plan: 'trial', trial_ends_at: '2026-12-10T10:00:00+05:30' }, now).kind, 'trial');
  assert.equal(planState({ status: 'ready', subscription: 'trial', plan: 'trial', trial_ends_at: '2026-12-01T10:00:00+05:30' }, now).kind, 'choose');
  assert.equal(planState({ status: 'ready', subscription: 'active', plan: 'yearly' }, now).kind, 'active');
  assert.equal(planState({ status: 'ready', subscription: 'active', plan: 'medium_monthly' }, now).kind, 'active');
  const line = planLine({ status: 'ready', subscription: 'active', plan: 'yearly', trial_ends_at: '2026-12-10T10:00:00+05:30' }, now);
  assert.equal(line.plan, 'Clan yearly plan'); assert.match(line.detail, /First payment Thu, 10 Dec/);
  assert.equal(planLine({ status: 'ready', subscription: 'active', plan: 'small_monthly' }, now).plan, 'Small monthly plan');
});

test('admin cost estimate: each site pays its database and a share of the common costs', async () => {
  const { siteCost, COSTS } = await import('../wizard/src/costs.js');
  const now = Date.parse('2026-12-31T00:00:00Z');
  const one = siteCost({ created_at: '2026-12-01T00:00:00Z' }, 1, now), two = siteCost({ created_at: '2026-12-01T00:00:00Z' }, 2, now);
  assert.equal(Math.round(one.month), Math.round((COSTS.perSiteUsd + COSTS.sharedUsd) * COSTS.usdInr));
  assert.ok(two.month < one.month);
  assert.ok(one.toDate > 0.9 * one.month && one.toDate < one.month);
  assert.ok(one.parts.some(([, v]) => v === 0));
});
