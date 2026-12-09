// The plan comparison chart (wizard/src/compare.js) must say what the family sites enforce.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPARE, compareHtml } from '../wizard/src/compare.js';
import { PLANS, PAID_FEATURES, LIFETIME_FEATURES } from '../wizard/src/plans.js';

const rows = COMPARE.flatMap((g) => g.rows);
const find = (key) => rows.find(([f]) => f.toLowerCase().includes(key));

test('every paid feature in the plan list is marked paid-only in the chart', () => {
  const paidOnly = rows.filter(([, free, family, life]) => free === false && family && life).map(([f]) => f.toLowerCase());
  for (const key of ['writing help', 'voice to text', 'gedcom', 'colour themes', 'star birthdays', 'family health']) {
    assert.ok(paidOnly.some((f) => f.includes(key)), `${key} should be Family and Lifetime only`);
    assert.ok(PAID_FEATURES.some((f) => f.toLowerCase().includes(key.split(' ')[0])), `${key} is in PAID_FEATURES`);
  }
});
test('Free gets a taste of events, letters and the slideshow (0081)', () => {
  assert.deepEqual(find('family events').slice(1), ['One at a time', 'No limit', 'No limit']);
  assert.equal(find('letters')[1], 'Reply when written to');
  assert.equal(find('slideshow')[1], 'One photo');
});
test('Lifetime alone has its own web address and the print-shop file', () => {
  for (const key of ['own web address', 'print-shop']) {
    const r = find(key);
    assert.deepEqual(r.slice(1), [false, false, true], key);
    assert.ok(LIFETIME_FEATURES.some((f) => f.toLowerCase().includes(key.split(' ')[0])), `${key} is in LIFETIME_FEATURES`);
  }
});
test('higher plans never have less; Free never has more', () => {
  for (const [f, free, family, life] of rows) {
    assert.ok(life !== false, `${f}: Lifetime includes it`);
    if (family === true) assert.ok(life === true, f);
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
