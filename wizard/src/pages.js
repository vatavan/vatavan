// The business pages a payment provider's review looks for: About, Contact, Pricing, Cancellation & refunds.
// Plain, accurate words: Vatavan is subscription software that builds and hosts a private website for one family.
import { INSTAGRAM } from './seo/links.js';
import { h } from './ui.js';
import { PLANS, ORDER, STORAGE_PACK, SUPPORT } from './plans.js';
import { compareTable } from './compare.js';

export const BUSINESS = {
  name: 'Vatavan',
  what: 'Vatavan is subscription software (software as a service) that builds and hosts a private website for one family: its family tree, records, calendar and reminders.',
  city: 'India',
  hello: 'hello@vatavan.com', privacy: 'privacy@vatavan.com', security: 'security@vatavan.com',
};
const mail = (a) => h('a', { href: 'mailto:' + a }, a);
const page = (title, lead, ...cards) => h('section', { class: 'legal' }, h('h1', {}, title), lead ? h('p', { class: 'lead' }, lead) : null, ...cards);
const card = (title, ...kids) => h('div', { class: 'card' }, h('h2', {}, title), ...kids);
const ul = (...items) => h('ul', {}, items.map((i) => h('li', {}, i)));
const back = (go) => h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go('') }, 'Back to the start'), h('button', { class: 'btn ghost', onclick: () => go('pricing') }, 'See pricing'));

export function aboutPage(go) {
  return page('About Vatavan.', BUSINESS.what,
    card('What you get.', ul(
      'A website of your family’s own, at an address like sharma.vatavan.com, ready in a minute.',
      'Your family tree across generations, with each person’s details, dates and places.',
      'A family calendar of birthdays, anniversaries, remembrance days and the festivals your family keeps, with reminders by email.',
      'A private archive for your family’s photographs and history, seen only by the relatives you invite or approve.',
      'Family words in Indian languages, for 28 traditions; the website itself is in English.')),
    card('How it works.', ul(
      'You sign up, choose your address and agree to our terms.',
      'We build and host your website. There is nothing to install and no technical setup.',
      'You add your family by tapping on the website, or from our spreadsheet template, and invite your relatives.',
      'Start free. If you need more storage, choose Family (₹999 a year) or Lifetime (₹4,999 once).')),
    card('Who we are.', h('p', {}, `Vatavan is run from ${BUSINESS.city}. We build and look after the software; each family owns what it puts on its website. Write to `, mail(BUSINESS.hello), ' with any question.')),
    back(go));
}

export function contactPage(go) {
  return page('Contact us.', 'We usually reply within one working day.',
    card('Write to us.', ul(
      h('span', {}, h('b', {}, 'Questions, help and billing: '), mail(BUSINESS.hello)),
      h('span', {}, h('b', {}, 'Your personal data and privacy requests: '), mail(BUSINESS.privacy)),
      h('span', {}, h('b', {}, 'Security problems: '), mail(BUSINESS.security)))),
    card('Follow along.', h('p', {}, 'Family words, questions to ask your grandparents and news about Vatavan, on Instagram: ', h('a', { href: INSTAGRAM.href, rel: 'me noopener' }, INSTAGRAM.handle), '. For help with your account, please write to us by email.')),
    card('Already a customer?', h('p', {}, 'Write from the email you signed up with and tell us your family’s web address, so we can find your account quickly.')),
    back(go));
}

export function pricingPage(go) {
  const row = (id) => { const p = PLANS[id]; return h('tr', {}, h('td', {}, h('b', {}, p.name)), h('td', {}, `${p.gb} GB`), h('td', {}, p.per ? `${p.price} ${p.per}` : p.price)); };
  return page('Pricing.', 'Free to start, for as many relatives as your family has. Family and Lifetime add more features and more storage.',
    card('Plans.',
      h('table', { class: 'prices' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Plan'), h('th', {}, 'Storage'), h('th', {}, 'Price'))),
        h('tbody', {}, ...ORDER.map(row))),
      h('p', { class: 'small muted' }, `More storage on Family or Lifetime: ${STORAGE_PACK.price} ${STORAGE_PACK.per} for each ${STORAGE_PACK.gb} GB. Prices are in Indian rupees and are what you pay: no GST or other tax is added.`)),
    card('Compare the plans.', compareTable()),
    card('Always included.', ul(
      'Your family’s own private website and web address, hosted and kept up to date by us.',
      'Family tree, profiles, family calendar and email reminders.',
      'A private archive of photographs and family history, for your family only.',
      'Daily backups, security updates and help by email.',
      'Your family’s records emailed to the admin if the website is ever deleted.')),
    card('Paying.', ul(
      'Free has no time limit and needs no card.',
      `Any family can give Vatavan a one-time gift (₹${SUPPORT.min} to ₹${SUPPORT.max.toLocaleString('en-IN')}) from Admin → Plan on its website. A gift doesn’t change the plan.`,
      'Family renews every year. Stop renewing any time; when the paid year ends, the website goes back to Free. Nothing is deleted.',
      'Lifetime is paid once and never renews.',
      'Sometimes we hand out vouchers that take 10% off Family or Lifetime.',
      'Payments already made are non-refundable (see our cancellation and refund policy).',
      'Your web address can’t be changed once chosen; a different address is a new website.')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go('signup') }, 'Start free'), h('a', { class: 'btn ghost', href: '/refunds' }, 'Cancellation and refunds')));
}

export function refundsPage(go) {
  return page('Cancellation and refunds.', 'Vatavan is free to start. Once you pay, the payment isn’t refundable. Here is exactly what happens.',
    card('Free to start.', h('p', {}, 'The Free plan has the essentials and no time limit, and nothing is ever charged on it. Use it as long as you like before you decide whether to pay.')),
    card('Payments are non-refundable.', ul(
      'We don’t refund payments once they are made, in full or in part: Family, Lifetime, extra storage and support payments alike.',
      'This applies to unused time, and to a website deleted before the end of a paid year.',
      'The one exception: if we charged you by mistake, or charged twice for the same thing, we refund the extra amount in full, to the card, UPI account or bank account you paid with, usually within 5–7 working days. Write to ' + BUSINESS.hello + ' with your family’s web address and the date of the charge.')),
    card('Cancelling.', ul(
      'Stop renewing Family or extra storage at any time from Your plan on vatavan.com, or write to ' + BUSINESS.hello + '.',
      'It keeps working until the end of the year you have paid for. You won’t be charged again, and the website goes back to Free.',
      'Nothing is deleted when a plan ends. If your records take more storage than Free gives, they all stay; new uploads wait until there’s room.',
      'You can also delete your family’s website yourself (Privacy → Delete your family’s website). We email the admin the family’s records first; payments already made aren’t refunded.')),
    card('Your web address is permanent.', ul(
      'The web address you choose (for example sharma.vatavan.com) can’t be renamed or changed later.',
      'If you want a different address, that is a new website. Payments made for the old address aren’t moved, credited or refunded.')),
    back(go));
}
