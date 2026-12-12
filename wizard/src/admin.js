// Admin numbers: who signs up, how far they get, how many visit. Behind a password set once (stored as a hash on the server).
// The sign-in (a session token, never the password) is remembered in this browser (localStorage) until it ends on the
// server after 12 hours or you sign out; any refusal forgets it. Charts: one series each, one hue, a tooltip on every bar, a table view.
import { h, download } from './ui.js';
import { admin } from './api.js';
import { TRADITIONS } from './landing.js';
import { PLANS, VOUCHER_PERCENT, currentPlan } from './plans.js';

const NAME = Object.fromEntries(TRADITIONS.map(([id, n]) => [id, n]));
/** how far a sign-up got on today's path: sign up → confirm email → ask for a website → it's built → paid */
function gotTo(r) {
  const st = r.site?.status;
  if (r.site?.demo) return 'Demo site';
  if (r.site?.paid) return 'Website ready · paid';
  if (st === 'ready') return 'Website ready';
  if (st === 'deleted' || st === 'cancelled') return 'Website closed';
  if (st === 'closing') return 'Website closing';
  if (st === 'failed') return 'Build failed';
  if (st) return 'Website being built';
  return r.verified_at ? 'Confirmed email' : 'Signed up';
}
const STEPS = [['signed', 'Signed up'], ['sheet_checked', 'Checked their family sheet'], ['settings_saved', 'Saved their settings'],
  ['seed_made', 'Made their family file'], ['accounts_started', 'Started the accounts'], ['accounts_done', 'Finished the accounts']];
