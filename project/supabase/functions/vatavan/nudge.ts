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
