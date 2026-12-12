// The shared sign-in for hosted family sites: notes signed by api.vatavan.com (project/api/src/broker.ts) are accepted by a
// family's helper (reminders/src/broker.ts) only when genuine, meant for that site, answering its own request and fresh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signAssertion, publicJwk, BROKER_ISSUER, SLUG } from '../project/api/src/broker.ts';
import { checkNote } from '../reminders/src/broker.ts';

const SECRET = 'made-up-signup-key-for-tests-only-0123456789';
const site = 'https://kumar.vatavan.com';
const ok = (x) => ({ publicKeyX: x, issuer: BROKER_ISSUER, sites: [site], state: 'st-1234567890abcdef' });

test('a genuine note signs the person in', async () => {
  const { x } = await publicJwk(SECRET);
  const note = await signAssertion(SECRET, { aud: site, email: 'Asha@Gmail.com', p: 'google', st: 'st-1234567890abcdef' });
  assert.deepEqual(await checkNote(note, ok(x)), { email: 'asha@gmail.com', site });
});

test('notes are refused when forged, for another site, for another request or stale', async () => {
  const { x } = await publicJwk(SECRET);
  const other = await publicJwk('another-key-entirely-for-tests');
  const note = await signAssertion(SECRET, { aud: site, email: 'asha@gmail.com', p: 'google', st: 'st-1234567890abcdef' });
  assert.equal((await checkNote(note, ok(other.x))).error, 'bad_signature');
  const elsewhere = await signAssertion(SECRET, { aud: 'https://sharma.vatavan.com', email: 'asha@gmail.com', p: 'google', st: 'st-1234567890abcdef' });
  assert.equal((await checkNote(elsewhere, ok(x))).error, 'bad_audience');
  assert.equal((await checkNote(note, { ...ok(x), state: 'someone-elses-request' })).error, 'bad_state');
  assert.equal((await checkNote(note, { ...ok(x), now: Date.now() + 5 * 60_000 })).error, 'expired');
  const [p, s] = note.split('.');
  const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), email: 'attacker@gmail.com' })).toString('base64url');
  assert.equal((await checkNote(`${tampered}.${s}`, ok(x))).error, 'bad_signature');
});

test('the key is stable for the same secret', async () => {
  assert.equal((await publicJwk(SECRET)).x, (await publicJwk(SECRET)).x);
});

test('the build job writes a family config with no addresses or keys of its own', async () => {
  const { familyConfig } = await import('../scripts/hosted-job.mjs');
  const c = familyConfig({ familyName: 'Our Family', admin: { name: 'x' }, siteUrl: 'https://ourfamily.example' },
    { slug: 'kumar', family_name: 'Kumar Parivar', community: 'tamil', admin_email: 'asha@gmail.com', admin_name: 'Asha Kumar' });
  assert.equal(c.familyName, 'Kumar Parivar'); assert.equal(c.admin.shortName, 'Asha'); assert.equal(c.community, 'tamil');
  assert.ok(!JSON.stringify(c).includes('asha@gmail.com'));
});

test('a long family name is shortened for the home screen, never refused', async () => {
  const { shortName, familyConfig } = await import('../scripts/hosted-job.mjs');
  assert.equal(shortName('Sharmas'), 'Sharmas');
  assert.equal(shortName('Kizhakkencherry Gramam'), 'Kizhakkencherry Gramam');
  assert.equal(shortName('Rao Family of Mysuru and Bengaluru'), 'Rao');
  assert.equal([...shortName('Ramachandrapuramkutumbadevarahalli')].length, 30);
  assert.ok([...familyConfig({ admin: {} }, { family_name: 'Ramachandrapuram', admin_name: 'A' }).appName].length <= 30);
});

test('the shared sign-in accepts two-letter family addresses that Vatavan gives (kg), not odd ones', () => {
  for (const ok of ['kg', 'sharma', 'rao-kutumba']) assert.ok(SLUG.test(ok), ok);
  for (const bad of ['k', '9k', 'k-', 'a--b', 'KG']) assert.ok(!SLUG.test(bad), bad);
});
