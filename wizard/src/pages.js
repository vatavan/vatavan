// The business pages a payment provider's review looks for: About, Contact, Pricing, Cancellation & refunds.
// Plain, accurate words: Vatavan is subscription software that builds and hosts a private website for one family.
import { h } from './ui.js';
import { SIZES, ORDER, FOUNDING_PLACES } from './plans.js';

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
      'A website of your family’s own, at an address like sharma.vatavan.com, built for you in about an hour.',
      'Your family tree across generations, with each person’s details, dates and places.',
      'A family calendar of birthdays, anniversaries, remembrance days and the festivals your family keeps, with reminders by email.',
      'Space for your family’s photographs, stories and notes, visible only to the relatives you invite.',
      'Menus and family words in Indian languages, for 27 traditions.')),
    card('How it works.', ul(
      'You sign up, choose your address and agree to our terms.',
      'We build and host your website. There is nothing to install and no technical setup.',
      'You add your family from our spreadsheet template and invite your relatives.',
      'After a 14-day free trial you choose a yearly or monthly plan to keep the website running.')),
    card('Who we are.', h('p', {}, `Vatavan is run from ${BUSINESS.city}. We build and look after the software; each family owns what it puts on its website. Write to `, mail(BUSINESS.hello), ' with any question.')),
    back(go));
}

export function contactPage(go) {
  return page('Contact us.', 'We usually reply within one working day.',
    card('Write to us.', ul(
      h('span', {}, h('b', {}, 'Questions, help and billing: '), mail(BUSINESS.hello)),
      h('span', {}, h('b', {}, 'Your personal data and privacy requests: '), mail(BUSINESS.privacy)),
      h('span', {}, h('b', {}, 'Security problems: '), mail(BUSINESS.security)))),
    card('Already a customer?', h('p', {}, 'Write from the email you signed up with and tell us your family’s web address, so we can find your account quickly.')),
    back(go));
}

export function pricingPage(go) {
  const row = (z) => { const s = SIZES[z]; return h('tr', {}, h('td', {}, h('b', {}, s.name)), h('td', {}, `Up to ${s.people}`), h('td', {}, s.yearly), h('td', {}, s.monthly)); };
  return page('Pricing.', 'One subscription per family. Every plan includes every feature; the plan follows how many living people are in your family tree. Ancestors don’t count.',
    card('Plans.',
      h('table', { class: 'prices' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Plan'), h('th', {}, 'Living people'), h('th', {}, 'Yearly'), h('th', {}, 'Monthly'))),
        h('tbody', {}, ...ORDER.map(row))),
      h('p', { class: 'small muted' }, 'More than 200 living people? Write to us for a plan. Prices are in Indian rupees and are what you pay: no GST or other tax is added. Yearly plans cost the same as 10 months.')),
    card('Included in every plan.', ul(
      'Your family’s own private website and web address, hosted and kept up to date by us.',
      'Family tree, profiles, family calendar and email reminders.',
      'Photo storage and family notes, for invited relatives only.',
      'Daily backups, security updates and help by email.',
      'Your family’s records emailed to the admin whenever the website closes.')),
    card('Free trial and payment.', ul(
      '14 days free. No card is needed to start, and nothing is charged during the trial.',
      'Choose a plan any time during the trial; the first payment is taken when the trial ends.',
      'No plan by the end of the 14-day trial? On its last day we email you your family’s records and close the website.',
      'Plans renew automatically. You can stop renewing at any time; payments already made are non-refundable (see our cancellation and refund policy).',
      'Your web address can’t be changed once chosen; a different address is a new website and a new subscription.',
      `Founding prices: the first ${FOUNDING_PLACES} families keep these prices for 2 years.`)),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go('signup') }, 'Start your free trial'), h('a', { class: 'btn ghost', href: '/refunds.html' }, 'Cancellation and refunds')));
}

export function refundsPage(go) {
  return page('Cancellation and refunds.', 'Try Vatavan free for 14 days. Once you pay, the payment isn’t refundable. Here is exactly what happens.',
    card('Free trial.', h('p', {}, 'Your first 14 days are free and nothing is charged. Use them to try everything before you decide. If you don’t choose a plan, nothing is ever charged: on the trial’s last day we email the admin the family’s records (the family tree file, a printable tree and every photograph) and delete the website. We keep no copy.')),
    card('Payments are non-refundable.', ul(
      'Each family gets its own dedicated database and servers, set up and paid for by us when you subscribe. That cost can’t be recovered, so we don’t refund payments once they are made, in full or in part.',
      'This applies to yearly and monthly plans, to unused time, and to a website closed before the end of a paid period.',
      'The one exception: if we charged you by mistake, or charged twice for the same period, we refund the extra amount in full, to the card, UPI account or bank account you paid with, usually within 5–7 working days. Write to ' + BUSINESS.hello + ' with your family’s web address and the date of the charge.')),
    card('Cancelling.', ul(
      'Stop renewing at any time from Your plan on vatavan.com, or write to ' + BUSINESS.hello + '.',
      'Your website keeps working until the end of the period you have paid for. You won’t be charged again.',
      'You can also delete your family’s website yourself (Privacy → Delete your family’s website). We email the admin the family’s records first; payments already made aren’t refunded.')),
    card('Your web address is permanent.', ul(
      'The web address you choose (for example sharma.vatavan.com) can’t be renamed or changed later.',
      'If you want a different address, that is a new website with its own subscription, paid in full. Payments made for the old address aren’t moved, credited or refunded.')),
    card('If your plan ends.', h('p', {}, 'When a plan ends (a payment fails, or you stopped renewing and the paid period is over), we email the admin and keep the website open for 7 more days to renew. If it isn’t renewed, we email the admin the family’s records (the family tree file, a printable tree and every photograph) and delete the website, its database and its backups. We keep no copy.')),
    back(go));
}
