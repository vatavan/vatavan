// "Continue with …" on vatavan.com: the checks that decide whether a provider's ID token is accepted (project/api/src/oauth.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verified } from '../project/api/src/oauth.ts';

const now = 1_800_000_000;
const base = { aud: 'app', exp: now + 300, nonce: 'n1' };
test('Google: verified email and name accepted', () => {
  assert.deepEqual(verified('google', { ...base, iss: 'https://accounts.google.com', email: 'Asha@Example.com', email_verified: true, name: 'Asha Rao' }, 'app', 'n1', now), { email: 'asha@example.com', name: 'Asha Rao' });
});
test('refused: unverified, wrong audience, wrong nonce, expired, wrong issuer', () => {
  const g = { ...base, iss: 'https://accounts.google.com', email: 'a@b.co', email_verified: true };
  assert.deepEqual(verified('google', { ...g, email_verified: false }, 'app', 'n1', now), { error: 'unverified' });
  assert.deepEqual(verified('google', g, 'other', 'n1', now), { error: 'bad_audience' });
  assert.deepEqual(verified('google', g, 'app', 'x', now), { error: 'bad_nonce' });
  assert.deepEqual(verified('google', { ...g, exp: now - 600 }, 'app', 'n1', now), { error: 'expired' });
  assert.deepEqual(verified('google', { ...g, iss: 'https://evil.example' }, 'app', 'n1', now), { error: 'bad_issuer' });
});
test('Microsoft: personal accounts only', () => {
  const msa = { ...base, iss: 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0', tid: '9188040d-6c67-4c5b-b112-36a304b66dad', email: 'r@outlook.com', given_name: 'Ravi', family_name: 'K' };
  assert.deepEqual(verified('microsoft', msa, 'app', 'n1', now), { email: 'r@outlook.com', name: 'Ravi K' });
  assert.deepEqual(verified('microsoft', { ...msa, iss: 'https://login.microsoftonline.com/some-company/v2.0', tid: 'some-company' }, 'app', 'n1', now), { error: 'work_account' });
});
test('Yahoo: verified, or a Yahoo address when the claim is missing', () => {
  const y = { ...base, iss: 'https://api.login.yahoo.com', email: 'm@yahoo.co.in' };
  assert.equal(verified('yahoo', y, 'app', 'n1', now).email, 'm@yahoo.co.in');
  assert.deepEqual(verified('yahoo', { ...y, email: 'm@gmail.com' }, 'app', 'n1', now), { error: 'unverified' });
});
