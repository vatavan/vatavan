// The simple way: four things on one page, then Vatavan builds the family's site. No technical accounts.
import { h } from './ui.js';
import { me, checkAddress, startFamily, myFamily, sendCode, confirmCode, familyStatus } from './api.js';
import { readyPanel } from './progress.js';
import { TRADITIONS } from './landing.js';
import { PLANS, ORDER, PAID_FEATURES, FREE_FEATURES } from './plans.js';

/** the plan chosen at sign-up, kept on this device until it's paid for (Free needs nothing) */
export const PLAN_KEY = 'vatavan.plan_choice';
export const chosenPlan = () => { try { const v = localStorage.getItem(PLAN_KEY); return PLANS[v] ? v : 'free'; } catch { return 'free'; } };
const keepPlan = (v) => { try { localStorage.setItem(PLAN_KEY, v); } catch { /* private mode */ } };

export const DOMAIN = 'vatavan.com';
// new sites open at once on the shared database (reopened 5 Dec 2026). If the function's SIGNUPS_PAUSED is ever set to on, it answers "paused" and the page shows the waiting list
export const PAUSED = false;
const PROMISES = [
  ['own_family', 'I’m setting this up for my own family', 'Not for a business, an association or anyone else.'],
  ['relatives_only', 'I’ll only add my relatives', 'And only details I believe they’re happy to share. Each relative who joins decides who sees their details.'],
  ['children', 'For anyone under 18, only their name and place in the family', 'Until a parent joins and agrees. Children’s phone numbers, emails and addresses are never stored.'],
  ['keep_signin_safe', 'I’ll keep my sign-in safe', 'I’ll turn on 2-step sign-in when asked, and won’t share my admin access.'],
  ['accept_terms', 'I agree to the Terms and the Privacy notice', null],
];
const slugify = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 30);

// while new sites are paused (moving to one shared database): a calm "you're on the list"
function waitlisted(f) {
  return h('div', { class: 'card start' },
    h('h2', { class: 'h2' }, 'You’re on the list.'),
    h('p', {}, `We’re upgrading Vatavan so every family gets a faster website at a much lower price. We’ve kept your request for `, h('strong', {}, f.family_name.trim()),
      `, and we’ll email ${me()?.email || 'you'} the moment new websites open again.`),
    h('p', { class: 'muted' }, 'Nothing to pay and nothing to do until then. Questions: ', h('a', { href: 'mailto:hello@vatavan.com' }, 'hello@vatavan.com'), '.'));
}

