// Admin numbers: who signs up, how far they get, how many visit. Behind a password set once (stored as a hash on the server).
// The password lives only in this tab (sessionStorage). Charts: one series each, one hue, a tooltip on every bar, a table view.
import { h, download } from './ui.js';
import { admin } from './api.js';
import { TRADITIONS } from './landing.js';
import { COSTS, siteCost } from './costs.js';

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
      const out = () => { stop(); try { sessionStorage.removeItem(KEY); } catch { /* fine */ } key = ''; login(); };
      if (!root.isConnected && !firstPaint) { stop(); return; }
      root.classList.toggle('calm', !firstPaint);
      root.replaceChildren(dashboard(s, out, { key, refresh: () => show(true), tab, setTab: (t) => { tab = t; } }));
      firstPaint = false;
      if (!timer) timer = setInterval(() => { if (!root.isConnected) return stop(); if (document.visibilityState === 'visible') show(true); }, 60_000);
    }
    catch (e) { stop(); login(e.data?.claim ? 'claim' : 'signin', e.data?.claim ? '' : e.message); }
  };
  const login = (mode = 'signin', error = '') => {
    const input = h('input', { type: 'password', autocomplete: mode === 'claim' ? 'new-password' : 'current-password', 'aria-label': 'Admin password' });
    const code = h('input', { type: 'text', autocomplete: 'one-time-code', spellcheck: 'false', 'aria-label': 'Setup code' });
    const err = h('p', { class: 'bad', role: 'alert' }, error);
    root.replaceChildren(h('div', { class: 'card narrow rise' },
      h('h2', {}, mode === 'claim' ? 'Choose the admin password.' : 'Admin numbers.'),
      h('p', {}, mode === 'claim' ? 'This is the first time. Type the one-time setup code you were given, then choose a password of at least 12 characters and keep it safe: it is stored only as a fingerprint, so nobody can tell you what it was.' : 'Sign in with the admin password.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        if (mode === 'claim') { try { await admin.claim(input.value, code.value.trim()); } catch (x) { err.textContent = x.message; return; } }
        key = input.value; firstPaint = true; show();
      } }, mode === 'claim' ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Setup code'), code) : null,
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, mode === 'claim' ? 'New password' : 'Password'), input), err,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, mode === 'claim' ? 'Set it and open the numbers' : 'Open the numbers'),
          mode === 'signin' ? h('button', { class: 'link', type: 'button', onclick: () => login('claim') }, 'First time here?') : null))));
    setTimeout(() => (mode === 'claim' ? code : input).focus(), 0);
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
const BUILD_STEPS = 13;
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
function familyCard(r, i, { key, refresh, compute, live }) {
  const [label, tone] = STATUS[r.status] || [r.status, 'wait'];
  const stuck = r.status === 'failed' || (r.status === 'provisioning' && r.attempts >= 3);
  const say = h('small', { class: 'fsay', role: 'status', 'aria-live': 'polite' });
  const again = h('button', { class: 'btn ghost small', onclick: async (e) => {
    e.currentTarget.disabled = true; say.textContent = 'Queuing…';
    try { await admin.requeue(key, r.slug); say.textContent = 'Queued. Building shortly.'; setTimeout(refresh, 1500); } catch (x) { say.textContent = x.message; }
  } }, 'Try again');
  const trad = r.community ? h('span', { class: 'chip' }, NAME[r.community] || r.community) : (() => {
    const sel = h('select', { 'aria-label': `Traditions for ${r.family_name}`, class: 'tsel', onchange: async (e) => {
      const v = e.target.value; if (!v) return; sel.disabled = true; say.textContent = 'Saving…';
      try { await admin.community(key, r.slug, v); say.textContent = `Saved. Rebuilding with ${NAME[v] || v}.`; setTimeout(refresh, 1500); }
      catch (x) { say.textContent = x.message; sel.disabled = false; }
    } }, h('option', { value: '' }, 'Not chosen · choose'), TRADITIONS.map(([id, n]) => h('option', { value: id }, n)));
    return sel;
  })();
  const step = r.status === 'provisioning' && r.step != null ? Math.min(BUILD_STEPS, r.step) : null;
  const site = `${r.slug}.vatavan.com`;
  return h('article', { class: `fcard rise tone-${tone}`, style: `--i:${Math.min(i, 12)}` },
    h('header', {},
      h('div', {}, h('h4', {}, r.family_name), r.status === 'ready' ? h('a', { href: `https://${site}`, target: '_blank', rel: 'noopener', class: 'faddr' }, site, ' ↗') : h('span', { class: 'faddr' }, site),
        (r.old_slugs || []).length ? h('small', { class: 'muted' }, ` · was ${r.old_slugs.join(', ')}`) : null),
      h('div', { class: 'fbadges' }, r.demo ? h('span', { class: 'badge demo' }, 'Demo') : null, h('span', { class: `badge ${tone}` }, label))),
    step != null ? h('div', { class: 'progress mini', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': BUILD_STEPS, 'aria-valuenow': step, 'aria-label': `Step ${step} of ${BUILD_STEPS}` },
      h('span', { class: 'fill', 'data-w': String(Math.round((step / BUILD_STEPS) * 100)) })) : null,
    h('dl', {},
      h('div', {}, h('dt', {}, 'Traditions'), h('dd', {}, trad)),
      h('div', {}, h('dt', {}, 'Asked'), h('dd', {}, when(r.created_at))),
      h('div', {}, h('dt', {}, r.status === 'queued' ? 'Promised' : 'Ready in'), h('dd', {}, r.status === 'queued' && r.eta_at ? when(r.eta_at) : r.minutes != null ? `${r.minutes} min` : '–')),
      h('div', {}, h('dt', {}, 'Build compute'), h('dd', {}, (() => { const c = compute?.by_family?.[r.slug]; return c ? `${c.minutes} min · ${c.builds} build${c.builds === 1 ? '' : 's'}` : '–'; })())),
      h('div', { class: 'wide' }, h('dt', {}, 'Cost to Vatavan (estimate)'), h('dd', {}, (() => {
        if (['cancelled', 'deleted'].includes(r.status)) return '–';
        const c = siteCost(r, live);
        return h('details', { class: 'cost' }, h('summary', {}, `${rupees(c.toDate)} so far · ${rupees(c.month)} a month`),
          h('ul', {}, c.parts.map(([what, v]) => h('li', {}, h('span', {}, what), h('b', {}, v ? rupees(v) + '/mo' : 'free')))));
      })())),
      h('div', {}, h('dt', {}, 'Plan'), h('dd', {}, r.demo ? 'Demo · never expires' : r.subscription === 'active' ? (r.plan || 'Paid') : r.trial_ends_at ? `Trial to ${fmt(r.trial_ends_at)}` : '–'))),
    h('footer', {}, say, stuck ? again : null));
}

/** Intake: how many come, ask for a site and get one, how fast, and every family's site with its state. */
function intake(hs, ctx) {
  if (!hs?.funnel) return h('p', { class: 'muted' }, 'No hosted families yet.');
  const f = hs.funnel, t = hs.today || {}, m = hs.minutes_to_ready || {}, tr = hs.trials || {};
  const steps = [['Opened vatavan.com', f.visits], ['Opened the sign-up page', f.signup_views], ['Signed up', f.signups], ['Asked for a family site', f.requests], ['Site ready', f.ready]];
  const days = (hs.intake_by_day || []);
  const all = hs.recent || [];
  const live = all.filter((r) => ['ready', 'queued', 'provisioning', 'paused'].includes(r.status)).length;
  const monthly = live ? (COSTS.perSiteUsd * live + COSTS.sharedUsd) * COSTS.usdInr : COSTS.sharedUsd * COSTS.usdInr;
  const list = h('div', { class: 'fgrid' });
  const paint = (q = '') => {
    const want = q.trim().toLowerCase();
    const rows = all.filter((r) => !want || [r.family_name, r.slug, NAME[r.community], STATUS[r.status]?.[0]].some((x) => String(x || '').toLowerCase().includes(want)));
    list.replaceChildren(...(rows.length ? rows.map((r, i) => familyCard(r, i, { ...ctx, compute: hs.compute, live })) : [h('p', { class: 'muted' }, all.length ? 'No family matches that.' : 'No family has asked for a site yet.')]));
  };
  paint();
  return h('div', { class: 'intake' },
    h('div', { class: 'stats' },
      tile(t.signups || 0, 'sign-ups today', 0), tile(t.requests || 0, 'site requests today', 1), tile(t.ready || 0, 'sites ready today', 2),
      tile(m.median == null ? '–' : m.median, 'minutes to ready, typically', 3),
      tile(m.measured ? pct(m.under60, m.measured) : '–', 'ready within 60 minutes', 4),
      tile(tr.active || 0, 'free trials running', 5), tile(tr.ending3 || 0, 'trials ending soon', 6), tile(tr.paid || 0, 'paying families', 7)),
    h('div', { class: 'card rise', style: '--i:3' },
      h('div', { class: 'row spread' }, h('h3', {}, `Family sites`, h('span', { class: 'count' }, String(all.length))),
        h('span', { class: 'compute', title: 'Estimate: Supabase databases and plan, domain; Cloudflare, Resend and GitHub builds are free today.' }, `Running cost about ${rupees(monthly)} a month for ${live} site${live === 1 ? '' : 's'}`,
          hs.compute ? ` · builds ${hs.compute.minutes} min (free)` : ''),
        all.length > 3 ? h('input', { type: 'search', class: 'fsearch', placeholder: 'Find a family, address or tradition', 'aria-label': 'Find a family', oninput: (e) => paint(e.target.value) }) : null),
      list),
    h('div', { class: 'grid2' },
      h('div', { class: 'card rise', style: '--i:4' }, h('h3', {}, 'From visit to site'), h('p', { class: 'muted' }, 'All time. The share is of everyone who opened vatavan.com.'),
        h('div', { class: 'hbars' }, steps.map(([label, n]) => h('div', { class: 'hbar' },
          h('span', { class: 'hl' }, label), h('span', { class: 'track' }, h('span', { class: 'fill', 'data-w': Math.round(((n || 0) / Math.max(1, f.visits)) * 100) })),
          h('span', { class: 'hn' }, `${n || 0} · ${pct(n || 0, f.visits)}`))))),
      h('div', { class: 'card rise', style: '--i:5' }, h('h3', {}, 'Site requests per day'), h('p', { class: 'muted' }, 'Last 30 days'),
        bars(days.map((d) => ({ day: d.day, n: d.requests })), 'requests', '30 days'))));
}

function dashboard(s, signOut, ctx = {}) {
  const viewsToday = s.views_by_day.filter((v) => v.day === new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })).reduce((a, v) => a + v.n, 0);
  const viewsByDay = Object.entries(s.views_by_day.reduce((m, v) => ((m[v.day] = (m[v.day] || 0) + v.n), m), {})).map(([day, n]) => ({ day, n }));
  const funnel = STEPS.map(([k, label]) => [label, k === 'signed' ? s.signups : (s.steps[k] || 0)]);
  const hs = s.hosted || {};
  const busy = (hs.by_status?.queued || 0) + (hs.by_status?.provisioning || 0);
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
    h('details', { class: 'card' }, h('summary', {}, 'Old do-it-yourself setup: how far people got'), h('p', { class: 'muted' }, 'Steps of the self-host wizard (only reachable by direct link now).'), hbars(funnel, s.signups || 1)));
  const panel = h('div', { class: 'apanel', role: 'tabpanel' });
  const tabs = [['sites', 'Family sites', (hs.recent || []).length], ['people', 'Sign-ups and visits', s.signups]];
  const ind = h('span', { class: 'tind', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'atabs', role: 'tablist', 'aria-label': 'Admin views' }, ind,
    tabs.map(([id, label, n]) => h('button', { role: 'tab', type: 'button', 'data-tab': id, onclick: () => pick(id) }, label, h('span', { class: 'count' }, String(n || 0)))));
  const pick = (id) => {
    ctx.setTab?.(id); ctx.tab = id;
    bar.querySelectorAll('[role=tab]').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) requestAnimationFrame(() => { ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`; }); });
    panel.replaceChildren(id === 'sites' ? intake(hs, ctx) : signups());
    countUp(panel);
  };
  bar.addEventListener('keydown', (e) => { if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; const i = tabs.findIndex(([id]) => id === (ctx.tab || 'sites')); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]; ctx.tab = n; pick(n); bar.querySelector(`[data-tab=${n}]`).focus(); });
  const updated = h('span', { class: 'live' }, h('i', { 'aria-hidden': 'true' }), `Live · updated ${new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`);
  const wrap = h('div', { class: 'adash' },
    h('div', { class: 'ahead rise' },
      h('div', {}, h('h2', {}, 'Vatavan, at a glance.'), h('p', { class: 'muted' }, updated, busy ? h('span', { class: 'badge busy pulse' }, ` ${busy} building or queued`) : null)),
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
