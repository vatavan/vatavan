// Sign-up before setup, and the privacy note for it.
import { h, people } from './ui.js';
import { me, forget, API, myFamily, deleteFamilyCode, deleteFamily, familyStatus, emailCode, emailConfirm } from './api.js';
import { TRADITIONS } from './landing.js';
export const CONSENT = 'I agree that Vatavan keeps these details to build and run my family’s website and to contact me about it. I can delete them any time.';

const PROVIDERS = [['google', 'Google'], ['microsoft', 'Microsoft'], ['yahoo', 'Yahoo']];   // colours in style.css (.p-google …): no inline styles under our CSP
export const SIGNIN_ERRORS = {
  consent: 'Please tick the box to agree first.', cancelled: 'Sign-in was cancelled. Try again, or use your email below.',
  work_account: 'Please use a personal Microsoft account (Outlook, Hotmail or Live), or another option.',
  unverified: 'That account’s email isn’t verified. Please try another option.', no_email: 'That account didn’t share an email. Please try another option.',
  not_ready: 'That sign-in option isn’t switched on yet. Please use your email below.',
};

export function signupPage(go, onSigned, notice = '') {
  const f = { country: 'India', family_size: '' };
  const err = h('p', { class: 'bad', role: 'alert' }, notice);
  // the same agreement covers both ways in, so ticking either box ticks the other
  const sync = (e) => document.querySelectorAll('input[name=quick-consent], input[name=consent]').forEach((x) => { x.checked = e.target.checked; });
  const quickTick = h('input', { type: 'checkbox', name: 'quick-consent', onchange: sync });
  const quick = h('div', { class: 'card quick' },
    h('h3', {}, 'The quickest way.'),
    h('p', { class: 'hint' }, 'Use an account you already have. We only get your name and email.'),
    h('label', { class: 'tick consent' }, quickTick, h('span', {}, CONSENT, ' ', h('a', { href: '#privacy' }, 'What we keep.'))),
    h('div', { class: 'providers' }, PROVIDERS.map(([id, name]) => h('button', { type: 'button', class: `btn provider p-${id}`, onclick: () => {
      err.textContent = '';
      if (!quickTick.checked) { err.textContent = SIGNIN_ERRORS.consent; quickTick.focus(); return; }
      const q = new URLSearchParams({ consent: '1', family: f.family_name || '', community: f.community || '' });
      location.href = `${API}/oauth/${id}/start?${q}`;
    } }, h('span', { class: 'pmark', 'aria-hidden': 'true' }, name[0]), `Continue with ${name}`))),
    err.textContent ? err : null);
  // just an email: we send a 6-digit code (the email also has it in its subject), and the code signs this browser in
  let email = '';
  const emailIn = h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: 200, inputmode: 'email', spellcheck: 'false', placeholder: 'name@gmail.com', oninput: (e) => { email = e.target.value.trim(); } });
  const codeIn = h('input', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]{6}', placeholder: '6-digit code' });
  const btn = h('button', { class: 'btn big', type: 'submit' }, 'Email me a code');
  const step2 = h('div', { class: 'codestep', hidden: true },
    h('p', { class: 'say' }),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Your code'), codeIn),
    h('button', { type: 'button', class: 'tlink small', onclick: () => { step2.hidden = true; btn.textContent = 'Email me a code'; emailIn.disabled = false; emailIn.focus(); } }, 'Use another email'));
  let sent = false;
  const form = h('form', { class: 'card signup', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!sent || step2.hidden) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { err.textContent = 'Please check your email address, e.g. name@gmail.com.'; emailIn.focus(); return; }
      if (!form.querySelector('[name=consent]').checked) { err.textContent = SIGNIN_ERRORS.consent; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try { await emailCode(email, true); } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Email me a code'; return; }
      sent = true; btn.disabled = false; btn.textContent = 'Continue'; emailIn.disabled = true;
      step2.querySelector('.say').textContent = `We’ve emailed a 6-digit code to ${email}. It works for 15 minutes.`;
      step2.hidden = false; setTimeout(() => codeIn.focus(), 50);
      return;
    }
    if (!/^\d{6}$/.test(codeIn.value.trim())) { err.textContent = 'Type the 6 digits from the email.'; codeIn.focus(); return; }
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const r = await emailConfirm(email, codeIn.value.trim());
      onSigned(r.community || '');
      go('start', r.family_name ? 'Welcome back. Let’s carry on.' : 'You’re signed in. Let’s set up your family’s website.');
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Continue'; }
  } },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Your email'), emailIn, h('span', { class: 'hint' }, 'We’ll email you a code. No password to remember.')),
    // people never see or fill this; bots do
    h('label', { class: 'hp', 'aria-hidden': 'true' }, 'Website', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
    h('label', { class: 'tick consent' }, h('input', { type: 'checkbox', name: 'consent', onchange: sync }), h('span', {}, CONSENT, ' ', h('a', { href: '#privacy' }, 'What we keep.'))),
    step2, err,
    h('div', { class: 'row' }, btn),
  );
  return h('section', { class: 'signup-page' },
    h('div', { class: 'split' },
      h('div', {},
        h('h1', { class: 'h2' }, 'Let’s set up your family.'),
        h('p', { class: 'lead' }, 'Sign in with Google, Microsoft or Yahoo, or with just your email. Then choose your web address, and your website is ready in a minute.'),
        quick,
        h('p', { class: 'or' }, h('span', {}, 'or use your email')),
        form),
      h('aside', { class: 'aside' },
        h('div', { class: 'card t-marigold' }, h('h3', {}, 'What happens next.'),
          h('ol', {}, h('li', {}, 'Choose your family’s web address.'), h('li', {}, 'Tick a few promises.'), h('li', {}, 'Your website is ready, on the Free plan.'))),
        h('div', { class: 'card' }, h('h3', {}, 'Already signed up?'), h('p', {}, 'Sign in the same way again. Nothing is changed.')),
      )),
  );
}

