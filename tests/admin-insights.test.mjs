// vatavan.com #admin → Sign-ups and visits: the chart window and the journey cards (made-up rows only)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartDays, insights } from '../wizard/src/admin.js';

test('charts start just before the first sign-up or view: at least 14 days, at most 60', () => {
  const today = new Date('2026-12-12T06:00:00Z');
  assert.equal(chartDays([[], []], today), 14);
  assert.equal(chartDays([[{ day: '2026-12-10' }], []], today), 14);
  assert.equal(chartDays([[{ day: '2026-12-03' }], [{ day: '2026-11-24' }]], today), 20);
  assert.equal(chartDays([[{ day: '2026-01-01' }], []], today), 60);
});

test('the journey counts each step once, leaves the demo out, and sorts trees by size', () => {
  const site = (slug, extra = {}) => ({ slug, status: 'ready', demo: false, paid: false, community: 'hindi', ...extra });
  const s = {
    recent: [
      { verified_at: null, site: null, community: null },
      { verified_at: 'x', site: null, community: 'tamil' },
      { verified_at: 'x', site: site('a') },
      { verified_at: 'x', site: site('b', { paid: true }) },
      { verified_at: 'x', site: site('demo', { demo: true }) },
    ],
    shared: { counts: [{ slug: 'a', people: 0, joined: 1 }, { slug: 'b', people: 140, joined: 12 }, { slug: 'demo', people: 29, joined: 14 }] },
    views_by_day: [{ day: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), page: 'home', n: 5 }],
  };
  const r = insights(s);
  assert.deepEqual(r.funnel.map((x) => x[1]), [4, 3, 2, 2, 1, 1, 1]);
  assert.deepEqual(r.trad, { tamil: 1, hindi: 2 });
  assert.equal(r.unchosen, 1);
  assert.equal(r.size['Empty so far'], 1);
  assert.equal(r.size['Over 100 people'], 1);
  assert.equal(r.pages['Front page'], 5);
});
