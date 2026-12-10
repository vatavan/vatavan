// vatavan.com's account page: what each family card says, from counts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familySummary, totals } from '../wizard/src/account.js';

const row = (o = {}) => ({ slug: 'sample', family_name: 'Sample', status: 'ready', created_at: '2026-12-01T00:00:00Z', ready_at: '2026-12-01T00:01:00Z', shared: true, demo: false,
  stats: { plan: 'free', quota_gb: 2, domain: null, people: 12, living: 9, people_7d: 3, members: 4, joined: 3, joined_7d: 0, active_30d: 2, invites_open: 2, photos: 5, photo_bytes: 536870912, notes: 1, events_ahead: 0, last_seen: '2026-12-09T10:00:00Z' }, renewal: null, ...o });

test('a Free family: six tiles, this week’s growth and photo space', () => {
  const v = familySummary(row(), new Date('2026-12-10T10:00:00Z').getTime());
  assert.equal(v.planName, 'Free');
  assert.equal(v.tiles.length, 6);
  assert.match(v.tiles[0].sub, /\+3 this week/);
  assert.match(v.tiles[1].sub, /2 invited/);
  assert.match(v.tiles[2].sub, /yesterday/);
  assert.match(v.tiles[3].sub, /512 MB of 2 GB/);
  assert.equal(v.pct, 25);
  assert.equal(v.url, 'https://sample.vatavan.com');
});

test('Lifetime with its own web address opens at that address', () => {
  const v = familySummary(row({ stats: { ...row().stats, plan: 'lifetime', quota_gb: 25, domain: 'ourfamily.com' } }));
  assert.equal(v.planName, 'Lifetime');
  assert.equal(v.url, 'https://ourfamily.com');
  assert.equal(v.domain, 'ourfamily.com');
});

test('Family plan shows when it renews or ends', () => {
  const v = familySummary(row({ stats: { ...row().stats, plan: 'family' }, renewal: { status: 'cancelling', until: '2027-12-01T00:00:00Z' } }));
  assert.match(v.planLine, /^Ends /);
});

test('an empty tree gets the Build the tree nudge; totals add up', () => {
  assert.equal(familySummary(row({ stats: { ...row().stats, people: 1 } })).empty, true);
  assert.deepEqual(totals([row(), row()]), { sites: 2, people: 24, joined: 6, photos: 10 });
});
