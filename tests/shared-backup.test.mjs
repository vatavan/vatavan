import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestPrefix, lifecycleRules, KEEP_DAYS, PART } from '../scripts/shared-backup.mjs';

test('the newest complete backup is picked, never a half-uploaded one', () => {
  const keys = ['db/2026-12-04T2030Z/part-000', 'db/2026-12-04T2030Z/manifest.json', 'db/2026-12-05T2030Z/part-000', 'db/2026-12-05T2030Z/manifest.json',
    'db/2026-12-06T2030Z/part-000', 'photos/2026-12-07T2030Z/manifest.json'].map((key) => ({ key, size: 1 }));
  assert.equal(newestPrefix(keys, 'db'), 'db/2026-12-05T2030Z');
  assert.equal(newestPrefix(keys, 'photos'), 'photos/2026-12-07T2030Z');
  assert.equal(newestPrefix([], 'db'), null);
});

test('backups are kept 30 days, in parts under the upload limit', () => {
  assert.equal(KEEP_DAYS, 30);
  const r = lifecycleRules().rules[0];
  assert.equal(r.deleteObjectsTransition.condition.maxAge, 30 * 86400);
  assert.ok(PART < 100 * 1024 * 1024);
});
