// Getting-started emails (project 0033): the words, kept apart from index.ts so tests can read them.
import type { Email } from './email.ts';
const escH = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const NUDGE_AFTER_H = 2, NUDGE_WITHIN_D = 7;
export function siteNudge(first: string, slug: string): { subject: string; email: Email } {
  const site = `https://${slug}.vatavan.com`, name = `${slug}.vatavan.com`;
  return { subject: `Add your family to ${name} in a few minutes`, email: {
    headline: 'Add your family in a few minutes.', preheader: 'Start with yourself, then tap + for parents, partner and children.',
    button: { label: 'Build your family tree', href: `${site}/#/build` },
    paras: [`Hello ${escH(first)},`,
      `Your family’s website, <a href="${site}">${name}</a>, is ready. The quickest way to fill it: sign in, tap <b>Build the tree</b>, start with yourself, then tap <b>+</b> to add your parents, husband or wife, children, brothers and sisters. No spreadsheet needed, and a 30-second video on the page shows how.`,
      `To sign in, open <a href="${site}">${name}</a> and tap <b>Continue with Google</b>, or type the email address you signed up with. Your website’s address isn’t an email address, so signing in with something like ${escH(slug)}@vatavan.com won’t work.`,
      'Have a big family? You can fill in our spreadsheet instead, on <b>Set up your family</b>, with its own 30-second guide.',
      'If you like Vatavan, please tell another family about it. It helps us more than anything.'] } };
}
export function signupNudge(first: string): { subject: string; email: Email } {
  return { subject: 'Your family’s website is a minute away', email: {
    headline: 'Your family’s website is a minute away.', preheader: 'Choose your web address and we’ll build it.',
    button: { label: 'Choose your web address', href: 'https://vatavan.com/#start' },
    paras: [`Hello ${escH(first)},`,
      'You signed up for Vatavan but didn’t get as far as choosing your website’s address. It takes a minute: open vatavan.com, sign in with this email and pick your address.',
      'Once it’s ready, you can build your family tree right on the site: start with yourself and tap <b>+</b> to add parents, husband or wife and children. No spreadsheet needed.',
      'If you like Vatavan, please tell another family about it.'] } };
}

// ---- setup reminders (project 0034): at most two about an empty tree and two about inviting the family -------------
export const REMIND = { treeDays: [3, 7], inviteDays: [2, 10], gapDays: 3, untilDays: 30 } as const;
export interface RemindState {
  readyAt: string; now: number; people: number; firstPersonAt: string | null; invited: number; joinedOthers: number;
  treeN: number; inviteN: number; remindedAt: string | null; off: boolean;
}
const DAY = 86_400_000;
/** which reminder is due now, if any (pure, for tests) */
export function reminderDue(s: RemindState): { kind: 'tree' | 'invite'; n: 0 | 1 } | null {
  if (s.off) return null;
  const since = (iso: string | null) => (iso ? (s.now - Date.parse(iso)) / DAY : -1);
  if (since(s.readyAt) > REMIND.untilDays) return null;
  if (s.remindedAt && since(s.remindedAt) < REMIND.gapDays) return null;
  if (s.people === 0) {
    const n = s.treeN;
    return n < 2 && since(s.readyAt) >= REMIND.treeDays[n] ? { kind: 'tree', n: n as 0 | 1 } : null;
  }
  if (s.invited > 0 || s.joinedOthers > 0) return null;
  const n = s.inviteN;
  return n < 2 && since(s.firstPersonAt) >= REMIND.inviteDays[n] ? { kind: 'invite', n: n as 0 | 1 } : null;
}

export function treeReminder(first: string, slug: string, n: 0 | 1, optOut: string): { subject: string; email: Email } {
  const site = `https://${slug}.vatavan.com`, name = `${slug}.vatavan.com`;
  if (n === 0) return { subject: `Your family website is waiting for its first person`, email: {
    headline: 'Your family website is waiting.', preheader: 'Add yourself and your parents in two minutes.', optOut,
    button: { label: 'Start the family tree', href: `${site}/#/build` },
    paras: [`Hello ${escH(first)},`,
      `<a href="${site}">${name}</a> is ready, but its family tree is still empty. The easiest start takes two minutes: sign in, tap <b>Build the tree</b>, add yourself, then tap <b>+</b> for your father and mother. A 30-second video on the page shows how.`,
      'Once a few people are in, your relatives can find themselves, add their own details and photos, and see birthdays and family days on the calendar.'] } };
  return { subject: `A quick way to fill ${name}`, email: {
    headline: 'Would a spreadsheet be easier?', preheader: 'Type your family into our template, and we check it before anything is added.', optOut,
    button: { label: 'Open Set up your family', href: `${site}/#/setup` },
    paras: [`Hello ${escH(first)},`,
      `Your family tree on <a href="${site}">${name}</a> is still empty. If tapping in people one by one feels slow, there is another way: on <b>Set up your family</b>, download our spreadsheet template, fill in one row per person with their father, mother and husband or wife, and upload it. We check it and list anything to fix before a single person is added.`,
      'Or start small: just you and your parents is enough for relatives to begin filling in the rest.',
      'This is the last reminder about starting your tree. If you need a hand, reply to this email.'] } };
}

export function inviteReminder(first: string, slug: string, n: 0 | 1, optOut: string): { subject: string; email: Email } {
  const site = `https://${slug}.vatavan.com`, name = `${slug}.vatavan.com`;
  if (n === 0) return { subject: `Your family tree has started. Now invite your family`, email: {
    headline: 'Now bring your family in.', preheader: 'Send one link to your family group and they can ask to join.', optOut,
    button: { label: 'Invite your family', href: `${site}/#/admin/invite` },
    paras: [`Hello ${escH(first)},`,
      `Lovely to see your family tree growing on <a href="${site}">${name}</a>. It comes alive when relatives join: they check their own details, add birthdays and photos, and help fill in the branches you don’t know.`,
      `Two easy ways: on the <b>Invite</b> page, invite people one by one by email, or copy the join link and post it in your family’s WhatsApp group. Anyone who uses the link asks to join, and you approve each one, so only family gets in.`] } };
  return { subject: `Who in your family should see ${name} first?`, email: {
    headline: 'Start with one or two relatives.', preheader: 'A parent, a sibling or a cousin who loves family history.', optOut,
    button: { label: 'Invite a relative', href: `${site}/#/admin/invite` },
    paras: [`Hello ${escH(first)},`,
      `Nobody else has joined <a href="${site}">${name}</a> yet. You don’t need to invite everyone at once: pick one or two relatives who love family stories, a parent, a sibling or a cousin, and send them an invitation from the <b>Invite</b> page, or forward them the join link on WhatsApp.`,
      'Once they’re in, they can help invite the rest of their branch.',
      'This is our last reminder about inviting. If something is getting in the way, just reply and tell us.'] } };
}

/** the "Stop these reminders" link: vatavan.com asks the function, which checks this token */
export const stopLink = (familyId: string, token: string) => `https://vatavan.com/#stop-reminders?f=${familyId}&t=${token}`;
