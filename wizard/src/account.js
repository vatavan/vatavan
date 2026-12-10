// The account page (#account, and #ready once a website is ready): every family website this person runs, matched by
// the email they signed up with, with its plan, address and how it is doing. Counts and dates only, from the project
// backend's /account (shared account_family_stats()): never a name, an email of a relative or anything anyone wrote.
import { h } from './ui.js';
import { account, me } from './api.js';
import { PLANS } from './plans.js';

export const DOMAIN = 'vatavan.com';
const GB = 1073741824;
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const ago = (d, now = Date.now()) => {
  if (!d) return 'Nobody yet';
  const days = Math.floor((now - new Date(d).getTime()) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 30 ? `${days} days ago` : day(d);
};
const space = (bytes) => { const g = bytes / GB; return g < 1 ? `${Math.round(bytes / 1048576)} MB` : `${g.toFixed(g < 10 ? 1 : 0)} GB`; };

/** What one family's card says, worked out from an /account row (exported for tests). */
export function familySummary(f, now = Date.now()) {
  const s = f.stats || null;
  const plan = f.demo ? 'demo' : s?.plan && PLANS[s.plan] ? s.plan : null;
  const planLine = f.demo ? 'Demo site · never expires'
    : !plan ? (f.shared ? 'Free' : 'Your own copy')
    : plan === 'family' ? (f.renewal?.until ? `${f.renewal.status === 'cancelling' ? 'Ends' : 'Renews'} ${day(f.renewal.until)}` : 'Renews yearly')
    : plan === 'lifetime' ? 'Paid once, yours for good' : '2 GB, every relative free';
  const ready = f.status === 'ready';
  const tiles = !s ? [] : [
    { k: 'People in the tree', v: num(s.people), sub: s.people_7d ? `+${num(s.people_7d)} this week` : `${num(s.living)} living` },
    { k: 'Relatives joined', v: num(s.joined), sub: s.joined_7d ? `+${num(s.joined_7d)} this week` : s.invites_open ? `${num(s.invites_open)} invited, not yet in` : 'Invite a few to start' },
    { k: 'Visited in 30 days', v: num(s.active_30d), sub: `Last visit: ${ago(s.last_seen, now).toLowerCase()}` },
    { k: 'Photographs', v: num(s.photos), sub: `${space(Number(s.photo_bytes) || 0)} of ${s.quota_gb || (plan && PLANS[plan]?.gb) || 2} GB` },
    { k: 'Family notes', v: num(s.notes), sub: 'Stories, memories and questions' },
    { k: 'Events coming up', v: num(s.events_ahead), sub: s.events_ahead ? 'Planned and waiting' : 'Plan the next get-together' },
  ];
  const quota = (s?.quota_gb || 2) * GB, used = Number(s?.photo_bytes) || 0;
  return {
    name: f.family_name || f.slug, address: `${f.slug}.${DOMAIN}`, domain: s?.domain || null,
    url: (s?.domain ? `https://${s.domain}` : f.site_url || `https://${f.slug}.${DOMAIN}`).replace(/\/$/, ''),
    plan: plan || (f.shared ? 'free' : 'own'), planName: f.demo ? 'Demo' : plan ? PLANS[plan]?.name || plan : f.shared ? 'Free' : 'Own copy', planLine,
    ready, since: f.ready_at ? `Live since ${day(f.ready_at)}` : `Asked for on ${day(f.created_at)}`,
    tiles, pct: quota ? Math.min(100, Math.round((used / quota) * 100)) : 0,
    empty: !!s && s.people <= 1,
  };
}

/** Totals across every family website, for the strip at the top. */
export function totals(list) {
  return list.reduce((t, f) => {
    const s = f.stats || {};
    t.sites += 1; t.people += s.people || 0; t.joined += s.joined || 0; t.photos += s.photos || 0;
    return t;
  }, { sites: 0, people: 0, joined: 0, photos: 0 });
}

/** the photo-space bar: width set through the style object, since the page's CSP allows no inline style attributes */
const bar = (pct) => { const el = h('span', {}); el.style.width = `${pct}%`; if (pct >= 90) el.className = 'full'; return el; };

export function accountPage(go) {
  const root = h('section', { class: 'acctpage', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Loading your family websites…'));
  const draw = (r) => {
    const list = r?.families || [];
    const who = r?.name || me()?.name || '';
    if (!list.length) {
      root.replaceChildren(h('div', { class: 'acct-head' }, h('h1', {}, who ? `Welcome, ${who.split(' ')[0]}.` : 'Your family websites.'),
        h('p', { class: 'lede' }, 'You don’t have a family website yet. It takes a minute, and it’s free to start.')),
        h('button', { class: 'btn big', onclick: () => go('start') }, 'Build our family website'));
      return;
    }
    const t = totals(list);
    const card = (f) => {
      const v = familySummary(f);
      return h('article', { class: `acct-card ${v.plan}` },
        h('header', { class: 'acct-top' },
          h('div', {},
            h('h2', {}, v.name),
            h('p', { class: 'acct-addr' }, h('a', { href: v.url, rel: 'noopener' }, v.domain || v.address), v.domain ? h('span', { class: 'muted' }, ` · also ${v.address}`) : null),
            h('p', { class: 'muted small' }, v.since)),
          h('div', { class: 'acct-plan' }, h('span', { class: `acct-badge ${v.plan}` }, v.planName), h('small', {}, v.planLine))),
        !v.ready ? h('p', { class: 'acct-building' }, 'Your website is still being built. ', h('button', { class: 'link', onclick: () => go('ready') }, 'See how far it has got'))
          : v.tiles.length ? h('div', { class: 'acct-tiles' }, v.tiles.map((x) => h('div', { class: 'acct-tile' }, h('small', {}, x.k), h('b', {}, x.v), h('span', {}, x.sub))))
            : h('p', { class: 'muted' }, 'This website runs on your own accounts, so its numbers stay there.'),
        v.ready && v.tiles.length ? h('div', { class: 'acct-meter', role: 'meter', 'aria-label': 'Photo space used', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(v.pct) },
          bar(v.pct)) : null,
        v.ready && v.empty ? h('p', { class: 'acct-nudge' }, 'Your tree is empty. ', h('a', { href: `${v.url}/#/build`, rel: 'noopener' }, 'Build the tree'), ': start with yourself and tap + for each relative.') : null,
        v.ready ? h('div', { class: 'acct-actions' },
          h('a', { class: 'btn', href: v.url, rel: 'noopener' }, 'Open the website'),
          h('a', { class: 'btn ghost', href: `${v.url}/#/build`, rel: 'noopener' }, 'Build the tree'),
          h('a', { class: 'btn ghost', href: `${v.url}/#/admin/invite`, rel: 'noopener' }, 'Invite relatives'),
          f.shared && !f.demo ? h('button', { class: 'btn ghost', onclick: () => go('billing') }, v.plan === 'free' ? 'Upgrade' : 'Plan and receipts') : null) : null);
    };
    root.replaceChildren(
      h('div', { class: 'acct-head' },
        h('p', { class: 'kicker' }, r?.email || me()?.email || ''),
        h('h1', {}, who ? `Welcome back, ${who.split(' ')[0]}.` : 'Your family websites.'),
        h('p', { class: 'lede' }, list.length === 1 ? 'Your family website at a glance.' : `Your ${list.length} family websites at a glance.`)),
      h('div', { class: 'acct-strip' },
        [['Family websites', t.sites], ['People in your trees', t.people], ['Relatives joined', t.joined], ['Photographs', t.photos]]
          .map(([k, n]) => h('div', {}, h('b', {}, num(n)), h('small', {}, k)))),
      ...list.map(card),
      h('p', { class: 'muted small' }, 'Numbers are counts only. We never see your family’s names, notes or photographs to work them out.'));
  };
  account().then(draw, () => draw(null));
  return root;
}
