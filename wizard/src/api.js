// The Vatavan project site's backend (project/ in the repository): sign-ups, setup progress, daily page counts.
// Only what the person types into the sign-up form, step names and page names are ever sent. Never the family sheet.
// Always goes through the Cloudflare helper (project/api, because some Indian providers block supabase.co); the function
// itself refuses calls that don't come through it. VITE_VATAVAN_API overrides the helper's address.

export const FUNCTION_URL = 'https://vxnzwoymzieyroduonnn.supabase.co/functions/v1/vatavan';
export const HELPER_URL = 'https://api.vatavan.com';
const OLD_HELPER = 'https://vatavan-api.vatavan.workers.dev';   // the same Worker's workers.dev address, kept as a fallback
export const API = (import.meta.env?.VITE_VATAVAN_API || HELPER_URL).replace(/\/$/, '');
const ADDRESSES = [...new Set([API, OLD_HELPER])];

const KEY = 'vatavan-signup';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = (v) => { try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* private mode */ } };

/** This browser's sign-up: { token, name, community, at, pending? } or null. */
export const me = () => read();
export const signedUp = () => !!read();

async function post(path, body, opts) {
  let last;
  for (const base of ADDRESSES) {
    try { return await postTo(base, path, body, opts); }
    catch (e) { if (e.status) throw e; last = e; }   // only a network failure tries the next address
  }
  throw last;
}

async function postTo(base, path, body, { timeout = 12000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, credentials: 'omit' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Something went wrong. Please try again.'); e.status = res.status; e.data = data; throw e; }
    return data;
  } finally { clearTimeout(t); }
}

/**
 * Sign up. If our server can't be reached (some networks block it), the sign-up is kept on this computer and sent
 * later, so nobody is stuck: { ok: true, pending: true }.
 */
export async function signup(form) {
  try {
    const r = await post('/signup', form);
    write({ token: r.token || null, name: form.name, email: form.email, family_name: form.family_name || '', community: form.community || '', at: Date.now() });
    return { ok: true, welcomeBack: !!r.welcome };
  } catch (e) {
    if (e.status) return { ok: false, error: e.message };
    write({ token: null, name: form.name, email: form.email, family_name: form.family_name || '', community: form.community || '', at: Date.now(), pending: form });
    return { ok: true, pending: true };
  }
}

/** Signed up with Google, Microsoft or Yahoo: the helper sent back this email's sign-up token. */
export function signedIn(token, name) {
  const s = read() || {};
  write({ ...s, token, name: name || s.name || '', at: Date.now(), pending: undefined });
}

/** Sign up or sign in with just an email: we email a 6-digit code, and the right code gives this browser the sign-up. */
export const emailCode = (email, consent) => post('/signup/email', { email, consent: !!consent });
export async function emailConfirm(email, code) {
  const r = await post('/signup/email/confirm', { email, code });
  write({ token: r.token, name: r.name || '', email, family_name: r.family_name || '', community: r.community || '', at: Date.now() });
  return r;
}

/** Email this sign-up a 6-digit code, then confirm it: needed once before a family website is built. */
export const sendCode = () => post('/signup/code', { token: read()?.token });
export const confirmCode = (code) => post('/signup/confirm', { token: read()?.token, code });

/** Send a sign-up that couldn't be sent before (called on each page). */
export async function retryPending() {
  const s = read();
  if (!s?.pending) return;
  try {
    const r = await post('/signup', s.pending, { timeout: 8000 });
    write({ ...s, token: r.token || null, pending: undefined });
  } catch (e) { if (e.status && e.status < 500 && e.status !== 429) write({ ...s, pending: undefined }); }
}

const sent = new Set();
/** A setup step reached (step names only), once per step per browser session. */
export function step(name) {
  const s = read();
  if (!s?.token || sent.has(name)) return;
  sent.add(name);
  post('/step', { token: s.token, step: name }, { timeout: 8000 }).catch(() => sent.delete(name));
}

/** One page view, counted per day; nothing about the visitor is sent. Once per page per visit. */
export function view(page) {
  let seen; try { seen = JSON.parse(sessionStorage.getItem('vatavan-seen') || '[]'); } catch { seen = []; }
  if (seen.includes(page)) return;
  try { sessionStorage.setItem('vatavan-seen', JSON.stringify([...seen, page])); } catch { /* fine */ }
  post('/view', { page }, { timeout: 8000 }).catch(() => {});
}

/** Sign out on this computer: forget the sign-up, the family address and any wizard ticks here. Nothing is deleted
 *  from our server (Privacy → Delete my sign-up does that); signing in again with the same email picks it all up. */
export function signOut() {
  for (const k of [KEY, 'vatavan-family', 'vatavan-wizard']) { try { localStorage.removeItem(k); } catch { /* fine */ } }
  try { sessionStorage.removeItem('vatavan-seen'); } catch { /* fine */ }
}