const UPDATED = '6 December 2026';
const CONTACT = 'privacy@vatavan.com';
const doc = (title, ...cards) => h('section', { class: 'legal' }, h('h1', {}, title), h('p', { class: 'muted' }, `Last updated ${UPDATED}.`), ...cards);
const card = (title, ...kids) => h('div', { class: 'card' }, h('h2', {}, title), ...kids);
const ul = (...items) => h('ul', {}, items.map((i) => h('li', {}, i)));
const mail = (a = CONTACT) => h('a', { href: 'mailto:' + a }, a);
const item = (what, why) => h('li', {}, h('b', {}, what), ' ', why);

export function privacyPage(go) {
  const s = me();
  const msg = h('p', { class: 'good', role: 'status' });
  return doc('Privacy notice.',
    h('p', { class: 'lead' }, 'Vatavan is subscription software that builds and hosts a private website for one family: its family tree, records, calendar and reminders. This page says, in plain words, what we keep about you, why, how it runs, how long we keep it, and what you can ask us to do. We ask for your agreement before we keep anything, and you can take it back as easily as you gave it.'),

    card('Who we are.', h('p', {}, 'Vatavan, India, provides the software and hosting, decides how the details on this page are used and is responsible for them. Questions, requests or complaints go to our grievance officer at ', mail(), '. Ask us and we’ll send you this notice in Hindi, Tamil or any other language of the Indian Constitution’s Eighth Schedule.')),

    card('What we keep when you sign up, and why.',
      h('ul', {},
        item('Your name and email.', 'To set up your family’s website, make you its first admin, and write to you about it, including one short email with tips if your family tree is still empty a couple of hours after your website is ready.'),
        item('Your family’s name, traditions, city, country and roughly how many living people are in your tree, if you give them.', 'To name the site, set up its festivals and family words, and suggest the right plan.'),
        item('The web address you choose, and the promises you ticked, with the date.', 'To build the site at that address, and as a record of what you agreed to.'),
        item('How far you got (for example “chose an address”).', 'To help people who get stuck.'),
        item('How many people opened each page each day.', 'A count only, with nothing that identifies you.'),
        item('If you continue with Google, Microsoft or Yahoo:', 'they give us your name and verified email, nothing else. For those few minutes one small cookie on api.vatavan.com checks the sign-in came back to the same browser; it holds a random code (and the family name you typed, if any) and is deleted within 10 minutes.')),
      h('p', {}, 'Your browser also remembers your sign-up so you don’t have to sign up again. We set no other cookies and use no advertising or tracking tools, so there is nothing to accept or decline.')),

    card('Your family’s website.', ul(
      'Each family has its own private website. Its records are walled off from every other family’s. Nobody outside the family can see it, and nobody joins without the family’s approval.',
      'Only relatives your family invites, or approves when they ask to join, can get in. When each relative joins, they agree for themselves to what the site keeps, and decide who sees each of their details: the whole family, close family or only them.',
      'A living relative’s details are shown to others only while their agreement stands. They can take it back at any time under My privacy on the site, and their details are hidden at once.',
      'The family’s records (names, relationships, dates, places, photographs and notes on the family history) are stored only to run that family’s website: never sold, never used for advertising, never used to train AI.',
      'Our team looks at a family’s data only when the family’s admin asks us for help, or to keep the site safe and working. Every change on a family site is recorded, so the family can see who changed what.',
      'When a relative uses Suggest an idea on a family site, we receive the idea and which family it came from. If we take it up, we describe it on the ideas board in our own words, never with anyone’s name.',
      'The family site’s helper (the sparkle button) answers from the website’s own help pages. What a relative asks it is never kept and never sent with anyone’s details.')),

    card('Children.', ul(
      'A child’s details are shown to the family only after a parent agrees, and a parent checks anything a child adds before others see it.',
      'We never keep a child’s phone number or postal address. A child with their own login signs in with an email address, used only for signing in and never shown to anyone.',
      'Children are never tracked, shown as online, profiled or shown advertising.')),

    card('Paying for your plan.', ul(
      'Payments go through Razorpay. Your card, UPI and bank details go only to Razorpay; we never see or keep them.',
      'We keep your plan, the dates and amounts paid and Razorpay’s reference numbers, because tax and accounting law requires it.')),

    card('How it runs.', h('p', {}, 'A set of secured services, operations and automations runs your family’s website seamlessly, the way a developer builds and looks after a website: hosting, the family’s database in India, sign-in, email and payments. Each part gets only the details its work needs and must keep them safe. Some of it runs outside India.')),

    card('How long we keep it.', ul(
      'Sign-ups that never became a family website: deleted automatically two years after your last visit, or straight away if you delete them below.',
      'A family’s website: for as long as the family keeps it, on any plan, Free included.',
      'When a paid plan ends, the website goes back to Free; nothing is deleted. When the admin deletes the website, we email them the family’s records (the family tree file, a printable tree and every photograph) and delete the website and the family’s data. Our encrypted backups that still hold it are deleted within 30 days; after that we keep no copy.',
      'A family site clears some things sooner on its own, such as decided requests to join after 90 days; its own privacy page lists them.',
      'Payment records: as long as tax law requires, usually eight years.')),

    card('What you can ask us to do.',
      ul('See a summary of what we hold about you and who we have shared it with.',
        'Correct, complete or update it.',
        'Delete it, when we no longer need it to run your site or keep payment records.',
        'Take back your agreement. We then stop using your details, except where the law requires us to keep them.',
        'Name someone to act for you if you die or can’t act yourself.'),
      h('p', {}, 'Write to ', mail(), ' from the email you signed up with. On a family site, My privacy does most of this for you, or you can ask the family’s admin. We reply within 7 days and settle every request within 30.'),
      h('p', {}, 'If you aren’t happy with our answer, you can complain to the Data Protection Board of India.')),

    card('Keeping it safe.', h('p', {}, 'Encrypted connections everywhere; each family’s records walled off from every other family’s inside our database; no passwords kept (you sign in with Google, Microsoft, Yahoo or an email link); 2-step sign-in for admins; photos in private storage reached only through short-lived links; rate limits against attacks; automatic health checks; and daily encrypted backups.'),
      h('p', {}, 'If your details are ever seen by someone who shouldn’t have seen them, we’ll tell you without delay: what happened, what it could mean for you, what we’re doing about it and what you can do. We’ll also report it to the authorities as required. Found a security problem? Write to ', mail('security@vatavan.com'), '.')),

    card('Delete your sign-up.',
      s ? h('p', {}, `This browser signed up as ${s.name || 'you'}.`) : h('p', {}, 'This browser hasn’t signed up.'),
      s ? h('button', { class: 'btn ghost', onclick: async (e) => {
        if (!confirm('Delete your sign-up? You can sign up again any time.')) return;
        e.target.disabled = true;
        try { await forget(); msg.textContent = 'Deleted. Thank you for trying Vatavan.'; e.target.remove(); }
        catch (x) { msg.textContent = x.message; e.target.disabled = false; }
      } }, 'Delete my sign-up') : null,
      msg,
      h('p', { class: 'muted' }, 'Signed up on another device? Write to ', mail(), ' and we’ll take care of it.')),

    deleteFamilyCard(),

    card('Changes.', h('p', {}, 'If we change this notice in a way that affects you, we’ll email you before the change applies, and ask again where your agreement is needed.')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go('') }, 'Back to the start')),
  );
}

