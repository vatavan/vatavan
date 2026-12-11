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

// ---- setup reminders (project 0034) ----
import { reminderDue, treeReminder, inviteReminder, stopLink, REMIND } from '../project/supabase/functions/vatavan/nudge.ts';
const D = 86_400_000, now = Date.parse('2026-12-20T05:00:00Z');
const ago = (d) => new Date(now - d * D).toISOString();
const base = { readyAt: ago(3), now, people: 0, firstPersonAt: null, invited: 0, joinedOthers: 0, treeN: 0, inviteN: 0, remindedAt: null, off: false };

test('an empty tree gets a reminder on day 3 and day 7, never a third', () => {
  assert.deepEqual(reminderDue({ ...base, readyAt: ago(2) }), null);
  assert.deepEqual(reminderDue(base), { kind: 'tree', n: 0 });
  assert.equal(reminderDue({ ...base, readyAt: ago(5), treeN: 1, remindedAt: ago(2) }), null, 'three days between reminders');
  assert.deepEqual(reminderDue({ ...base, readyAt: ago(7), treeN: 1, remindedAt: ago(4) }), { kind: 'tree', n: 1 });
  assert.equal(reminderDue({ ...base, readyAt: ago(20), treeN: 2, remindedAt: ago(13) }), null);
});

test('a tree nobody was invited to gets two reminders; inviting or a join stops them', () => {
  const t = { ...base, readyAt: ago(5), people: 4, firstPersonAt: ago(2) };
  assert.deepEqual(reminderDue({ ...t, firstPersonAt: ago(1) }), null);
  assert.deepEqual(reminderDue(t), { kind: 'invite', n: 0 });
  assert.deepEqual(reminderDue({ ...t, firstPersonAt: ago(10), inviteN: 1, remindedAt: ago(8) }), { kind: 'invite', n: 1 });
  assert.equal(reminderDue({ ...t, invited: 1 }), null);
  assert.equal(reminderDue({ ...t, joinedOthers: 1 }), null);
  assert.equal(reminderDue({ ...t, firstPersonAt: ago(20), inviteN: 2 }), null);
});

test('stop means stop, and nothing after a month', () => {
  assert.equal(reminderDue({ ...base, off: true }), null);
  assert.equal(reminderDue({ ...base, readyAt: ago(REMIND.untilDays + 1) }), null);
});

test('every reminder is branded, signed by Vatavan, points to the right page and can be stopped', () => {
  const stop = stopLink('11111111-2222-3333-4444-555555555555', 'a'.repeat(32));
  assert.equal(stop, 'https://vatavan.com/#stop-reminders?f=11111111-2222-3333-4444-555555555555&t=' + 'a'.repeat(32));
  const all = [treeReminder('Asha', 'sample-family', 0, stop), treeReminder('Asha', 'sample-family', 1, stop), inviteReminder('Asha', 'sample-family', 0, stop), inviteReminder('Asha', 'sample-family', 1, stop)];
  assert.deepEqual(all.map((m) => m.email.button.href), ['https://sample-family.vatavan.com/#/build', 'https://sample-family.vatavan.com/#/setup', 'https://sample-family.vatavan.com/#/admin/invite', 'https://sample-family.vatavan.com/#/admin/invite']);
  for (const { email } of all) {
    const html = emailHtml(email), text = emailText(email);
    assert.match(html, /email\/border\.png/);
    assert.match(html, /Warmly,<br><b>Vatavan<\/b>/);
    assert.match(html, /Stop them<\/a>/);
    assert.match(text, /Stop them: https:\/\/vatavan\.com\/#stop-reminders/);
    assert.doesNotMatch(html + text, /Venkat|choose a plan|upgrade|offer/i);
  }
});
