// The plan comparison chart (wizard/src/compare.js) must say what the family sites enforce.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPARE, compareHtml } from '../wizard/src/compare.js';
import { PLANS, PAID_FEATURES } from '../wizard/src/plans.js';

const rows = COMPARE.flatMap((g) => g.rows);
const paidOnly = rows.filter(([, free, family, life]) => free === false && family && life).map(([f]) => f.toLowerCase());

test('every paid feature in the plan list is marked paid-only in the chart', () => {
  for (const key of ['letters', 'events', 'writing help', 'voice to text', 'gedcom', 'colour themes']) {
    assert.ok(paidOnly.some((f) => f.includes(key)), `${key} should be Family and Lifetime only`);
    assert.ok(PAID_FEATURES.some((f) => f.toLowerCase().includes(key.split(' ')[0])), `${key} is in PAID_FEATURES`);
  }
});
test('Family and Lifetime have everything; Free never has more', () => {
  for (const [f, free, family, life] of rows) {
    assert.ok(family !== false && life !== false, `${f}: paid plans include it`);
    if (free === true) assert.ok(family === true && life === true, f);
  }
});
test('storage and prices come from the plans', () => {
  const html = compareHtml();
  for (const id of ['free', 'family', 'lifetime']) {
    assert.ok(html.includes(`${PLANS[id].gb} GB`));
    assert.ok(html.includes(PLANS[id].price));
  }
});
