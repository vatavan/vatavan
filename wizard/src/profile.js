// The signed-in person's menu (top right): who they are, their family's website, plan, billing and admin links.
import { h } from './ui.js';
import { familyStatus, me, myFamily, signOut } from './api.js';
import { DOMAIN } from './progress.js';
import { PLANS, currentPlan, quotaGb } from './plans.js';

const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** status → plain words */
export function planLine(r) {
  if (!r?.status) return { plan: 'No website yet', detail: 'Set up your family. It’s free to start.' };
  if (r.demo) return { plan: 'Demo site', detail: 'Never expires. No plan needed.' };
  if (!r.shared) return { plan: 'Moving to the new Vatavan', detail: 'Nothing to pay until it has moved.' };
  const p = r.plans || {}, plan = currentPlan(p), gb = quotaGb(plan, p.packs || 0);
  if (plan === 'family' && p.family?.status === 'past_due') return { plan: 'Family', detail: 'The last payment didn’t go through.' };
  if (plan === 'family' && p.family?.status === 'cancelling') return { plan: 'Family', detail: `Won’t renew; back to Free after ${p.family.paid_until ? day(p.family.paid_until) : 'this year'}.` };
  return { plan: PLANS[plan].name, detail: `${gb} GB of storage.${plan === 'family' && p.family?.paid_until ? ` Renews ${day(p.family.paid_until)}.` : ''}` };
}

export function profileMenu(go) {
  const who = me() || {};
  const fam = myFamily();
  const first = (who.name || who.email || '?').split(' ')[0];
  const body = h('div', { class: 'pm-body', role: 'menu' }, h('p', { class: 'muted' }, 'Loading…'));
  const fill = (r) => {
    const slug = r?.slug || fam?.slug;
    const site = r?.site_url || (slug ? `https://${slug}.${DOMAIN}` : null);
    const plan = planLine(r);
    const other = r?.admin_email && who.email && r.admin_email.toLowerCase() !== who.email.toLowerCase();
    body.replaceChildren(...[
      h('div', { class: 'pm-who' }, h('b', {}, who.name || 'You'), h('span', {}, who.email || '')),
      r?.status === 'ready' ? h('a', { class: 'pm-sec', href: '#account', onclick: (e) => { e.preventDefault(); go('account'); } }, 'Your family websites, plans and numbers') : null,
      h('div', { class: 'pm-sec' }, h('p', { class: 'pm-label' }, 'Your family’s website'),
        site ? h('a', { href: site, rel: 'noopener' }, (r?.family_name || fam?.family_name || slug) + ' · ' + site.replace('https://', '')) : h('a', { href: '#start', onclick: (e) => { e.preventDefault(); go('start'); } }, 'Set up your family'),
        other ? h('p', { class: 'pm-note' }, `Its admin signs in as ${r.admin_email}.`) : null),
      h('div', { class: 'pm-sec' }, h('p', { class: 'pm-label' }, 'Plan'), h('p', {}, h('b', {}, plan.plan), plan.detail ? ' · ' + plan.detail : '')),
      h('div', { class: 'pm-sec' }, h('p', { class: 'pm-label' }, 'Billing'),
        r?.status ? h('a', { href: '#billing', onclick: (e) => { e.preventDefault(); go('billing'); } }, r.shared ? 'Your plan, storage and support' : 'Your plan') : h('p', {}, 'Free to start.'),
        h('a', { href: 'mailto:hello@vatavan.com?subject=Billing' }, 'Questions about billing')),
      site && r?.status === 'ready' ? h('div', { class: 'pm-sec pm-links' }, h('p', { class: 'pm-label' }, 'Admin'),
        h('a', { href: `${site}/#/setup`, rel: 'noopener' }, 'Set up your family (tree, traditions, colours)'),
        h('a', { href: `${site}/#/admin`, rel: 'noopener' }, 'Admin: members, invitations, requests')) : null,
      r?.status && r.status !== 'ready' ? h('a', { class: 'pm-sec', href: '#ready', onclick: (e) => { e.preventDefault(); go('ready'); } }, 'See how far your website has got') : null,
      h('button', { class: 'btn small ghost pm-out', onclick: () => { signOut(); go('', 'You’re signed out on this computer.'); } }, 'Sign out'),
    ].filter(Boolean));
  };
  let loaded = false;
  const box = h('details', { class: 'profile' },
    h('summary', { 'aria-label': `Your account: ${who.name || who.email || ''}` }, h('span', { class: 'pm-av', 'aria-hidden': 'true' }, first.slice(0, 1).toUpperCase()), h('span', { class: 'whoname' }, first)),
    body);
  box.addEventListener('toggle', () => { if (box.open && !loaded) { loaded = true; familyStatus().then(fill, () => fill(null)); } });
  // close when clicking elsewhere or pressing Escape
  document.addEventListener('click', (e) => { if (box.open && !box.contains(e.target)) box.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.open) { box.open = false; box.querySelector('summary').focus(); } });
  return box;
}