/** Delete this browser's sign-up from our server and from this computer. */
export async function forget() {
  const s = read();
  if (s?.token) await post('/forget', { token: s.token });
  write(null);
}

export const admin = {
  claim: (key, code) => post('/admin/claim', { key, code }),
  login: (key) => post('/admin/login', { key }),
  verify: (key, code) => post('/admin/verify', { key, code }),
  logout: (key) => post('/admin/logout', { key }).catch(() => {}),
  stats: (key) => post('/admin/stats', { key }, { timeout: 20000 }),
  requeue: (key, slug) => post('/admin/requeue', { key, slug }),
  community: (key, slug, community) => post('/admin/community', { key, slug, community }),
  offer: (key, slug, terms, send) => post('/admin/offer', { key, slug, ...terms, send }, { timeout: 60000 }),
  note: (key, email, note, send) => post('/admin/note', { key, email, ...note, send }, { timeout: 60000 }),
  deleteFamily: (key, slug, confirm, word) => post('/admin/delete-family', { key, slug, confirm, word }, { timeout: 70000 }),
  ideas: (key) => post('/admin/ideas', { key }),
  saveIdea: (key, idea) => post('/admin/idea', { key, ...idea }),
  deleteIdea: (key, id) => post('/admin/idea', { key, id, action: 'delete' }),
};

// ---- the hosted edition: Vatavan builds and runs the family's site -----------------------------------------
const FAMILY = 'vatavan-family';
/** The family site this browser asked for: { slug, family_name, at } or null. */
export const myFamily = () => { try { return JSON.parse(localStorage.getItem(FAMILY) || 'null'); } catch { return null; } };
/** Is this web address free? { available, problem } */
export const checkAddress = (slug) => post('/address', { slug }, { timeout: 8000 });
/** Ask for the family's site: the address, the family's name and the five promises. */
/** The family's admin deletes the family's website (records emailed first; can't be undone). */
export const deleteFamilyCode = () => post('/family/delete/code', { token: read()?.token });
export async function deleteFamily(slug, code) {
  const r = await post('/family/delete', { token: read()?.token, slug, code });
  try { localStorage.removeItem(FAMILY); } catch { /* private mode */ }
  return r;
}
export async function startFamily({ slug, family_name, community, declaration }) {
  const s = read();
  if (!s?.token) { const e = new Error('Please sign up on this computer first, then try again.'); e.status = 400; throw e; }
  const r = await post('/family/start', { token: s.token, slug, family_name, community, declaration });
  try { localStorage.setItem(FAMILY, JSON.stringify({ slug, family_name, at: Date.now() })); } catch { /* private mode */ }
  return r;
}
/** How far the family's site has got: { status, step, message } (status null if not started). */
export async function familyStatus() {
  const s = read();
  if (!s?.token) return { status: null };
  try {
    const r = await post('/family/status', { token: s.token }, { timeout: 8000 });
    // remember the family on this browser too (signed in somewhere new, or the site was moved to this sign-up), so Continue goes to it
    if (r?.slug && myFamily()?.slug !== r.slug) try { localStorage.setItem(FAMILY, JSON.stringify({ slug: r.slug, family_name: r.family_name, at: Date.now() })); } catch { /* private mode */ }
    return r;
  } catch { return { status: null }; }
}

// ---- payments after the free trial (Razorpay; card, UPI and bank details go only to Razorpay) ----
export const billing = {
  /** { ready:false, message } until payments are switched on; else what Razorpay Checkout needs. `slug` picks the family. */
  voucher: (code, plan) => post('/billing/voucher', { code, plan }),
  subscribe: (plan, o = {}) => post('/billing/subscribe', { token: read()?.token, plan, ...o }, { timeout: 20000 }),
  order: (kind, o = {}) => post('/billing/order', { token: read()?.token, kind, ...o }, { timeout: 20000 }),
  confirm: (r, slug) => post('/billing/confirm', { token: read()?.token, slug, razorpay_payment_id: r.razorpay_payment_id, razorpay_subscription_id: r.razorpay_subscription_id,
    razorpay_order_id: r.razorpay_order_id, razorpay_signature: r.razorpay_signature }),
  cancel: (which, slug) => post('/billing/cancel', { token: read()?.token, which, slug }, { timeout: 20000 }),
  receipts: (slug) => post('/billing/receipts', { token: read()?.token, slug }),
};

/** "Stop these reminders" from a setup reminder email (project 0034) */
export const stopReminders = (f, t) => post('/reminders/stop', { f, t });

/** vatavan.com's account page: every family website this person runs, with its plan and counts (no names, nothing anyone wrote). */
export async function account() {
  const s = read();
  if (!s?.token) return { families: [] };
  return post('/account', { token: s.token }, { timeout: 10000 });
}
