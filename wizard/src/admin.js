// Admin numbers: who signs up, how far they get, how many visit. Behind a password set once (stored as a hash on the server).
// The password lives only in this tab (sessionStorage). Charts: one series each, one hue, a tooltip on every bar, a table view.
import { h, download } from './ui.js';
import { admin } from './api.js';
import { TRADITIONS } from './landing.js';
import { PLANS, currentPlan } from './plans.js';

const NAME = Object.fromEntries(TRADITIONS.map(([id, n]) => [id, n]));
const STEPS = [['signed', 'Signed up'], ['sheet_checked', 'Checked their family sheet'], ['settings_saved', 'Saved their settings'],
  ['seed_made', 'Made their family file'], ['accounts_started', 'Started the accounts'], ['accounts_done', 'Finished the accounts']];
const SIZE = { small: 'Up to 20', medium: '21 to 75', large: '76 to 125', clan: '126 to 200', bigger: 'More than 200', 'under-50': 'Under 50', '50-200': '50 to 200', '200-plus': 'More than 200' };
const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const KEY = 'vatavan-admin';

export function adminPage() {
  const root = h('section', { class: 'admin' });
  let key = ''; try { key = sessionStorage.getItem(KEY) || ''; } catch { /* fine */ }
  let tab = 'sites', timer = null, firstPaint = true;
  const stop = () => { clearInterval(timer); timer = null; };
  // quiet refresh every minute while the page is in front; the first paint animates, later ones just update
  const show = async (quiet = false) => {
    if (!quiet) root.replaceChildren(skeleton());
    try {
      const s = await admin.stats(key); try { sessionStorage.setItem(KEY, key); } catch { /* fine */ }
      const out = () => { stop(); admin.logout(key); try { sessionStorage.removeItem(KEY); } catch { /* fine */ } key = ''; login(); };
      if (!root.isConnected && !firstPaint) { stop(); return; }
      root.classList.toggle('calm', !firstPaint);
      root.replaceChildren(dashboard(s, out, { key, refresh: () => show(true), tab, setTab: (t) => { tab = t; } }));
      firstPaint = false;
      if (!timer) timer = setInterval(() => { if (!root.isConnected) return stop(); if (document.visibilityState === 'visible') show(true); }, 60_000);
    }
    catch (e) { stop(); try { sessionStorage.removeItem(KEY); } catch { /* fine */ } key = ''; login(e.data?.claim ? 'claim' : 'signin', e.data?.claim || e.data?.signin ? '' : e.message); }
  };
  const login = (mode = 'signin', error = '') => {
    const input = h('input', { type: 'password', autocomplete: mode === 'claim' ? 'new-password' : 'current-password', 'aria-label': 'Admin password' });
    const code = h('input', { type: 'text', autocomplete: 'one-time-code', spellcheck: 'false', 'aria-label': 'Setup code' });
    const err = h('p', { class: 'bad', role: 'alert' }, error);
    root.replaceChildren(h('div', { class: 'card narrow rise' },
      h('h2', {}, mode === 'claim' ? 'Choose the admin password.' : 'Admin numbers.'),
      h('p', {}, mode === 'claim' ? 'This is the first time. Type the one-time setup code you were given, then choose a password of at least 12 characters and keep it safe: it is stored only as a fingerprint, so nobody can tell you what it was.' : 'Sign in with the admin password. A code then comes to the owner’s email.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        if (mode === 'claim') { try { await admin.claim(input.value, code.value.trim()); } catch (x) { err.textContent = x.message; return; } }
        try { await admin.login(input.value); } catch (x) { if (x.data?.claim) return login('claim'); err.textContent = x.message; return; }
        askCode(input.value);
      } }, mode === 'claim' ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Setup code'), code) : null,
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, mode === 'claim' ? 'New password' : 'Password'), input), err,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, mode === 'claim' ? 'Set it and open the numbers' : 'Open the numbers'),
          null),
        mode === 'signin' ? h('p', { class: 'small muted' }, 'Forgot the password? It can only be reset from the database: remove the old one and add a one-time setup code (docs/OPERATIONS.md).') : null)));
    setTimeout(() => (mode === 'claim' ? code : input).focus(), 0);
  };
  // step two: the 6-digit code emailed to the owner; the password is kept only in this function, never stored
  const askCode = (password, error = '') => {
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', pattern: '[0-9]{6}', 'aria-label': 'Code from the email' });
    const err = h('p', { class: 'bad', role: 'alert' }, error);
    root.replaceChildren(h('div', { class: 'card narrow rise' },
      h('h2', {}, 'Check your email.'),
      h('p', {}, 'We sent a 6-digit code to the owner’s inbox. It works for 10 minutes.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        try { const r = await admin.verify(password, code.value.trim()); key = r.session; } catch (x) { err.textContent = x.message; return; }
        firstPaint = true; show();
      } }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Code'), code), err,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, 'Open the numbers'),
          h('button', { class: 'link', type: 'button', onclick: () => login() }, 'Start again')))));
    setTimeout(() => code.focus(), 0);
  };
  key ? show() : login();
  return root;
}