const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const KEY = 'vatavan-admin';
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function adminPage() {
  const root = h('section', { class: 'admin' });
  let key = ''; try { key = localStorage.getItem(KEY) || ''; } catch { /* fine */ }
  let tab = 'sites', timer = null, firstPaint = true;
  const stop = () => { clearInterval(timer); timer = null; };
  // quiet refresh every minute while the page is in front; the first paint animates, later ones just update
  const show = async (quiet = false) => {
    if (!quiet) root.replaceChildren(skeleton());
    try {
      const s = await admin.stats(key); try { localStorage.setItem(KEY, key); } catch { /* fine */ }
      const out = () => { stop(); admin.logout(key); try { localStorage.removeItem(KEY); } catch { /* fine */ } key = ''; login(); };
      if (!root.isConnected && !firstPaint) { stop(); return; }
      root.classList.toggle('calm', !firstPaint);
      root.replaceChildren(dashboard(s, out, { key, refresh: () => show(true), tab, setTab: (t) => { tab = t; } }));
      firstPaint = false;
      if (!timer) timer = setInterval(() => { if (!root.isConnected) return stop(); if (document.visibilityState === 'visible') show(true); }, 60_000);
    }
    catch (e) { stop(); try { localStorage.removeItem(KEY); } catch { /* fine */ } key = ''; login(e.data?.claim ? 'claim' : 'signin', e.data?.claim || e.data?.signin ? '' : e.message); }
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

/** Every live family in one table: filter (All / Paying / Free / Demo), search, sort by any column, a row opens for actions.
 *  Motion: rows rise in turn, meters grow from empty, numbers roll up, sorting slides rows to their new place. None of it
 *  under reduced motion or on the quiet minute refresh. */
function familiesTable(rows, ctx, counts, plans) {
  const isPaid = (r) => !r.demo && currentPlan(plans[r.slug]) !== 'free';
  const kind = (r) => (r.demo ? 'demo' : isPaid(r) ? 'paid' : 'free');
  const n = { all: rows.length, paid: rows.filter((r) => kind(r) === 'paid').length, free: rows.filter((r) => kind(r) === 'free').length, demo: rows.filter((r) => kind(r) === 'demo').length };
  const facts = (r) => {
    const c = counts[r.slug] || {}, used = Number(c.photo_bytes || 0), qgb = c.quota_gb || 2;
    return { c, used, qgb, full: Math.min(100, Math.round((used / (qgb * 1024 ** 3)) * 100)), joinedPct: c.living ? Math.round((c.joined / c.living) * 100) : 0,
      seen: c.last_seen ? new Date(c.last_seen).getTime() : 0 };
  };
  const SORT = {
    family: (r) => String(r.family_name || r.slug).toLowerCase(),
    plan: (r) => ['lifetime', 'family', 'free'].indexOf(r.demo ? 'free' : currentPlan(plans[r.slug])) + (r.demo ? 0.5 : 0),
    people: (r) => facts(r).c.joined || 0, seen: (r) => -facts(r).seen, photos: (r) => -facts(r).used, since: (r) => -new Date(r.created_at).getTime(),
  };
  let filter = 'all', q = '', sortBy = 'plan', dir = 1, open = null;
  const reduce = () => calm() || document.querySelector('.admin.calm');
  const tbody = h('tbody', {});
  const say = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const head = (id, label, cls = '') => {
    const th = h('th', { scope: 'col', class: `sortable ${cls}`, 'aria-sort': sortBy === id ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
      h('button', { type: 'button', onclick: () => { dir = sortBy === id ? -dir : 1; sortBy = id; paint(true); } }, label, h('span', { class: 'sarrow', 'aria-hidden': 'true' })));
    return th;
  };
  const thead = h('thead', {});
  const row = (r, i) => {
    const { c, used, qgb, full, joinedPct, seen } = facts(r);
    const [pname, pnote] = planLabel(r, plans[r.slug]);
    const [label, tone] = STATUS[r.status] || [r.status, 'wait'];
    const site = `${r.slug}.vatavan.com`;
    const fresh = seen && Date.now() - seen < 86_400_000;
    const people = !c.living && !c.joined ? h('span', { class: 'muted' }, c.people ? `${c.people} in the tree` : 'tree empty')
      : h('div', { class: 'cellbar' }, h('span', { class: 'cellnum' }, h('b', { 'data-n': c.joined || 0 }, String(c.joined || 0)), c.living ? ` of ${c.living}` : ' signed in'),
        h('span', { class: 'mini' }, h('span', { class: 'fill', 'data-w': String(joinedPct) })));
    const tr = h('tr', { class: `frow k-${kind(r)} tone-${tone}${open === r.slug ? ' open' : ''}`, tabindex: '0', 'data-slug': r.slug,
      'aria-expanded': open === r.slug ? 'true' : 'false',
      onclick: (e) => { if (e.target.closest('a,button,select,input')) return; open = open === r.slug ? null : r.slug; paint(false); },
      onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tr) { e.preventDefault(); open = open === r.slug ? null : r.slug; paint(false); } } },
      h('td', { 'data-label': 'Family', class: 'fcell' },
        h('span', { class: 'fname' }, r.family_name || r.slug),
        h('a', { href: `https://${site}`, target: '_blank', rel: 'noopener', class: 'faddr' }, site, ' ↗'),
        h('span', { class: 'fmeta' }, r.community ? h('span', { class: 'chip' }, NAME[r.community] || r.community) : h('span', { class: 'chip off' }, 'No traditions yet'),
          (r.old_slugs || []).length ? h('small', { class: 'muted' }, `was ${r.old_slugs.join(', ')}`) : null)),
      h('td', { 'data-label': 'Plan' }, h('span', { class: `badge plan-${currentPlan(plans[r.slug])}${r.demo ? ' demo' : ''}` }, pname),
        tone !== 'ok' ? h('span', { class: `badge ${tone}` }, label) : null, pnote ? h('small', { class: 'muted cellnote' }, pnote) : null),
      h('td', { 'data-label': 'Relatives signed in' }, people),
      h('td', { 'data-label': 'Last sign-in' }, h('span', { class: `seen${fresh ? ' fresh' : ''}` }, h('i', { 'aria-hidden': 'true' }), ago(c.last_seen))),
      h('td', { 'data-label': 'Photos' }, h('div', { class: 'cellbar' }, h('span', { class: 'cellnum' }, `${gb(used)} `, h('small', { class: 'muted' }, `of ${qgb} GB`)),
        h('span', { class: `mini${full > 85 ? ' hot' : ''}`, role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': full, 'aria-label': `Photo space used: ${full}%` },
          h('span', { class: 'fill', 'data-w': String(Math.max(full, used ? 2 : 0)) })))),
      h('td', { 'data-label': 'Since', class: 'muted' }, fmt(r.created_at)),
      h('td', { class: 'chev', 'aria-hidden': 'true' }, '›'));
    tr.style.setProperty('--i', String(Math.min(i, 14)));
    if (open !== r.slug) return [tr];
    const fsay = h('small', { class: 'fsay', role: 'status', 'aria-live': 'polite' });
    const trad = r.community ? null : h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Traditions'),
      h('select', { class: 'tsel', onchange: async (e) => {
        const v = e.target.value; if (!v) return; e.target.disabled = true; fsay.textContent = 'Saving…';
        try { await admin.community(ctx.key, r.slug, v); fsay.textContent = `Saved: ${NAME[v] || v}.`; setTimeout(ctx.refresh, 1200); }
        catch (x) { fsay.textContent = x.message; e.target.disabled = false; }
      } }, h('option', { value: '' }, 'Choose'), TRADITIONS.map(([id, nm]) => h('option', { value: id }, nm))));
    const detail = h('tr', { class: 'fdetail' }, h('td', { colspan: '7' }, h('div', { class: 'fdetail-in' },
      h('div', { class: 'fdgrid' },
        h('div', {}, h('span', { class: 'fk' }, 'Address'), h('a', { href: `https://${site}`, target: '_blank', rel: 'noopener' }, site)),
        h('div', {}, h('span', { class: 'fk' }, 'Status'), label),
        h('div', {}, h('span', { class: 'fk' }, 'People in the tree'), String(c.people ?? '–')),
        h('div', {}, h('span', { class: 'fk' }, 'Started'), when(r.created_at))),
      trad, offerBox(r, ctx.key), r.demo ? h('p', { class: 'muted small' }, 'Demo sites can’t be deleted from here.') : deleteBox(r, ctx.key, ctx.refresh), fsay)));
    return [tr, detail];
  };
  const shown = () => rows.filter((r) => (filter === 'all' || kind(r) === filter)
      && (!q || [r.family_name, r.slug, NAME[r.community]].some((x) => String(x || '').toLowerCase().includes(q))))
    .sort((a, b) => { const x = SORT[sortBy](a), y = SORT[sortBy](b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  const paint = (resort, first = false) => {
    // FLIP: remember where each row was, re-render, then slide from the old place to the new
    const before = new Map([...tbody.querySelectorAll('tr.frow')].map((el) => [el.dataset.slug, el.getBoundingClientRect().top]));
    thead.replaceChildren(h('tr', {}, head('family', 'Family'), head('plan', 'Plan'), head('people', 'Relatives signed in'), head('seen', 'Last sign-in'),
      head('photos', 'Photos'), head('since', 'Since', 'muted'), h('th', { 'aria-hidden': 'true' })));
    const list = shown();
    tbody.replaceChildren(...(list.length ? list.flatMap((r, i) => row(r, i))
      : [h('tr', { class: 'fempty' }, h('td', { colspan: '7' }, rows.length ? 'No family matches that.' : 'No families yet.'))]));
    say.textContent = `${list.length} ${list.length === 1 ? 'family' : 'families'} shown.`;
    tbody.querySelectorAll('.fill[data-w]').forEach((el) => {
      if (reduce() || !first) { el.style.width = el.dataset.w + '%'; return; }
      el.style.width = '0%'; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = el.dataset.w + '%'; }));
    });
    if (first && !reduce()) {
      tbody.classList.add('entering');
      tbody.querySelectorAll('b[data-n]').forEach((el, k) => {
        const end = Number(el.dataset.n), t0 = performance.now() + 200 + k * 70, dur = 800;
        const step = (t) => { const p = Math.min(1, Math.max(0, (t - t0) / dur)); el.textContent = String(Math.round(end * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); };
        el.textContent = '0'; requestAnimationFrame(step);
      });
      setTimeout(() => tbody.classList.remove('entering'), 1600);
    }
    if (resort && !reduce()) tbody.querySelectorAll('tr.frow').forEach((el) => {
      const was = before.get(el.dataset.slug); if (was === undefined) return;
      const dy = was - el.getBoundingClientRect().top; if (!dy) return;
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  };
  const seg = h('div', { class: 'fseg', role: 'tablist', 'aria-label': 'Which families' });
  const pill = h('span', { class: 'fseg-ind', 'aria-hidden': 'true' });
  const moveInd = () => { const b = seg.querySelector('button[aria-selected=true]'); if (b) { pill.style.width = b.offsetWidth + 'px'; pill.style.transform = `translateX(${b.offsetLeft - 4}px)`; } };
  const segs = [['all', 'All'], ['paid', 'Paying'], ['free', 'Free'], ['demo', 'Demo']].filter(([k]) => k === 'all' || n[k]).map(([k, label]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': k === filter ? 'true' : 'false', onclick: (e) => {
      filter = k; seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', 'false')); e.currentTarget.setAttribute('aria-selected', 'true'); moveInd(); paint(true);
    } }, label, h('span', { class: 'count' }, String(n[k]))));
  seg.append(pill, ...segs);
  const search = h('input', { type: 'search', class: 'fsearch', placeholder: 'Find a family, address or tradition', 'aria-label': 'Find a family', oninput: (e) => { q = e.target.value.trim().toLowerCase(); paint(true); } });
  const card = h('div', { class: 'card rise ftable-card' },
    h('div', { class: 'ftable-top' }, h('h3', {}, 'Families', h('span', { class: 'count' }, String(rows.length))), seg, search),
    h('div', { class: 'tablewrap' }, h('table', { class: 'ftable' }, h('caption', { class: 'sr-only' }, 'Family websites. Choose a column heading to sort; choose a row for more.'), thead, tbody)), say);
  card.style.setProperty('--i', '4');
  paint(false, true);
  requestAnimationFrame(moveInd);
  return card;
}

/** Delete a family's website: two steps (what goes, then type the address and DELETE). No email is sent. */
/** A voucher offer to this family's admins: a new one-use code every time (plan, discount, days), preview, then send. */
function offerBox(r, key) {
  const box = h('div', { class: 'fdel' });
  const start = () => box.replaceChildren(h('button', { class: 'link', type: 'button', onclick: step1 }, 'Send a voucher offer…'));
  const step1 = () => {
    const plan = h('select', { 'aria-label': 'Plan' }, h('option', { value: 'lifetime' }, 'Lifetime'), h('option', { value: 'family' }, 'Family'));
    const pct = h('input', { type: 'number', min: '1', max: '99', value: String(VOUCHER_PERCENT), 'aria-label': 'Discount in percent' });
    const days = h('input', { type: 'number', min: '1', max: '60', value: '5', 'aria-label': 'Days the code works' });
    const err = h('p', { class: 'small bad', role: 'alert' });
    const terms = () => ({ plan: plan.value, percent: Number(pct.value), days: Number(days.value) });
    const look = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      look.disabled = true; err.textContent = '';
      try { const t = terms(); step2(t, await admin.offer(key, r.slug, t, false)); }
      catch (x) { err.textContent = x.message; look.disabled = false; }
    } }, 'Preview');
    box.replaceChildren(h('div', { class: 'fdel-card' }, h('p', {}, h('b', {}, `Offer a voucher to ${r.family_name}’s admins`)),
      h('p', { class: 'small muted' }, 'A new code is made for this family, for one use.'),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Plan'), plan),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Discount (%)'), pct),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Works for (days after today)'), days), err,
      h('div', { class: 'row' }, look, h('button', { class: 'link', type: 'button', onclick: start }, 'Cancel'))));
  };
  const step2 = (t, p) => {
    const err = h('p', { class: 'small bad', role: 'alert' });
    const go = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      go.disabled = true; go.textContent = 'Sending…'; err.textContent = '';
      try { const res = await admin.offer(key, r.slug, t, true); box.replaceChildren(h('p', { class: 'small' }, `Sent code ${res.code} to ${res.sent} admin${res.sent === 1 ? '' : 's'}.`)); }
      catch (x) { err.textContent = x.message; go.textContent = 'Send'; go.disabled = false; }
    } }, `Make the code and send to ${p.to.length} admin${p.to.length === 1 ? '' : 's'}`);
    box.replaceChildren(h('div', { class: 'fdel-card' },
      h('p', { class: 'small' }, h('b', {}, 'To: '), p.to.join(', ')), h('p', { class: 'small' }, h('b', {}, 'Subject: '), p.subject),
      h('pre', { class: 'offerpreview small' }, p.text), h('p', { class: 'small muted' }, p.note || ''), err,
      h('div', { class: 'row' }, go, h('button', { class: 'link', type: 'button', onclick: start }, 'Cancel'))));
  };
  start();
  return box;
}