export function termsPage(go) {
  const mailto = (a) => h('a', { href: 'mailto:' + a }, a);
  return doc('Terms of service.',
    h('p', { class: 'lead' }, 'These terms are an agreement between Vatavan, India, and the person who subscribes for their family (“you”, the family’s admin).'),
    card('The service.', h('p', {}, 'Vatavan is software as a service. We build, host and maintain a private website for your family at an address like sharma.vatavan.com: a family tree, profiles, a family calendar with reminders, and storage for your family’s photographs, stories and notes. Only the relatives you invite, or approve when they ask, can get in. We provide the software and hosting; we don’t create or review your family’s content.')),
    card('Your subscription.', ul(
      h('span', {}, 'There are three plans: Free, Family (yearly) and Lifetime (paid once). Free has the essentials; Family and Lifetime add features and storage, as listed on our pricing page. Current prices are on our ', h('a', { href: '/pricing' }, 'pricing page'), '.'),
      'Every website starts on Free. Nothing is charged unless you choose to pay.',
      'Any family may give a one-time gift to support Vatavan. A gift changes nothing on the website and does not switch on a paid plan.',
      'Family and extra storage are paid yearly in Indian rupees through our payment partner, and renew automatically until you stop them; Lifetime is paid once. No GST is added while Vatavan isn’t registered for GST.',
      'When a yearly plan ends, the website goes back to Free. Nothing is deleted; if your records take more storage than Free gives, new uploads wait until there’s room.',
      'Lifetime includes connecting a web address your family owns (for example yourfamily.com). You register it in your own name with any domain company and pay its yearly renewal to them; we don’t buy, own or renew it. If it lapses, your website stays at its vatavan.com address. You can take it elsewhere whenever you like.',
      'If we change a price, we’ll tell you at least 30 days before your next renewal. Lifetime is never charged again.')),
    card('Cancellation and refunds.', h('p', {}, 'You can stop renewing at any time; it keeps working until the end of what you have paid for, then the website goes back to Free. Payments are non-refundable once made, in full or in part, including unused time; only a mistaken or duplicate charge is refunded. See our ', h('a', { href: '/refunds' }, 'cancellation and refund policy'), '.')),
    card('Your web address.', h('p', {}, 'You choose your family’s web address (for example sharma.vatavan.com) once, when you set up. It can’t be renamed or changed later. A different address is a new website; payments for the old address aren’t moved, credited or refunded.')),
    card('What you agree to.', ul(
      'You’re setting this up for your own family, not for a business, organisation or the public.',
      'You add only people you’re related to, and only details you believe they’re comfortable sharing with the family.',
      'For anyone under 18, you add only their name and place in the family until a parent joins and agrees.',
      'You keep your sign-in safe, turn on 2-step sign-in as an admin, and don’t share admin access.',
      'You don’t upload anything unlawful, hateful, sexual or that belongs to someone else without permission, and you don’t use the website to harass anyone.',
      'You don’t try to break into, overload, copy or reverse-engineer the service, or reach data that isn’t yours.')),
    card('Your family’s content.', h('p', {}, 'Everything your family adds belongs to your family and to the people who added it. You allow us only to store it and show it to the people your family allows, so we can run your website. On Family and Lifetime you can download your family tree at any time, and on every plan the admin is emailed the family’s records if the website is deleted. Ideas your family sends through Suggest an idea may be used to improve Vatavan; we never publish them in your words or with names.')),
    card('Our part.', h('p', {}, 'We keep the website running, backed up, secure and up to date, and help by email. We send the admin a few emails about the service itself: receipts, plan reminders, and tips such as how to start the family tree. We aim for it to be available all the time but can’t promise it will never be down. We may suspend a website that breaks these terms or puts others at risk; we’ll tell the admin why, except where the law stops us.')),
    card('Leaving.', h('p', {}, 'You can delete your family’s website at any time yourself, from Privacy on vatavan.com (Delete your family’s website), or by writing to us. Whenever a website closes, we first email the admin the family’s records (the family tree file, a printable tree and every photograph), then delete the website and its data; our encrypted backups that still hold it are deleted within 30 days, after which we keep no copy. Payments already made aren’t refunded.')),
    card('Liability.', h('p', {}, 'To the extent the law allows, our total liability is limited to the fees you paid us in the 12 months before the claim, and we aren’t liable for indirect losses or for anything one family member does with what another shares. Nothing here limits rights you have under Indian consumer law.')),
    card('Law and disputes.', h('p', {}, 'These terms are governed by the laws of India. Let’s talk first: write to ', mailto('hello@vatavan.com'), '. If we can’t settle it, the courts of India decide.')),
    card('Changes.', h('p', {}, 'If we change these terms in a way that matters, we’ll email the admin at least 30 days before.')),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go('') }, 'Back to the start')),
  );
}

