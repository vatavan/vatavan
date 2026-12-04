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

// ---- the profile menu's plan line (wizard/src/profile.js) and the billing page (wizard/src/billing.js) ----
import { planLine } from '../wizard/src/profile.js';
import { planState } from '../wizard/src/billing.js';
test('the profile menu says where the plan stands, in plain words', () => {
  assert.equal(planLine(null).plan, 'No website yet');
  assert.deepEqual(planLine({ status: 'ready', demo: true }), { plan: 'Demo site', detail: 'Never expires. No plan needed.' });
  assert.equal(planLine({ status: 'ready' }).plan, 'Moving to the new Vatavan', 'an old per-family site');
  assert.deepEqual(planLine({ status: 'ready', shared: true, plans: { packs: 0 } }), { plan: 'Free', detail: '2 GB for photos.' });
  assert.equal(planLine({ status: 'ready', shared: true, plans: { lifetime: true, packs: 2 } }).detail, '30 GB for photos.');
  assert.match(planLine({ status: 'ready', shared: true, plans: { family: { status: 'active', paid_until: '2027-12-10T10:00:00+05:30' } } }).detail, /^10 GB for photos\. Renews Fri, 10 Dec/);
  assert.match(planLine({ status: 'ready', shared: true, plans: { family: { status: 'cancelling', paid_until: '2027-12-10T10:00:00+05:30' } } }).detail, /back to Free/);
});
test('the billing page knows where the plan stands', () => {
  assert.equal(planState(null).kind, 'none');
  assert.equal(planState({ status: 'ready', demo: true }).kind, 'demo');
  assert.equal(planState({ status: 'ready' }).kind, 'moving');
  assert.deepEqual(planState({ status: 'ready', shared: true, plans: { packs: 3 } }), { kind: 'shared', plan: 'free', packs: 3, gb: 2, family: null, supported: false }, 'extra space only counts with a paid plan');
  const fam = planState({ status: 'ready', shared: true, plans: { family: { status: 'active' }, packs: 1, supported: true } });
  assert.equal(fam.plan, 'family'); assert.equal(fam.gb, 20); assert.equal(fam.supported, true);
  assert.equal(planState({ status: 'ready', shared: true, plans: { lifetime: true, family: { status: 'active' } } }).plan, 'lifetime');
});

test('admin cost estimate: one shared database, so the month stays flat as families join', async () => {
  const { monthlyCost, familyShare, COSTS } = await import('../wizard/src/costs.js');
  const GB = 1024 ** 3;
  assert.equal(Math.round(monthlyCost(0).month), Math.round(COSTS.fixedUsd * COSTS.usdInr), 'photos within R2’s free 10 GB cost nothing');
  assert.ok(monthlyCost(20 * GB).month > monthlyCost(0).month, 'past 10 GB, storage is paid');
  assert.ok(familyShare(0, 10) < familyShare(0, 2), 'more families, smaller share each');
  assert.equal(Math.round(familyShare(5 * GB, 2, 30 * GB) + familyShare(25 * GB, 2, 30 * GB)), Math.round(monthlyCost(30 * GB).month), 'shares add up to the month');
  assert.ok(monthlyCost().parts.some(([, v]) => v === 0));
});