const skeleton = () => h('div', { class: 'askel', 'aria-busy': 'true', 'aria-label': 'Loading the numbers' },
  h('div', { class: 'sk sk-h' }), h('div', { class: 'stats' }, [1, 2, 3, 4].map(() => h('div', { class: 'sk sk-tile' }))), h('div', { class: 'sk sk-card' }));

const STATUS = { queued: ['In the queue', 'wait'], provisioning: ['Building', 'busy'], closing: ['Closing', 'busy'], ready: ['Ready', 'ok'], failed: ['Stopped', 'bad'],
  awaiting_payment: ['Waiting for payment', 'wait'], paused: ['Paused', 'wait'], cancelled: ['Cancelled', 'off'], deleted: ['Deleted', 'off'] };
const when = (d) => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const gb = (bytes) => { const g = bytes / 1024 ** 3; return g >= 10 ? `${Math.round(g)} GB` : g >= 0.1 ? `${g.toFixed(1)} GB` : `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`; };
const ago = (d) => { if (!d) return 'nobody yet'; const m = (Date.now() - new Date(d).getTime()) / 60000; return m < 60 ? 'within the hour' : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const LIVE = ['ready', 'queued', 'provisioning', 'paused'];

/** the plan in plain words, from the backend's payments (shared families) */
function planLabel(r, p) {
  if (r.demo) return ['Demo', 'never expires'];
  if (!r.shared) return ['Own server', r.trial_ends_at ? `trial to ${fmt(r.trial_ends_at)}` : ''];
  const plan = currentPlan(p);
  if (plan === 'family' && p?.family) return ['Family', p.family.status === 'cancelling' ? 'won’t renew' : p.family.status === 'past_due' ? 'payment failed' : p.family.paid_until ? `renews ${fmt(p.family.paid_until)}` : 'yearly'];
  return [PLANS[plan].name, plan === 'lifetime' ? 'paid once' : p?.supported ? 'supporter' : ''];
}

/** One family as a card: who, plan, how full its photo space is, how many relatives have joined, its share of the bill. */
function familyCard(r, i, { key, refresh, count, plan, paid }) {
  const [label, tone] = STATUS[r.status] || [r.status, 'wait'];
  const say = h('small', { class: 'fsay', role: 'status', 'aria-live': 'polite' });
  const trad = r.community ? h('span', { class: 'chip' }, NAME[r.community] || r.community) : (() => {
    const sel = h('select', { 'aria-label': `Traditions for ${r.family_name}`, class: 'tsel', onchange: async (e) => {
      const v = e.target.value; if (!v) return; sel.disabled = true; say.textContent = 'Saving…';
      try { await admin.community(key, r.slug, v); say.textContent = `Saved: ${NAME[v] || v}.`; setTimeout(refresh, 1200); }
      catch (x) { say.textContent = x.message; sel.disabled = false; }
    } }, h('option', { value: '' }, 'Choose'), TRADITIONS.map(([id, n]) => h('option', { value: id }, n)));
    return sel;
  })();
  const [pname, pnote] = planLabel(r, plan);
  const used = count?.photo_bytes || 0, qgb = count?.quota_gb || 2, full = Math.min(100, Math.round((used / (qgb * 1024 ** 3)) * 100));
  const site = `${r.slug}.vatavan.com`;
  const fact = (k, v, note) => h('div', { class: 'ffact' }, h('span', { class: 'fk' }, k), h('span', { class: 'fv' }, v, note ? h('small', {}, note) : null));
  const people = !count ? '–' : count.living ? `${count.joined} of ${count.living}` : count.joined ? `${count.joined} signed in` : 'Nobody yet';
  return h('article', { class: `fcard rise tone-${tone} ${paid ? 'paid' : 'free'}`, style: `--i:${Math.min(i, 12)}` },
    h('div', { class: 'fhead' },
      h('div', { class: 'fid' }, h('h4', {}, r.family_name),
        h('a', { href: `https://${site}`, target: '_blank', rel: 'noopener', class: 'faddr' }, site, ' ↗'),
        (r.old_slugs || []).length ? h('small', { class: 'muted fwas' }, `was ${r.old_slugs.join(', ')}`) : null),
      h('div', { class: 'fbadges' }, h('span', { class: `badge plan-${currentPlan(plan)}${r.demo ? ' demo' : ''}` }, pname), tone !== 'ok' ? h('span', { class: `badge ${tone}` }, label) : null)),
    h('div', { class: 'ftrad' }, trad, h('span', { class: 'muted small' }, `since ${fmt(r.created_at)}`)),
    h('div', { class: 'ffacts' },
      fact('Plan', pname, pnote || null),
      fact('Relatives signed in', people, count && count.living ? null : count?.people ? `${count.people} in the tree` : 'tree empty'),
      fact('Last sign-in', ago(count?.last_seen))),
    h('div', { class: 'fstore' },
      h('div', { class: 'meter', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': full, 'aria-label': `Storage used: ${full}%` }, h('span', { class: 'fill', 'data-w': String(Math.max(full, used ? 2 : 0)) })),
      h('small', { class: 'muted' }, `${gb(used)} of ${qgb} GB`)),
    r.demo ? null : deleteBox(r, key, refresh),
    say);
}

/** Delete a family's website: two steps (what goes, then type the address and DELETE). No email is sent. */
function deleteBox(r, key, refresh) {
  const box = h('div', { class: 'fdel' });
  const site = `${r.slug}.vatavan.com`;
  const start = () => box.replaceChildren(h('button', { class: 'link danger', type: 'button', onclick: step1 }, 'Delete this website…'));
  const step1 = () => box.replaceChildren(h('div', { class: 'fdel-card' },
    h('p', {}, h('b', {}, `Delete ${r.family_name}’s website?`)),
    h('ul', { class: 'small' }, h('li', {}, `${site} and everything in it (tree, profiles, photos, notes, letters) are deleted for good.`),
      h('li', {}, 'Logins that belong only to this family are deleted. Any renewal stops at once; nothing is refunded.'),
      h('li', {}, 'No email is sent. The address stays taken; receipts stay in Orders.')),
    h('div', { class: 'row' }, h('button', { class: 'btn small danger', type: 'button', onclick: step2 }, 'Yes, continue'), h('button', { class: 'link', type: 'button', onclick: start }, 'Cancel'))));
  const step2 = () => {
    const a = h('input', { placeholder: r.slug, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Type the web address' });
    const w = h('input', { placeholder: 'DELETE', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Type DELETE' });
    const err = h('p', { class: 'small bad', role: 'alert' });
    const go = h('button', { class: 'btn small danger', type: 'button', disabled: true, onclick: async () => {
      go.disabled = true; go.textContent = 'Deleting…'; err.textContent = '';
      try { await admin.deleteFamily(key, r.slug, a.value.trim(), w.value.trim()); box.replaceChildren(h('p', { class: 'small' }, `${site} has been deleted.`)); setTimeout(refresh, 1200); }
      catch (x) { err.textContent = x.message; go.textContent = 'Delete forever'; go.disabled = false; }
    } }, 'Delete forever');
    const check = () => { go.disabled = !(a.value.trim() === r.slug && w.value.trim() === 'DELETE'); };
    a.oninput = check; w.oninput = check;
    box.replaceChildren(h('div', { class: 'fdel-card' },
      h('p', {}, h('b', {}, 'This can’t be undone.')),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, `Type the address: ${r.slug}`), a),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Type DELETE'), w), err,
      h('div', { class: 'row' }, go, h('button', { class: 'link', type: 'button', onclick: start }, 'Cancel'))));
    a.focus();
  };
  start();
  return box;
}

/** Every payment with its receipt: newest first, a total, refunds marked. */
function ordersPanel(orders = []) {
  const inr = (p) => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const METHOD = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', emandate: 'Bank mandate', wallet: 'Wallet' };
  const KIND = { family: 'Family', storage: 'Storage', lifetime: 'Lifetime', support: 'Gift' };
  const net = orders.reduce((n, o) => n + o.amount - (o.refunded_amount || 0), 0);
  const refunded = orders.reduce((n, o) => n + (o.refunded_amount || 0), 0);
  return h('div', {},
    h('div', { class: 'stats' }, tile(orders.length, 'payments', 0), tile(inr(net), 'kept, after refunds', 1), tile(inr(refunded), 'refunded', 2),
      tile(orders.filter((o) => o.kind === 'family').length, 'Family payments', 3)),
    h('div', { class: 'card rise', style: '--i:4' }, h('h3', {}, 'Orders and receipts'),
      h('p', { class: 'muted' }, 'Every payment Razorpay confirmed, newest first. Each one was emailed to the family’s admin as a numbered receipt.'),
      orders.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'orders' },
        h('thead', {}, h('tr', {}, ['Receipt', 'Date', 'Family', 'Item', 'Paid by', 'Amount', 'Status'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, orders.map((o) => h('tr', {},
          h('td', {}, h('b', {}, o.number), h('br'), h('small', { class: 'muted' }, o.provider_payment_id)),
          h('td', {}, when(o.paid_at)),
          h('td', {}, o.family_name || '–', o.slug ? h('br') : null, o.slug ? h('small', { class: 'muted' }, `${o.slug}.vatavan.com`) : null),
          h('td', {}, h('span', { class: `badge plan-${o.kind === 'storage' ? 'family' : o.kind}` }, KIND[o.kind] || o.kind), ' ', o.description, o.voucher ? h('small', { class: 'muted' }, ` · ${o.voucher}`) : null),
          h('td', {}, METHOD[o.method] || o.method || '–'),
          h('td', { class: 'amt' }, inr(o.amount)),
          h('td', {}, o.refunded_amount ? h('span', { class: 'badge wait' }, o.refunded_amount >= o.amount ? 'Refunded' : `${inr(o.refunded_amount)} refunded`) : h('span', { class: 'badge ok' }, 'Paid'),
            o.emailed_at ? null : h('small', { class: 'muted' }, ' · receipt not emailed')))))))
        : h('p', { class: 'muted' }, 'No payments yet.')));
}

/** Families: paid and free shown apart, what comes in, every family as a card; closed ones folded away. */
function intake(hs, ctx, sh = {}) {
  const all = (hs?.recent || []);
  const counts = Object.fromEntries((sh.counts || []).map((c) => [c.slug, c]));
  const plans = sh.plans || {}, money = sh.money || {};
  const liveRows = all.filter((r) => LIVE.includes(r.status)), closed = all.filter((r) => !LIVE.includes(r.status));
  const isPaid = (r) => !r.demo && currentPlan(plans[r.slug]) !== 'free';
  const paidRows = liveRows.filter(isPaid), freeRows = liveRows.filter((r) => !isPaid(r));
  const by = { family: paidRows.filter((r) => currentPlan(plans[r.slug]) === 'family').length, lifetime: paidRows.filter((r) => currentPlan(plans[r.slug]) === 'lifetime').length };
  const totalBytes = (sh.counts || []).reduce((n, c) => n + Number(c.photo_bytes || 0), 0);
  const joined = (sh.counts || []).reduce((n, c) => n + c.joined, 0);
  const t = hs?.today || {};
  const week = liveRows.filter((r) => Date.now() - new Date(r.created_at).getTime() < 7 * 86_400_000).length;
  const group = (title, note, rows, paid) => {
    const box = h('div', { class: 'fgrid' });
    const paint = (q = '') => {
      const want = q.trim().toLowerCase();
      const shown = rows.filter((r) => !want || [r.family_name, r.slug, NAME[r.community]].some((x) => String(x || '').toLowerCase().includes(want)));
      box.replaceChildren(...(shown.length ? shown.map((r, i) => familyCard(r, i, { ...ctx, count: counts[r.slug], plan: plans[r.slug], paid }))
        : [h('p', { class: 'muted' }, rows.length ? 'No family matches that.' : paid ? 'No paying families yet.' : 'No free families.')]));
    };
    paint();
    return h('div', { class: `card rise fgroup ${paid ? 'paid' : 'free'}`, style: `--i:${paid ? 4 : 5}` },
      h('div', { class: 'row spread' }, h('h3', {}, title, h('span', { class: 'count' }, String(rows.length))), h('span', { class: 'muted small' }, note),
        rows.length > 3 ? h('input', { type: 'search', class: 'fsearch', placeholder: 'Find a family, address or tradition', 'aria-label': `Find a ${paid ? 'paying' : 'free'} family`, oninput: (e) => paint(e.target.value) }) : null),
      box);
  };
  return h('div', { class: 'intake' },
    h('div', { class: 'stats' },
      tile(liveRows.length, 'family websites', 0), tile(paidRows.length, 'paying families', 1), tile(freeRows.length, 'on Free (and demo)', 2), tile(week, 'new this week', 3),
      tile(by.family, 'on Family', 4), tile(by.lifetime, 'on Lifetime', 5), tile(joined, 'relatives signed in', 6), tile(gb(totalBytes), 'photos stored', 7)),
    h('div', { class: 'card rise money', style: '--i:3' },
      h('h3', {}, 'Coming in'),
      h('div', { class: 'mrow' },
        h('div', {}, h('b', {}, rupees((money.yearly || 0) / 100)), h('span', {}, 'a year, from Family plans and extra storage')),
        h('div', {}, h('b', {}, rupees((money.lifetime || 0) / 100)), h('span', {}, 'from Lifetime plans, once')),
        h('div', {}, h('b', {}, rupees((money.support || 0) / 100)), h('span', {}, `from ${money.supporters || 0} supporter${money.supporters === 1 ? '' : 's'} on Free`)))),
    group('Paying families', 'Family and Lifetime', paidRows, true),
    group('Free families', 'Free plan and demo sites', freeRows, false),
    closed.length ? h('details', { class: 'card closed' }, h('summary', {}, `Closed websites (${closed.length})`),
      h('ul', {}, closed.map((r) => h('li', {}, h('b', {}, r.family_name), ` · ${r.slug}.vatavan.com · ${STATUS[r.status]?.[0] || r.status} · started ${fmt(r.created_at)}`)))) : null,
    hs?.funnel ? h('div', { class: 'card rise', style: '--i:6' }, h('h3', {}, 'From visit to family website'), h('p', { class: 'muted' }, 'All time. The share is of everyone who opened vatavan.com.'),
      h('div', { class: 'hbars' }, [['Opened vatavan.com', hs.funnel.visits], ['Opened the sign-up page', hs.funnel.signup_views], ['Signed up', hs.funnel.signups], ['Started a family website', hs.funnel.requests]].map(([label, n]) => h('div', { class: 'hbar' },
        h('span', { class: 'hl' }, label), h('span', { class: 'track' }, h('span', { class: 'fill', 'data-w': Math.round(((n || 0) / Math.max(1, hs.funnel.visits)) * 100) })),
        h('span', { class: 'hn' }, `${n || 0} · ${pct(n || 0, hs.funnel.visits)}`))))) : null);
}

function dashboard(s, signOut, ctx = {}) {
  const viewsToday = s.views_by_day.filter((v) => v.day === new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })).reduce((a, v) => a + v.n, 0);
  const viewsByDay = Object.entries(s.views_by_day.reduce((m, v) => ((m[v.day] = (m[v.day] || 0) + v.n), m), {})).map(([day, n]) => ({ day, n }));
  const hs = s.hosted || {};
  const signups = () => h('div', {},
    h('div', { class: 'stats' }, tile(s.signups, 'sign-ups', 0), tile(s.last7, 'in the last 7 days', 1), tile(s.active7, 'active in the last 7 days', 2), tile(viewsToday, 'page views today', 3)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card rise', style: '--i:2' }, h('h3', {}, 'Sign-ups per day'), h('p', { class: 'muted' }, 'Last 60 days'), bars(fill60(s.by_day), 'sign-ups')),
      h('div', { class: 'card rise', style: '--i:3' }, h('h3', {}, 'Page views per day'), h('p', { class: 'muted' }, 'Last 60 days, all pages'), bars(fill60(viewsByDay), 'views'))),
    h('div', { class: 'grid3' },
      breakdown('Traditions', s.community, (k) => NAME[k] || k, 4),
      breakdown('Country', s.country, undefined, 5), breakdown('City', s.city, undefined, 6),
      breakdown('Family size', s.family_size, (k) => SIZE[k] || k, 7)),
    h('div', { class: 'card rise', style: '--i:8' }, h('h3', {}, 'Latest sign-ups'),
      s.recent.length ? h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['When', 'Name', 'Email', 'Family', 'Traditions', 'Place', 'Size', 'Got to'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, s.recent.map((r) => h('tr', {},
          h('td', {}, fmt(r.created_at)), h('td', {}, r.name), h('td', {}, h('a', { href: `mailto:${r.email}` }, r.email)), h('td', {}, r.family_name || ''),
          h('td', {}, NAME[r.community] || r.community || h('span', { class: 'muted' }, 'Not chosen')), h('td', {}, [r.city, r.country].filter(Boolean).join(', ')), h('td', {}, SIZE[r.family_size] || ''),
          h('td', {}, (STEPS.filter(([k]) => r.steps.includes(k)).pop() || STEPS[0])[1])))))) : h('p', { class: 'muted' }, 'No sign-ups yet.')),
  );
  const panel = h('div', { class: 'apanel', role: 'tabpanel' });
  const tabs = [['sites', 'Families', (hs.recent || []).filter((r) => LIVE.includes(r.status)).length], ['orders', 'Orders', (s.orders || []).length], ['people', 'Sign-ups and visits', s.signups]];
  const ind = h('span', { class: 'tind', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'atabs', role: 'tablist', 'aria-label': 'Admin views' }, ind,
    tabs.map(([id, label, n]) => h('button', { role: 'tab', type: 'button', 'data-tab': id, onclick: () => pick(id) }, label, h('span', { class: 'count' }, String(n || 0)))));
  const pick = (id) => {
    ctx.setTab?.(id); ctx.tab = id;
    bar.querySelectorAll('[role=tab]').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) requestAnimationFrame(() => { ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`; }); });
    panel.replaceChildren(id === 'sites' ? intake(hs, ctx, s.shared) : id === 'orders' ? ordersPanel(s.orders) : signups());
    countUp(panel);
  };
  bar.addEventListener('keydown', (e) => { if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; const i = tabs.findIndex(([id]) => id === (ctx.tab || 'sites')); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]; ctx.tab = n; pick(n); bar.querySelector(`[data-tab=${n}]`).focus(); });
  const updated = h('span', { class: 'live' }, h('i', { 'aria-hidden': 'true' }), `Live · updated ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`);
  const wrap = h('div', { class: 'adash' },
    h('div', { class: 'ahead rise' },
      h('div', {}, h('h2', {}, 'Vatavan, at a glance.'), h('p', { class: 'muted' }, updated)),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost small', onclick: (e) => { e.currentTarget.classList.add('spin'); ctx.refresh(); } }, h('span', { class: 'ricon', 'aria-hidden': 'true' }, '↻'), ' Refresh'),
        h('button', { class: 'btn ghost small', onclick: () => download(`vatavan-signups-${new Date().toISOString().slice(0, 10)}.csv`, csv(s.recent), 'text/csv') }, 'Sign-ups (CSV)'),
        h('button', { class: 'link', onclick: signOut }, 'Sign out'))),
    bar, panel);
  setTimeout(() => pick(ctx.tab || 'sites'), 0);
  return wrap;
}

/** Numbers roll up to their value once (none under reduced motion, or on a quiet refresh). */
function countUp(scope) {
  const els = scope.querySelectorAll('.stat b[data-n]');
  if (calm() || scope.closest('.calm')) return;
  els.forEach((el, k) => {
    const end = Number(el.dataset.n), suffix = el.dataset.s || '', t0 = performance.now() + k * 60, dur = 700;
    const step = (t) => { const p = Math.min(1, Math.max(0, (t - t0) / dur)); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))).toLocaleString('en-IN') + suffix; if (p < 1) requestAnimationFrame(step); };
    el.textContent = '0' + suffix; requestAnimationFrame(step);
  });
}

const tile = (n, label, i = 0) => {
  const m = typeof n === 'number' ? (Number.isInteger(n) ? [n, ''] : null) : /^(\d+)(%?)$/.exec(String(n))?.slice(1).map((x, j) => (j ? x : Number(x)));
  return h('div', { class: 'stat rise', style: `--i:${i}` },
    h('b', m ? { 'data-n': m[0], 'data-s': m[1] } : {}, typeof n === 'number' ? n.toLocaleString('en-IN') : String(n)), h('span', {}, label));
};

function fill60(rows) {
  const by = Object.fromEntries(rows.map((r) => [String(r.day).slice(0, 10), r.n]));
  const out = []; const today = new Date();
  for (let i = 59; i >= 0; i--) { const d = new Date(today.getTime() - i * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); out.push({ day: d, n: by[d] || 0 }); }
  return out;
}

/** Vertical bars, one series, one hue; a tooltip on each bar; the table view is the hidden list. */
function bars(rows, unit, period = '60 days') {
  const max = Math.max(1, ...rows.map((r) => r.n)), W = 600, H = 140, bw = W / rows.length;
  const tip = h('div', { class: 'tip', role: 'status' });
  const svg = h('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'chart', role: 'img', 'aria-label': `${unit} per day` },
    h('line', { x1: 0, x2: W, y1: H, y2: H, class: 'axis' }),
    rows.map((r, i) => {
      const bh = r.n ? Math.max(3, (r.n / max) * (H - 8)) : 0;
      const g = h('g', { class: 'barhit', tabindex: r.n ? '0' : null },
        h('rect', { x: i * bw, y: 0, width: bw, height: H, class: 'hit' }),
        bh ? h('rect', { x: i * bw + 1, y: H - bh, width: Math.max(1, bw - 2), height: bh, rx: Math.min(4, (bw - 2) / 2), class: 'bar', style: `--d:${(i * 12)}ms` }) : null);
      const say = () => { tip.textContent = `${fmt(r.day)}: ${r.n} ${unit}`; };
      g.addEventListener('mouseenter', say); g.addEventListener('focus', say);
      return g;
    }),
    h('text', { x: 0, y: H + 14, class: 'ticks' }, fmt(rows[0].day)), h('text', { x: W, y: H + 14, class: 'ticks', 'text-anchor': 'end' }, 'today'),
    h('text', { x: W, y: 10, class: 'ticks', 'text-anchor': 'end' }, `max ${max}`));
  const total = rows.reduce((a, r) => a + r.n, 0);
  tip.textContent = `${total} ${unit} in ${period}. Point at a bar for its day.`;
  return h('div', {}, svg, tip,
    h('details', { class: 'tableview' }, h('summary', {}, 'Show as a table'),
      h('table', {}, h('tbody', {}, rows.filter((r) => r.n).map((r) => h('tr', {}, h('td', {}, fmt(r.day)), h('td', {}, String(r.n))))))));
}

/** Horizontal bars with the label and number written beside each (no colour-only meaning). */
function hbars(entries, max) {
  return h('div', { class: 'hbars' }, entries.map(([label, n]) => h('div', { class: 'hbar' },
    h('span', { class: 'hl' }, label), h('span', { class: 'track' }, h('span', { class: 'fill', 'data-w': Math.round((n / max) * 100) })), h('span', { class: 'hn' }, String(n)))));
}

function breakdown(title, obj, label = (k) => k, i = 0) {
  const entries = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => [label(k), n]);
  return h('div', { class: 'card rise', style: `--i:${i}` }, h('h3', {}, title), entries.length ? hbars(entries, Math.max(1, ...entries.map((e) => e[1]))) : h('p', { class: 'muted' }, 'Nothing yet.'));
}

function csv(rows) {
  const cols = ['created_at', 'name', 'email', 'family_name', 'community', 'city', 'country', 'family_size', 'last_seen_at', 'steps'];
  const cell = (v) => { const s = Array.isArray(v) ? v.join(' ') : v == null ? '' : String(v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
