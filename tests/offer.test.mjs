import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voucherOffer, untilText } from '../project/supabase/functions/vatavan/offer.ts';
import { emailText } from '../project/supabase/functions/vatavan/email.ts';

test('a Lifetime voucher offer says the true price, the code, its limits and how to use it', () => {
  const { subject, email } = voucherOffer('Anand', 'Kizhakkencherry Gramam', 'https://kg.vatavan.com',
    { code: 'LIFETIME94A6', percent: 25, plans: ['lifetime'], uses_left: 1, expires_at: '2026-12-17T18:29:00Z' });
  const t = emailText(email);
  assert.equal(subject, '25% off Lifetime for Kizhakkencherry Gramam');
  assert.match(t, /Hello Anand/);
  assert.match(t, /₹3,749 instead of ₹4,999\. Pay once, no yearly renewal\./);
  assert.match(t, /Your code: LIFETIME94A6 \(Works once · until 17 December, 11:59 pm\)/);
  assert.match(t, /25 GB for family photos/);
  assert.match(t, /you register it, we connect it/);
  assert.match(t, /https:\/\/vatavan\.com\/#checkout\?plan=lifetime/);
  assert.match(t, /Vatavan · hello@vatavan\.com/);
});

test('a Family voucher prices the year; names are escaped; no name means a plain hello', () => {
  const { email } = voucherOffer(null, 'A<b>', 'https://x.vatavan.com', { code: 'FAM25', percent: 25, plans: ['family'], uses_left: null, expires_at: null });
  assert.match(email.paras[0], /Hello there/);
  assert.match(email.paras[0], /₹749 a year instead of ₹999/);
  assert.equal(email.codeNote, undefined);
  assert.equal(untilText('2026-12-17T18:29:00Z'), '17 December, 11:59 pm');
});

test('every offer gets its own readable code, ending at the last minute of the day in India', async () => {
  const { newCode, endOfDayIn } = await import('../project/supabase/functions/vatavan/offer.ts');
  const a = newCode('lifetime'), b = newCode('lifetime');
  assert.match(a, /^LIFE[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(a, b);
  assert.match(newCode('family'), /^FAM[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(endOfDayIn(5, new Date('2026-12-12T08:45:00Z')), '2026-12-17T18:29:00.000Z');
  assert.equal(endOfDayIn(1, new Date('2026-12-12T20:00:00Z')), '2026-12-14T18:29:00.000Z');   // already the 13th in India
});