export const peopleBand = () => people('people foot-people');

/** The family's admin deletes the family's website: type the address, get a code by email, confirm. */
function deleteFamilyCard() {
  const s = me();
  if (!s?.token) return null;
  // ask the backend which website this sign-up has now (its address may have changed; demo sites can't be deleted here)
  const slot = h('div', {});
  familyStatus().then((r) => {
    if (!r?.slug || r.demo || ['deleted', 'cancelled'].includes(r.status)) return;
    slot.replaceWith(familyCard({ slug: r.slug }, r.status === 'closing'));
  });
  return slot;
}
function familyCard(fam, closing) {
  if (closing) return card('Delete your family’s website.', h('p', {}, `${fam.slug}.vatavan.com is being closed. We’re emailing the admin the family’s records, then the website is deleted.`));
  const say = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
  const addr = h('input', { autocomplete: 'off', spellcheck: 'false', placeholder: fam.slug, 'aria-label': 'Type your web address to confirm' });
  const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '6-digit code', 'aria-label': '6-digit code', hidden: true });
  const go = h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    say.className = 'hint';
    if (addr.value.trim().toLowerCase() !== fam.slug) { say.textContent = `Type ${fam.slug} to confirm.`; addr.focus(); return; }
    go.disabled = true;
    try {
      if (code.hidden) { await deleteFamilyCode(); code.hidden = false; go.textContent = 'Delete our website'; say.textContent = 'We’ve emailed you a 6-digit code. It works for 15 minutes.'; code.focus(); }
      else { await deleteFamily(fam.slug, code.value); say.textContent = 'Done. We’ll email you your family’s records within the hour, then delete the website.'; addr.disabled = code.disabled = true; go.remove(); return; }
    } catch (e) { say.textContent = e.message; say.className = 'hint bad'; }
    go.disabled = false;
  } }, 'Email me a code');
  return card('Delete your family’s website.',
    h('p', {}, `This deletes ${fam.slug}.vatavan.com for everyone in your family. First we email you the family’s records (the family tree file, a printable tree and every photograph, as attachments); then the website and everything in it are deleted; our encrypted backups that still hold it are gone within 30 days, after which we keep no copy. This can’t be undone. Renewal stops, and payments already made aren’t refunded.`),
    h('div', { class: 'row' }, addr, code, go), say);
}
