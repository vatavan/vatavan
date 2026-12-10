// Getting-started emails (project 0033): branded like every Vatavan email, signed by Vatavan, with the right links.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUDGE_AFTER_H, NUDGE_WITHIN_D, siteNudge, signupNudge } from '../project/supabase/functions/vatavan/nudge.ts';
import { emailHtml, emailText } from '../project/supabase/functions/vatavan/email.ts';

test('a website still empty 2 hours after it is ready gets one email, within a week', () => {
  assert.equal(NUDGE_AFTER_H, 2);
  assert.equal(NUDGE_WITHIN_D, 7);
});

test('the website email points to Build the tree and explains signing in', () => {
  const { subject, email } = siteNudge('Asha', 'sample-family');
  assert.match(subject, /sample-family\.vatavan\.com/);
  assert.equal(email.button.href, 'https://sample-family.vatavan.com/#/build');
  const text = emailText(email);
  assert.match(text, /Build the tree/);
  assert.match(text, /Continue with Google/);
  assert.match(text, /isn’t an email address/);
  assert.match(text, /tell another family/);
});

test('every getting-started email carries the Vatavan look and is signed by Vatavan, never a person', () => {
  for (const { email } of [siteNudge('Asha', 'sample-family'), signupNudge('Asha')]) {
    const html = emailHtml(email);
    assert.match(html, /email\/border\.png/);
    assert.match(html, /email\/thoranam\.png/);
    assert.match(html, /email\/logo\.png/);
    assert.match(html, /Warmly,<br><b>Vatavan<\/b>/);
    assert.doesNotMatch(html + emailText(email), /Venkat/);
  }
});

test('names are escaped', () => {
  const { email } = siteNudge('<b>x</b>', 'sample-family');
  assert.doesNotMatch(emailHtml(email), /<b>x<\/b>/);
});

test('the sign-up reminder sends people to choose their address', () => {
  const { email } = signupNudge('Asha');
  assert.equal(email.button.href, 'https://vatavan.com/#start');
});