/** Send a note…: a personal email to one sign-up in Vatavan's branded look (Edge Function /admin/note, note.ts).
 *  "Hello <first name>," and the "Warmly, Vatavan" signature are added for you. Preview first, then Send. */
function noteBox(r, key) {
  const box = h('div', { class: 'fdel' });
  let draft = { subject: '', message: '', button: true };
  const start = () => box.replaceChildren(h('button', { class: 'link small', type: 'button', onclick: step1 }, 'Send a note…'));
  const step1 = () => {
    const subject = h('input', { type: 'text', maxlength: '120', value: draft.subject, 'aria-label': 'Subject' });
    const message = h('textarea', { rows: '9', maxlength: '4000', 'aria-label': 'Message' }); message.value = draft.message;
    const button = h('input', { type: 'checkbox', checked: draft.button });
    const err = h('p', { class: 'small bad', role: 'alert' });
    const look = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      draft = { subject: subject.value, message: message.value, button: button.checked };
      look.disabled = true; err.textContent = '';
      try { step2(await admin.note(key, r.email, draft, false)); }
      catch (x) { err.textContent = x.message; look.disabled = false; }
    } }, 'Preview');
    box.replaceChildren(h('div', { class: 'fdel-card' }, h('p', {}, h('b', {}, `A note to ${r.name}`)),
      h('p', { class: 'small muted' }, 'Starts with “Hello ' + (String(r.name || '').trim().split(/\s+/)[0] || 'there') + ',” and ends with “Warmly, Vatavan”, so skip both. A blank line starts a new paragraph; a line starting with “- ” is a bullet; **words** are bold.'),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Subject'), subject),
      h('label', { class: 'field small' }, h('span', { class: 'lbl' }, 'Message'), message),
      h('label', { class: 'check small' }, button, ' Add a “Continue on vatavan.com” button'), err,
      h('div', { class: 'row' }, look, h('button', { class: 'link', type: 'button', onclick: () => { draft = { subject: '', message: '', button: true }; start(); } }, 'Cancel'))));
    subject.focus();
  };
  const step2 = (p) => {
    const err = h('p', { class: 'small bad', role: 'alert' });
    const go = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      go.disabled = true; go.textContent = 'Sending…'; err.textContent = '';
      try { await admin.note(key, r.email, draft, true); box.replaceChildren(h('p', { class: 'small' }, `Sent “${draft.subject}” to ${r.name}.`)); }
      catch (x) { err.textContent = x.message; go.textContent = 'Send'; go.disabled = false; }
    } }, 'Send');
    box.replaceChildren(h('div', { class: 'fdel-card' },
      h('p', { class: 'small' }, h('b', {}, 'To: '), p.to), h('p', { class: 'small' }, h('b', {}, 'Subject: '), p.subject),
      h('pre', { class: 'offerpreview small' }, p.text), err,
      h('div', { class: 'row' }, go, h('button', { class: 'link', type: 'button', onclick: step1 }, 'Edit'), h('button', { class: 'link', type: 'button', onclick: start }, 'Cancel'))));
  };
  start();
  return box;
}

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
    familiesTable(liveRows, ctx, counts, plans),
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
  const days = chartDays([s.by_day || [], s.views_by_day || []]);
  const ins = insights(s);
  const signups = () => h('div', {},
    h('div', { class: 'stats' }, tile(s.signups, 'sign-ups', 0), tile(s.last7, 'in the last 7 days', 1), tile(s.active7, 'active in the last 7 days', 2), tile(viewsToday, 'page views today', 3)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card rise', style: '--i:2' }, h('h3', {}, 'Sign-ups per day'), h('p', { class: 'muted' }, `Last ${days} days`), bars(fill60(s.by_day, days), 'sign-ups', `${days} days`)),
      h('div', { class: 'card rise', style: '--i:3' }, h('h3', {}, 'Page views per day'), h('p', { class: 'muted' }, `Last ${days} days, all pages on vatavan.com`), bars(fill60(viewsByDay, days), 'views', `${days} days`))),
    funnelCard(ins.funnel, 4),
    h('div', { class: 'grid3' },
      h('div', { class: 'card rise', style: '--i:5' }, h('h3', {}, 'Traditions'), Object.keys(ins.trad).length
        ? hbars(Object.entries(ins.trad).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => [NAME[k] || k, n]), Math.max(...Object.values(ins.trad)))
        : h('p', { class: 'muted' }, 'No family has chosen yet.'),
        ins.unchosen ? h('p', { class: 'muted gapabove' }, `${ins.unchosen} sign-up${ins.unchosen === 1 ? '' : 's'} without a website haven’t chosen yet.`) : null),
      h('div', { class: 'card rise', style: '--i:6' }, h('h3', {}, 'Family trees by size'), h('p', { class: 'muted' }, 'People in each ready website’s tree'),
        hbars(Object.entries(ins.size), Math.max(1, ...Object.values(ins.size)))),
      h('div', { class: 'card rise', style: '--i:7' }, h('h3', {}, 'Most viewed pages'), h('p', { class: 'muted' }, 'vatavan.com, last 30 days'),
        Object.keys(ins.pages).length ? hbars(Object.entries(ins.pages).sort((a, b) => b[1] - a[1]).slice(0, 6), Math.max(...Object.values(ins.pages))) : h('p', { class: 'muted' }, 'No views yet.'))),
    h('div', { class: 'card rise', style: '--i:8' }, h('h3', {}, 'Latest sign-ups'),
      s.recent.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'signups' },
        h('thead', {}, h('tr', {}, ['When', 'Name and email', 'Email confirmed', 'Family website', 'Traditions', 'Got to', 'Last seen'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, s.recent.map((r) => { const site = r.site; const trad = site?.community || r.community; return h('tr', {},
          h('td', {}, fmt(r.created_at)),
          h('td', {}, h('b', {}, r.name), h('br'), h('a', { href: `mailto:${r.email}`, class: 'small' }, r.email), noteBox(r, ctx.key)),
          h('td', {}, r.verified_at ? '✓ Yes' : h('span', { class: 'muted' }, 'Not yet')),
          h('td', {}, site ? [h('span', {}, site.name || r.family_name || ''), h('br'), h('a', { href: `https://${site.slug}.vatavan.com/`, target: '_blank', rel: 'noopener', class: 'small' }, `${site.slug}.vatavan.com`)] : h('span', { class: 'muted' }, 'Not asked for yet')),
          h('td', {}, NAME[trad] || trad || h('span', { class: 'muted' }, 'Not chosen')),
          h('td', {}, gotTo(r)),
          h('td', {}, r.last_seen_at ? fmt(r.last_seen_at) : '')); }))) ) : h('p', { class: 'muted' }, 'No sign-ups yet.')),
  );
  const panel = h('div', { class: 'apanel', role: 'tabpanel' });
  const tabs = [['sites', 'Families', (hs.recent || []).filter((r) => LIVE.includes(r.status)).length], ['orders', 'Orders', (s.orders || []).length], ['people', 'Sign-ups and visits', s.signups], ['ideas', 'Ideas', s.ideas_new || 0]];
  const ind = h('span', { class: 'tind', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'atabs', role: 'tablist', 'aria-label': 'Admin views' }, ind,
    tabs.map(([id, label, n]) => h('button', { role: 'tab', type: 'button', 'data-tab': id, onclick: () => pick(id) }, label, h('span', { class: 'count' }, String(n || 0)))));
  const pick = (id) => {
    ctx.setTab?.(id); ctx.tab = id;
    bar.querySelectorAll('[role=tab]').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) requestAnimationFrame(() => { ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`; }); });
    panel.replaceChildren(id === 'sites' ? intake(hs, ctx, s.shared) : id === 'orders' ? ordersPanel(s.orders) : id === 'ideas' ? ideasPanel(ctx) : signups());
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

const IDEA_STATUS = { new: 'New', considering: 'Considering', planned: 'Planned', done: 'Done', declined: 'Not now' };
const IDEA_CAT = { tree: 'Family tree', calendar: 'Calendar and reminders', photos: 'Photos', notes: 'Notes and letters', privacy: 'Privacy', looks: 'How it looks', other: 'Something else' };
/**
 * The ideas board (family migration 0084): what members suggested inside their family sites. Their own words are private:
 * write the title (and a line) every family will see, then publish as Considering / Planned / Done. A note goes back to
 * whoever sent it (they see it under "Your suggestions"). New ones first.
 */
function ideasPanel(ctx) {
  const box = h('div', { class: 'card rise' }, h('p', { class: 'muted' }, 'Loading ideas…'));
  const load = () => admin.ideas(ctx.key).then(({ ideas }) => {
    const order = ['new', 'considering', 'planned', 'done', 'declined'];
    const list = [...(ideas || [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (b.votes - a.votes) || String(b.created_at).localeCompare(String(a.created_at)));
    box.replaceChildren(h('h3', {}, 'Ideas from families'),
      h('p', { class: 'muted' }, 'Members send these from the help button on their family site. Only you see their words. To put one on the board every family sees, write a title that names no one, then choose Considering, Planned or Done.'),
      list.length ? h('div', { class: 'ideas' }, list.map(card)) : h('p', { class: 'muted' }, 'No ideas yet. They’ll appear here as families send them.'));
  }).catch((e) => box.replaceChildren(h('p', { class: 'muted' }, e.message || 'Couldn’t load the ideas.')));
  const card = (i) => {
    const title = h('input', { type: 'text', maxlength: '120', value: i.public_title || '', placeholder: 'Title families will see', 'aria-label': 'Title families will see' });
    const body = h('textarea', { rows: '2', maxlength: '1000', placeholder: 'One line families will see (optional)', 'aria-label': 'Description families will see' }, i.public_body || '');
    const reply = h('textarea', { rows: '2', maxlength: '1000', placeholder: 'A note back to whoever sent it (optional)', 'aria-label': 'Note back to the sender' }, i.reply || '');
    const status = h('select', { 'aria-label': 'Status' }, Object.entries(IDEA_STATUS).map(([k, l]) => h('option', { value: k }, l)));
    status.value = i.status;
    const msg = h('span', { class: 'muted small', role: 'status' });
    return h('article', { class: `idea ${i.status}` },
      h('div', { class: 'row' }, h('b', {}, IDEA_STATUS[i.status]), h('span', { class: 'muted small' }, ` · ${IDEA_CAT[i.category] || i.category} · ${fmt(i.created_at)}${i.slug ? ` · ${i.slug}` : ''} · ${i.votes} vote${i.votes === 1 ? '' : 's'}`)),
      h('p', { translate: 'no' }, h('b', {}, i.title)), i.body ? h('p', { class: 'small', translate: 'no' }, i.body) : null,
      title, body, reply,
      h('div', { class: 'row' }, status,
        h('button', { class: 'btn small', type: 'button', onclick: async () => {
          msg.textContent = 'Saving…';
          try { await admin.saveIdea(ctx.key, { id: i.id, status: status.value, public_title: title.value, public_body: body.value, reply: reply.value }); msg.textContent = 'Saved.'; load(); }
          catch (e) { msg.textContent = e.message || 'Couldn’t save.'; }
        } }, 'Save'),
        h('button', { class: 'link', type: 'button', onclick: async () => {
          if (!confirm('Delete this idea for good?')) return;
          try { await admin.deleteIdea(ctx.key, i.id); load(); } catch (e) { msg.textContent = e.message || 'Couldn’t delete.'; }
        } }, 'Delete'), msg));
  };
  load();
  return box;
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

function fill60(rows, days = 60) {
  const by = Object.fromEntries(rows.map((r) => [String(r.day).slice(0, 10), r.n]));
  const out = []; const today = new Date();
  for (let i = days - 1; i >= 0; i--) { const d = new Date(today.getTime() - i * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); out.push({ day: d, n: by[d] || 0 }); }
  return out;
}

/** How many days the daily charts show: from the day before the first sign-up or view, at least 14, at most 60,
 *  so a young service isn't drawn as two months of empty space. */
export function chartDays(dayLists, today = new Date()) {
  const first = dayLists.flat().map((r) => String(r.day).slice(0, 10)).filter(Boolean).sort()[0];
  if (!first) return 14;
  const t = Date.parse(today.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  return Math.min(60, Math.max(14, Math.round((t - Date.parse(first)) / 86_400_000) + 2));
}

const PAGE = { home: 'Front page', signup: 'Sign-up', start: 'Start a website', ready: 'Website ready', account: 'Account', privacy: 'Privacy', terms: 'Terms', pricing: 'Pricing', billing: 'Billing', checkout: 'Checkout', about: 'About', contact: 'Contact', refunds: 'Refunds', support: 'Support Vatavan' };

/** The sign-up journey and the family sites, from the rows the stats already carry (counts only). */
export function insights(s) {
  const counts = Object.fromEntries(((s.shared && s.shared.counts) || []).map((c) => [c.slug, c]));
  const real = (s.recent || []).filter((r) => !(r.site && r.site.demo));
  const asked = real.filter((r) => r.site && r.site.status !== 'deleted');
  const ready = asked.filter((r) => ['ready', 'paused'].includes(r.site.status));
  const started = ready.filter((r) => (counts[r.site.slug]?.people || 0) > 0);
  const joined = ready.filter((r) => (counts[r.site.slug]?.joined || 0) > 1);
  const funnel = [
    ['Signed up', real.length], ['Confirmed their email', real.filter((r) => r.verified_at).length],
    ['Asked for a website', asked.length], ['Website ready', ready.length],
    ['Started the tree', started.length], ['Relatives joined', joined.length], ['Paid for a plan', ready.filter((r) => r.site.paid).length]];
  const trad = {}; let unchosen = 0;
  for (const r of real) { const k = (r.site && r.site.community) || r.community; if (k) trad[k] = (trad[k] || 0) + 1; else unchosen++; }
  const size = { 'Empty so far': 0, '1 to 25 people': 0, '26 to 100 people': 0, 'Over 100 people': 0 };
  for (const r of ready) { const n = counts[r.site.slug]?.people || 0; size[n === 0 ? 'Empty so far' : n <= 25 ? '1 to 25 people' : n <= 100 ? '26 to 100 people' : 'Over 100 people']++; }
  const pages = {};
  const since = new Date(Date.now() - 30 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  for (const v of s.views_by_day || []) if (String(v.day).slice(0, 10) >= since) { const k = PAGE[v.page] || v.page; pages[k] = (pages[k] || 0) + v.n; }
  return { funnel, trad, unchosen, size, pages };
}

function funnelCard(rows, i) {
  const top = Math.max(1, rows[0][1]);
  return h('div', { class: 'card rise', style: `--i:${i}` }, h('h3', {}, 'From sign-up to a living family'),
    h('p', { class: 'muted' }, 'Every sign-up so far (demo left out). Each step counts the people who got at least that far.'),
    hbars(rows.map(([label, n]) => [`${label} · ${Math.round((n / top) * 100)}%`, n]), top));
}

/** Vertical bars, one series, one hue; a tooltip on each bar; the table view is the hidden list. */
function bars(rows, unit, period = '60 days') {
  const max = Math.max(1, ...rows.map((r) => r.n)), W = 600, H = 140, bw = W / rows.length;
  const tip = h('div', { class: 'tip', role: 'status' });
  const svg = h('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'chart', role: 'img', 'aria-label': `${unit} per day` },
    h('line', { x1: 0, x2: W, y1: H, y2: H, class: 'axis' }),
    rows.map((r, i) => {
      const bh = r.n ? Math.max(3, (r.n / max) * (H - (bw >= 18 ? 22 : 8))) : 0;
      const g = h('g', { class: 'barhit', tabindex: r.n ? '0' : null },
        h('rect', { x: i * bw, y: 0, width: bw, height: H, class: 'hit' }),
        bh ? h('rect', { x: i * bw + 1, y: H - bh, width: Math.max(1, bw - 2), height: bh, rx: Math.min(4, (bw - 2) / 2), class: 'bar', style: `--d:${(i * 12)}ms` }) : null,
        bh && bw >= 18 ? h('text', { x: i * bw + bw / 2, y: H - bh - 4, class: 'ticks', 'text-anchor': 'middle' }, String(r.n)) : null);
      const say = () => { tip.textContent = `${fmt(r.day)}: ${r.n} ${unit}`; };
      g.addEventListener('mouseenter', say); g.addEventListener('focus', say);
      return g;
    }),
    h('text', { x: 0, y: H + 14, class: 'ticks' }, fmt(rows[0].day)), h('text', { x: W, y: H + 14, class: 'ticks', 'text-anchor': 'end' }, 'today'),
    bw >= 18 ? null : h('text', { x: W, y: 10, class: 'ticks', 'text-anchor': 'end' }, `max ${max}`));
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


function csv(rows) {
  const cols = ['created_at', 'name', 'email', 'verified_at', 'site', 'traditions', 'got_to', 'last_seen_at'];
  rows = rows.map((r) => ({ ...r, site: r.site ? `${r.site.slug}.vatavan.com` : '', traditions: r.site?.community || r.community || '', got_to: gotTo(r) }));
  const cell = (v) => { const s = Array.isArray(v) ? v.join(' ') : v == null ? '' : String(v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}