export function startPage(go) {
  const who = me();
  const f = { family_name: who?.family_name || '', community: who?.community || '', slug: '', ticks: {}, plan: chosenPlan() };
  if (f.family_name) f.slug = slugify(f.family_name.replace(/\b(family|parivar|parivaar|kutumb|kutumba)\b/gi, ''));
  let free = null, timer;
  const err = h('p', { class: 'bad', role: 'alert' });
  const planNote = h('p', { class: 'hint', 'aria-live': 'polite' });
  const payNote = () => { planNote.textContent = f.plan === 'free' ? 'Free needs no card. You can move to Family or Lifetime any time.'
    : `We build your website first, then you pay ${PLANS[f.plan].price}${PLANS[f.plan].per ? ' ' + PLANS[f.plan].per : ''} through Razorpay (UPI, card or net banking). Until then it works on Free.`; };
  payNote();
  const note = h('p', { class: 'hint addr-note', 'aria-live': 'polite' });
  const preview = h('strong', {});
  const showPreview = () => { preview.textContent = `${f.slug || 'yourfamily'}.${DOMAIN}`; };
  const check = () => {
    clearTimeout(timer); free = null; note.className = 'hint addr-note'; showPreview();
    if (!f.slug) { note.textContent = 'Small letters, numbers and hyphens.'; return; }
    note.textContent = 'Checking…';
    timer = setTimeout(async () => {
      try {
        const r = await checkAddress(f.slug);
        free = !!r.available;
        note.textContent = r.available ? 'That address is free.' : (r.problem || 'That address is taken. Try another.');
        note.className = 'hint addr-note ' + (r.available ? 'good' : 'bad');
      } catch { note.textContent = 'We couldn’t check just now. You can still carry on.'; free = true; }
    }, 400);
  };
  const slugInput = h('input', { name: 'slug', value: f.slug, autocomplete: 'off', spellcheck: 'false', maxlength: 30, 'aria-describedby': 'addr-help',
    oninput: (e) => { const v = slugify(e.target.value); if (v !== e.target.value) e.target.value = v; f.slug = v; check(); } });
  const LABEL = PAUSED ? 'Keep our place' : 'Build our family website';
  const btn = h('button', { class: 'btn big', type: 'submit' }, LABEL);
  const form = h('form', { class: 'card start', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!f.family_name.trim()) { err.textContent = 'Please write your family’s name.'; return; }
    if (!f.slug || f.slug.length < 3) { err.textContent = 'Please choose a web address of at least 3 letters.'; return; }
    if (!f.community) { err.textContent = 'Please choose your family’s traditions.'; form.querySelector('[name=community]').focus(); return; }
    if (free === false) { err.textContent = 'That address is taken. Please choose another.'; return; }
    if (!PROMISES.every(([k]) => f.ticks[k])) { err.textContent = 'Please tick every box to continue.'; return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await startFamily({ slug: f.slug, family_name: f.family_name.trim(), community: f.community, declaration: f.ticks });
      keepPlan(f.plan);
      // most websites are ready in seconds: confirm it right here, with what to do first; a slower build goes to its progress page
      form.replaceWith(building(f.slug));
      const t0 = Date.now();
      const poll = async () => {
        const r = await familyStatus();
        const box = document.querySelector('.st-building');
        if (!box) return;   // they moved on
        if (r?.status === 'ready') { box.replaceWith(readyPanel(r, go)); window.scrollTo(0, 0); return; }
        if (Date.now() - t0 > 90_000 || r?.status === 'failed') { go('ready'); return; }
        setTimeout(poll, 2000);
      };
      setTimeout(poll, 1200);
    } catch (x) {
      btn.disabled = false; btn.textContent = LABEL;
      if (x.data?.verify) { askCode(); return; }
      if (x.data?.paused) { form.replaceWith(waitlisted(f)); return; }
      err.textContent = x.message;
    }
  } },
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '1'), 'Your family’s name'),
      h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Your family’s name'),
        h('input', { name: 'family_name', value: f.family_name, placeholder: 'e.g. Sharma Parivar', autocomplete: 'off', maxlength: 120,
          oninput: (e) => { f.family_name = e.target.value; if (!slugInput.dataset.touched) { f.slug = slugify(e.target.value.replace(/\b(family|parivar|parivaar|kutumb|kutumba)\b/gi, '')); slugInput.value = f.slug; check(); } } })),
      h('span', { class: 'hint' }, 'This is the name relatives see at the top of the site.')),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '2'), 'Your family’s traditions'),
      h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Your family’s traditions'),
        h('select', { name: 'community', onchange: (e) => { f.community = e.target.value; } },
          h('option', { value: '' }, 'Choose'), TRADITIONS.map(([id, name, native]) => h('option', { value: id, selected: id === f.community ? '' : null }, native && native !== name ? `${name} · ${native}` : name)))),
      h('span', { class: 'hint' }, 'Sets the family words, festivals, calendar and woven borders. Each relative can change it for themselves.')),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '3'), 'Your web address'),
      h('div', { class: 'addr', onfocusin: () => { slugInput.dataset.touched = '1'; } }, h('span', { class: 'pre' }, 'https://'), slugInput, h('span', { class: 'suf' }, '.' + DOMAIN)),
      h('p', { class: 'hint', id: 'addr-help' }, 'Relatives will open ', preview, ' on their phones.'),
      note,
      h('p', { class: 'hint addr-lock' }, h('b', {}, 'Choose carefully: this address can’t be changed later.'), ' A different address means a new website and a new subscription.')),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '4'), 'Choose your plan'),
      h('div', { class: 'planpick', role: 'radiogroup', 'aria-label': 'Choose your plan' },
        ORDER.map((id) => { const p = PLANS[id]; return h('label', { class: `planopt${id === 'family' ? ' best' : ''}` },
          h('input', { type: 'radio', name: 'plan', value: id, checked: f.plan === id ? '' : null, onchange: () => { f.plan = id; payNote(); } }),
          h('span', { class: 'planopt-body' },
            id === 'family' ? h('span', { class: 'planbadge' }, 'Most families') : null,
            h('b', {}, p.name), h('span', { class: 'planopt-price' }, h('strong', {}, p.price), p.per ? ' ' + p.per : ''),
            h('span', { class: 'sub' }, id === 'free' ? `${FREE_FEATURES.slice(0, 3).join(', ')} and ${p.gb} GB of storage.` : id === 'family' ? `Everything in Free, plus letters, unlimited events, days by your own calendar, AI writing and voice help, tree downloads, themes and ${p.gb} GB. Renews yearly.` : `Everything in Family, paid once and yours for good, plus connecting a web address you own, a print-shop file of the tree and ${p.gb} GB.`))); })),
      planNote,
      h('details', { class: 'planmore' }, h('summary', {}, 'What Family and Lifetime add'), h('ul', {}, PAID_FEATURES.map((x) => h('li', {}, x))))),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '5'), 'A few promises'),
      PROMISES.map(([k, title, sub]) => h('label', { class: 'tick pledge' },
        h('input', { type: 'checkbox', onchange: (e) => { f.ticks[k] = e.target.checked; } }),
        h('span', {}, h('b', {}, title), k === 'accept_terms' ? [' (', h('a', { href: '#terms', target: '_blank' }, 'Terms'), ', ', h('a', { href: '#privacy', target: '_blank' }, 'Privacy notice'), ').'] : null,
          sub ? h('span', { class: 'sub' }, sub) : null)))),
    err,
    h('div', { class: 'row' }, btn),
  );
  // one-time email check before we build anything in this email's name: a 6-digit code
  const codeBox = h('div', { class: 'card codebox', hidden: true });
  function askCode() {
    const say = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' }, 'Sending a code…');
    const input = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]*', 'aria-label': '6-digit code', class: 'code-in' });
    const ok = h('button', { class: 'btn', type: 'button', onclick: async () => {
      ok.disabled = true;
      try { await confirmCode(input.value); codeBox.hidden = true; form.requestSubmit(); }
      catch (e) { say.textContent = e.message; say.className = 'hint bad'; ok.disabled = false; }
    } }, 'Confirm');
    const again = h('button', { class: 'link', type: 'button', onclick: () => send() }, 'Send a new code');
    const send = async () => {
      say.textContent = 'Sending a code…'; say.className = 'hint';
      try { const r = await sendCode(); if (r.verified) { codeBox.hidden = true; form.requestSubmit(); return; } say.textContent = `We’ve emailed a 6-digit code to ${me()?.email || 'your email'}. It works for 15 minutes.`; }
      catch (e) { say.textContent = e.message; say.className = 'hint bad'; }
    };
    codeBox.replaceChildren(h('h3', {}, 'Confirm your email.'), h('p', {}, 'One quick check before we build your website, so nobody can use your email address without you.'),
      say, h('div', { class: 'row' }, input, ok), again);
    codeBox.hidden = false; send(); setTimeout(() => input.focus(), 50);
  }
  showPreview(); if (f.slug) check();
  return h('section', { class: 'start-page' },
    h('div', { class: 'split' },
      h('div', {},
        h('h1', { class: 'h2' }, `Let’s make your family’s website${who?.name ? ', ' + who.name.split(' ')[0] : ''}.`),
        h('p', { class: 'lead' }, 'A few quick choices and we do the rest: the website, the database, emails, backups and updates. No technical accounts, nothing to install.'),
        PAUSED ? h('div', { class: 'card t-marigold' }, h('p', {}, h('strong', {}, 'New websites open again soon. '),
          'We’re upgrading Vatavan so every family gets a faster website at a much lower price. Fill this in now and we’ll keep your place and email you the moment it opens.')) : null,
        form, codeBox),
      h('aside', { class: 'aside' },
        h('div', { class: 'card t-marigold' }, h('h3', {}, 'What happens next.'),
          h('ol', {}, h('li', {}, 'Your family’s private website is ready straight away, at your own address.'), h('li', {}, 'Sign in with Google, Microsoft, Yahoo or an emailed link: no passwords.'), h('li', {}, 'Add your family by tapping, or upload our Excel sheet, and invite your relatives.'))),
        h('div', { class: 'card' }, h('h3', {}, 'Get your family list ready.'),
          h('p', {}, 'Build the tree on your site by tapping, starting with yourself. Or fill in our Excel sheet, one row per person, and upload it.'),
          h('a', { class: 'btn ghost', href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Download the sheet')))),
  );
}

/** shown for the few seconds between "Build our family website" and the confirmation */
function building(slug) {
  return h('div', { class: 'card st-building', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'st-spin', 'aria-hidden': 'true' }),
    h('div', {}, h('h2', {}, 'Building your family’s website…'), h('p', { class: 'muted' }, `${slug}.vatavan.com will be ready in a few seconds.`)));
}
