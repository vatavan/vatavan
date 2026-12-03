// The simple way: three things on one page, then Vatavan builds the family's site. No technical accounts.
import { h } from './ui.js';
import { me, checkAddress, startFamily, familyStatus, myFamily } from './api.js';

export const DOMAIN = 'vatavan.com';
const PROMISES = [
  ['own_family', 'I’m setting this up for my own family', 'Not for a business, an association or anyone else.'],
  ['relatives_only', 'I’ll only add my relatives', 'And only details I believe they’re happy to share. Each relative who joins decides who sees their details.'],
  ['children', 'For anyone under 18, only their name and place in the family', 'Until a parent joins and agrees. Children’s phone numbers, emails and addresses are never stored.'],
  ['keep_signin_safe', 'I’ll keep my sign-in safe', 'I’ll turn on 2-step sign-in when asked, and won’t share my admin access.'],
  ['accept_terms', 'I agree to the Terms and the Privacy notice', null],
];
const slugify = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 30);

export function startPage(go) {
  const who = me();
  const f = { family_name: who?.family_name || '', slug: '', ticks: {} };
  if (f.family_name) f.slug = slugify(f.family_name.replace(/\b(family|parivar|parivaar|kutumb|kutumba)\b/gi, ''));
  let free = null, timer;
  const err = h('p', { class: 'bad', role: 'alert' });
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
  const btn = h('button', { class: 'btn big', type: 'submit' }, 'Build our family website');
  const form = h('form', { class: 'card start', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!f.family_name.trim()) { err.textContent = 'Please write your family’s name.'; return; }
    if (!f.slug || f.slug.length < 3) { err.textContent = 'Please choose a web address of at least 3 letters.'; return; }
    if (free === false) { err.textContent = 'That address is taken. Please choose another.'; return; }
    if (!PROMISES.every(([k]) => f.ticks[k])) { err.textContent = 'Please tick every box to continue.'; return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await startFamily({ slug: f.slug, family_name: f.family_name.trim(), declaration: f.ticks });
      go('ready');
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Build our family website'; }
  } },
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '1'), 'Your family’s name'),
      h('label', { class: 'field' }, h('span', { class: 'sr' }, 'Your family’s name'),
        h('input', { name: 'family_name', value: f.family_name, placeholder: 'e.g. Sharma Parivar', autocomplete: 'off', maxlength: 120,
          oninput: (e) => { f.family_name = e.target.value; if (!slugInput.dataset.touched) { f.slug = slugify(e.target.value.replace(/\b(family|parivar|parivaar|kutumb|kutumba)\b/gi, '')); slugInput.value = f.slug; check(); } } })),
      h('span', { class: 'hint' }, 'This is the name relatives see at the top of the site.')),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '2'), 'Your web address'),
      h('div', { class: 'addr', onfocusin: () => { slugInput.dataset.touched = '1'; } }, h('span', { class: 'pre' }, 'https://'), slugInput, h('span', { class: 'suf' }, '.' + DOMAIN)),
      h('p', { class: 'hint', id: 'addr-help' }, 'Relatives will open ', preview, ' on their phones.'),
      note),
    h('div', { class: 'stepblock' },
      h('h3', {}, h('span', { class: 'num' }, '3'), 'A few promises'),
      PROMISES.map(([k, title, sub]) => h('label', { class: 'tick pledge' },
        h('input', { type: 'checkbox', onchange: (e) => { f.ticks[k] = e.target.checked; } }),
        h('span', {}, h('b', {}, title), k === 'accept_terms' ? [' (', h('a', { href: '#terms', target: '_blank' }, 'Terms'), ', ', h('a', { href: '#privacy', target: '_blank' }, 'Privacy notice'), ').'] : null,
          sub ? h('span', { class: 'sub' }, sub) : null)))),
    err,
    h('div', { class: 'row' }, btn),
    h('p', { class: 'muted' }, 'Free while we’re in early access. We’ll tell you before anything changes.'),
  );
  showPreview(); if (f.slug) check();
  return h('section', { class: 'start-page' },
    h('div', { class: 'split' },
      h('div', {},
        h('h2', {}, `Let’s make your family’s website${who?.name ? ', ' + who.name.split(' ')[0] : ''}.`),
        h('p', { class: 'lead' }, 'Three quick things and we do the rest: the website, the database, emails, backups and updates. No technical accounts, nothing to install.'),
        form),
      h('aside', { class: 'aside' },
        h('div', { class: 'card t-marigold' }, h('h3', {}, 'What happens next.'),
          h('ol', {}, h('li', {}, 'We build your family’s private website, usually within a day.'), h('li', {}, 'We email you the link. You sign in with Google or an email link: no passwords.'), h('li', {}, 'Add your family, or upload our Excel sheet, and invite relatives on WhatsApp.'))),
        h('div', { class: 'card' }, h('h3', {}, 'Get your family list ready.'),
          h('p', {}, 'While you wait, you can fill in our Excel sheet: one row per person. You can also add people one by one on the site.'),
          h('a', { class: 'btn ghost', href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Download the sheet')))),
  );
}

export function readyPage(go) {
  const fam = myFamily();
  const status = h('div', { class: 'card ready', 'aria-live': 'polite' }, h('p', {}, 'Checking…'));
  const draw = (r) => {
    const s = r?.status;
    const site = fam ? `${fam.slug}.${DOMAIN}` : 'your family’s address';
    status.replaceChildren(...[
      s === 'ready' ? h('h3', {}, 'Your website is ready.') : s === 'failed' ? h('h3', {}, 'We hit a snag.') : h('h3', {}, 'We’re building your website.'),
      s === 'ready' ? h('p', {}, 'Open ', h('a', { href: `https://${site}`, rel: 'noopener' }, site), ' and sign in with the email you signed up with.')
        : s === 'failed' ? h('p', {}, 'Nothing for you to do: we’ve been told and will fix it, then email you.')
        : h('p', {}, `We’ll email ${me()?.email || 'you'} the link to `, h('b', {}, site), ' when it’s ready, usually within a day.'),
      r?.message ? h('p', { class: 'muted' }, r.message) : null].filter(Boolean));   // replaceChildren would print a null as the word "null"
  };
  familyStatus().then(draw);
  return h('section', {},
    h('h2', {}, 'Thank you. Your family’s website is on its way.'),
    status,
    h('div', { class: 'card' }, h('h3', {}, 'While you wait.'),
      h('ul', {},
        h('li', {}, 'Fill in our ', h('a', { href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Excel sheet'), ' with your family: one row per person. You’ll upload it on your site.'),
        h('li', {}, 'Tell two or three close relatives it’s coming, so they look out for the invitation.'))),
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => go('') }, 'Back to the start')),
  );
}
