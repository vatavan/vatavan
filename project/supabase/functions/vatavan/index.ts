// Vatavan project site API: sign-ups, setup progress, daily page counts, admin numbers.
// Public endpoints check their own input; no family data is ever accepted here.
// Reached from India through the Cloudflare helper (api/ in the repo), since supabase.co is blocked by some providers.
// Deployed to the `vatavan` Supabase project with verify_jwt = false (it checks its own input and the admin password).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { emailHtml, emailText, type Email } from './email.ts';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';
import { NUDGE_AFTER_H, NUDGE_WITHIN_D, siteNudge, signupNudge, reminderDue, treeReminder, inviteReminder, stopLink } from './nudge.ts';
import { receiptEmail, receiptSubject, refundEmail, refundSubject } from './receipt.ts';
import { voucherOffer, newCode, endOfDayIn, type Voucher } from './offer.ts';
import { personalNote, NOTE_LIMITS } from './note.ts';
import { PLANS, STORAGE_PACK, VOUCHER_PERCENT, discounted, quotaGb, planFrom, recurringInfo, voucherCode, voucherShape, supportPaise, modeOf, checkoutSignatureOk, orderSignatureOk, webhookSignatureOk, statusFromEvent, type Plan } from './billing.ts';

// localhost only when the function is run for development (DEV_ORIGINS=1), never in production
const ORIGINS = ['https://vatavan.com', 'https://www.vatavan.com', ...(Deno.env.get('DEV_ORIGINS') ? ['http://localhost:4179', 'http://localhost:5173'] : [])];
const STEPS = ['sheet_checked', 'settings_saved', 'seed_made', 'accounts_started', 'accounts_done', 'oneclick_chosen', 'byhand_chosen'];
const PAGES = ['home', 'signup', 'start', 'ready', 'privacy', 'terms', 'notfound', 'sheet', 'settings', 'database', 'accounts'];
const SIZES = ['small', 'medium', 'large', 'clan', 'bigger'];   // living people, one choice per plan (project 0013); older sign-ups kept under-50 / 50-200 / 200-plus
// hosted edition (docs/HOSTED.md): family addresses, the same rules as scripts/setup.mjs checkSlug()
// 2–30 characters: Vatavan may give a family a two-letter address (rename_family, project 0035); new sign-ups need 3 (newSlugProblem)
const SLUG = /^[a-z](?:[a-z0-9]|-(?!-)){0,28}[a-z0-9]$/;
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'mail', 'email', 'smtp', 'support', 'help', 'status', 'blog', 'docs',
  'vatavan', 'privacy', 'legal', 'terms', 'billing', 'pay', 'login', 'signin', 'signup', 'account', 'accounts', 'ops', 'test', 'demo', 'dev', 'staging',
  // kept for the PBVR family's move onto Vatavan (6 Dec 2026): not offered to new sign-ups
  'pbvr', 'pbvrfamily']);
const slugProblem = (s: string) => !SLUG.test(s) ? 'Use 3–30 small letters, numbers or hyphens, starting with a letter.' : (RESERVED.has(s) || s.endsWith('-api')) ? 'That address is kept for Vatavan itself.' : null;
/** a new family's address: as slugProblem, and at least 3 letters (two-letter ones are given only by Vatavan) */
const newSlugProblem = (s: string) => s.length < 3 ? 'Use 3–30 small letters, numbers or hyphens, starting with a letter.' : slugProblem(s);
// the declaration the admin ticks (docs/legal/declaration.md); bump the version when the wording changes
const DECLARATION_VERSION = '0.1-draft';
const DECLARATION_KEYS = ['own_family', 'relatives_only', 'children', 'keep_signin_safe', 'accept_terms'];
const CONSENT = 'I agree that Vatavan keeps these details to build and run my family’s website and to contact me about it. I can delete them any time.';

const secret = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return undefined; } })();
// Vatavan's own tables live in the shared project's `vatavan` schema (scripts/move-backend.mjs); BACKEND_SCHEMA=public for the old layout
const db = createClient(Deno.env.get('SUPABASE_URL')!, secret || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false }, db: { schema: Deno.env.get('BACKEND_SCHEMA') || 'vatavan' } });

const hits = new Map<string, number[]>();
function limited(key: string, max: number, ms = 60_000) {
  const now = Date.now(), list = (hits.get(key) || []).filter((t) => now - t < ms);
  list.push(now); hits.set(key, list);
  return list.length > max;
}
// throwaway and made-up addresses (the same list as the family sites' blocked_email(), migration 0047)
const THROWAWAY = new RegExp('^(' + ['mailinator\\.com', 'yopmail\\.(com|fr|net)', 'guerrillamail(block)?\\.(com|net|org|biz|de|info)', 'sharklasers\\.com',
  'grr\\.la', 'pokemail\\.net', 'spam4\\.me', '10minutemail\\.[a-z.]+', 'temp-?mail\\.[a-z.]+', 'tempmail[a-z0-9]*\\.[a-z.]+', 'trashmail\\.[a-z.]+',
  'dispostable\\.com', 'getnada\\.com', 'nada\\.email', 'maildrop\\.cc', 'mohmal\\.com', 'emailondeck\\.com', 'throwawaymail\\.com', 'mintemail\\.com',
  'fakeinbox\\.com', 'mailnesia\\.com', 'mailcatch\\.com', 'spamgourmet\\.com', 'moakt\\.[a-z.]+', 'tmail\\.[a-z.]+', 'emailfake\\.com', 'discard\\.email',
  'inboxkitten\\.com', 'mail\\.tm', 'mailsac\\.com', 'burnermail\\.io', 'tempr\\.email', 'test\\.com', 'example\\.(com|org|net)', '[a-z0-9.-]*\\.?invalid',
  '[a-z0-9.-]*\\.?example'].join('|') + ')$');
const throwaway = (email: string) => THROWAWAY.test(email.split('@')[1] || '');
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');
async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// equal-length comparison of two secrets, by their fingerprints
const same = async (a: string, b: string) => !!a && !!b && await sha256(a) === await sha256(b);
// The public paths are reached only through our helper at api.vatavan.com, which adds this header (from the shared SIGNUP_KEY):
// calling supabase.co directly can't skip the helper's Cloudflare rate limits, origin check or size cap.
const helperKey = async () => Deno.env.get('SIGNUP_KEY') ? await sha256('vatavan-helper:' + Deno.env.get('SIGNUP_KEY')) : '';
// the admin password: PBKDF2-SHA256, 210 000 rounds, its own salt; old plain fingerprints still work once and are upgraded
const ROUNDS = 210_000;
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function pbkdf2(password: string, salt: string, rounds = ROUNDS) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: rounds }, k, 256));
}
async function hashPassword(password: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return `pbkdf2$${ROUNDS}$${salt}$${await pbkdf2(password, salt)}`;
}
async function passwordOk(password: string) {
  const { data: have } = await db.from('admin_key').select('id, hash').maybeSingle();
  if (!have) return null;
  const [kind, rounds, salt, want] = String(have.hash).split('$');
  if (kind === 'pbkdf2') return await same(await pbkdf2(password, salt, Number(rounds)), want);
  if (!(await same(await sha256('vatavan-admin:' + password), have.hash))) return false;
  await db.from('admin_key').update({ hash: await hashPassword(password) }).eq('id', have.id);   // upgrade the old fingerprint
  return true;
}
// #admin, step two: after the password, a code to the owner's inbox; then a 12-hour session (fingerprint only)
const ADMIN_EMAIL = () => Deno.env.get('ADMIN_EMAIL') || 'hello@vatavan.com';
const SESSION_HOURS = 12;
async function adminSession(token: string) {
  if (!/^vs_[0-9a-f]{64}$/.test(token)) return false;
  const { data } = await db.from('admin_sessions').select('expires_at').eq('token_hash', await sha256('vatavan-admin-session:' + token)).maybeSingle();
  return !!data && Date.parse(data.expires_at) > Date.now();
}
// a 6-digit code by email proves the sign-up's address before we build anything in its name (Resend, mail.vatavan.com)
async function sendCode(email: string, name: string, code: string) {
  await mail(email, `${code} is your Vatavan code`, { headline: 'Confirm your email.', preheader: `${code} is your code. It works for 15 minutes.`,
    paras: [`Hello ${escH(name.split(/\s+/)[0] || 'there')},`, 'Type this code on vatavan.com to confirm your email and start building your family’s private website.',
      'If you didn’t ask for it, you can ignore this email: nothing happens without the code.'], code, codeNote: 'Works for 15 minutes' }, {}, 10_000);
}
const DAILY_SITES = Number(Deno.env.get('DAILY_SITES') || 20);
// new sites open at once on the shared database (reopened 5 Dec 2026); set SIGNUPS_PAUSED=on to pause them again
const SIGNUPS_PAUSED = Deno.env.get('SIGNUPS_PAUSED') === 'on';
// the shared platform's database (docs/SHARED-DB.md): when set, new families are made there in seconds
const SHARED = { url: Deno.env.get('SHARED_SUPABASE_URL') || '', key: Deno.env.get('SHARED_SERVICE_KEY') || '' };
/** Start the build job now (GitHub workflow_dispatch), when a token for it is set; otherwise its 5-minute timer runs it. */
async function wakeBuilder(inputs?: Record<string, string>) {
  const token = Deno.env.get('GITHUB_DISPATCH_TOKEN');
  if (!token) return;
  await fetch('https://api.github.com/repos/vatavan/vatavan/actions/workflows/provision.yml/dispatches', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'vatavan' },
    body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }), signal: AbortSignal.timeout(5000) }).catch(() => {});
}
// The build job proves who it is with GitHub's own identity token (OIDC): only the "Build family sites" workflow on
// vatavan/vatavan's main branch is accepted. No shared password to keep. (PROVISION_TOKEN still works if set.)
const GITHUB_JWKS = createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'));
const OIDC_AUDIENCE = 'vatavan-provision';
async function isBuildJob(bearer: string) {
  const want = Deno.env.get('PROVISION_TOKEN');
  if (want && bearer && await sha256(bearer) === await sha256(want)) return true;
  try {
    const { payload } = await jwtVerify(bearer, GITHUB_JWKS, { issuer: 'https://token.actions.githubusercontent.com', audience: OIDC_AUDIENCE });
    return payload.repository === 'vatavan/vatavan' && payload.ref === 'refs/heads/main'
      && String(payload.workflow_ref || '').startsWith('vatavan/vatavan/.github/workflows/provision.yml@');
  } catch { return false; }
}
// a build run's own pass for reporting one family's progress (45 minutes), signed with SIGNUP_KEY
async function runToken(slug: string, exp = Date.now() + 45 * 60_000) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('vatavan-run:' + (Deno.env.get('SIGNUP_KEY') || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${slug}.${exp}`)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `run.${slug}.${exp}.${sig}`;
}
// each hosted site's own key for asking how its plan stands (given to its build, kept as a Worker secret)
async function standingKey(slug: string, root = 'vatavan-standing:' + (Deno.env.get('SIGNUP_KEY') || '')) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(root), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(slug)));
}
// the shared platform's Worker derives every family's key from its own root (set by Set up the shared platform)
const sharedRoot = () => Deno.env.get('SHARED_STANDING_ROOT') || '';
async function standingOk(got: string, slug: string) {
  if (await same(got, await standingKey(slug))) return true;
  return !!sharedRoot() && await same(got, await standingKey(slug, sharedRoot()));
}
async function runTokenOk(token: string, slug: string) {
  const [tag, s, exp] = token.split('.');
  if (tag !== 'run' || s !== slug || !(Number(exp) > Date.now()) || !Deno.env.get('SIGNUP_KEY')) return false;
  return await sha256(token) === await sha256(await runToken(slug, Number(exp)));
}


// ---- closing a site nobody paid for (project 0021) ------------------------------------------------------------------
const MAIL_FROM = () => Deno.env.get('MAIL_FROM') || 'Vatavan <hello@mail.vatavan.com>';
const escH = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const longDay = (d: string | Date) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const WHY = 'During the 14-day free trial, Vatavan paid for your family’s own private database, website and email, so you could try everything at no cost. After the trial that running cost has to be met by the family, which is what the plans are for: Family is ₹999 a year and Lifetime ₹4,999 once.';
/**
 * Vatavan's own emails (sign-up codes, receipts, closing records). Zoho ZeptoMail when the function secrets
 * MAIL_PROVIDER = "zeptomail" and ZEPTOMAIL_TOKEN are set (ZEPTOMAIL_URL: data centre, default India), else Resend
 * (RESEND_KEY); if ZeptoMail fails and RESEND_KEY is set, the same email goes through Resend.
 */
const splitFrom = (v: string) => { const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(v); return m ? { address: m[2], ...(m[1] ? { name: m[1] } : {}) } : { address: v }; };
const mimeOf = (name: string) => ({ ged: 'text/plain', html: 'text/html', htm: 'text/html', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', pdf: 'application/pdf', zip: 'application/zip' } as Record<string, string>)[name.split('.').pop()!.toLowerCase()] || 'application/octet-stream';
async function mail(to: string, subject: string, e: Email, extra: Record<string, unknown> = {}, timeout = 30_000) {
  const key = Deno.env.get('RESEND_KEY'), zkey = Deno.env.get('ZEPTOMAIL_TOKEN');
  const zepto = (Deno.env.get('MAIL_PROVIDER') || '').toLowerCase() === 'zeptomail' && !!zkey;
  if (!key && !zepto) throw new Error('no mail key');
  const ref = crypto.randomUUID();
  if (zepto) {
    const attach = (extra.attachments as { filename: string; content: string }[] | undefined) || [];
    const base = (Deno.env.get('ZEPTOMAIL_URL') || 'https://cpaas.zoho.in/v1.1').replace(/\/+$/, '');
    try {
      const r = await fetch(`${base}/email`, { method: 'POST', signal: AbortSignal.timeout(timeout),
        headers: { authorization: `Zoho-enczapikey ${zkey!.replace(/^Zoho-enczapikey\s+/i, '')}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ from: splitFrom(MAIL_FROM()), to: [{ email_address: { address: to } }], reply_to: [{ address: 'hello@vatavan.com' }], subject,
          htmlbody: emailHtml(e), textbody: emailText(e), mime_headers: { 'X-Entity-Ref-ID': ref }, track_opens: false, track_clicks: false,
          ...(attach.length ? { attachments: attach.map((a) => ({ name: a.filename, mime_type: mimeOf(a.filename), content: a.content })) } : {}) }) });
      if (r.ok) return;
      const why = 'zeptomail ' + r.status + ' ' + (await r.text()).slice(0, 120);
      if (!key) throw new Error(why);
      console.log(why.split(' ').slice(0, 2).join(' ') + ', sending through resend');
    } catch (err) {
      if (!key) throw err;
      console.log('zeptomail failed, sending through resend');
    }
  }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM(), to: [to], reply_to: 'hello@vatavan.com', subject, html: emailHtml(e), text: emailText(e),
      headers: { 'X-Entity-Ref-ID': ref }, ...extra }), signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error('mail ' + r.status + ' ' + (await r.text()).slice(0, 120));
}
async function adminOf(slug: string) {
  const { data: f } = await db.from('families').select('id, slug, family_name, admin_email, signup_id, export_id, export_cursor, export_done_at, closed_mail_at, status, close_reason, mail_cursor, shared').eq('slug', slug).maybeSingle();
  if (!f) return null;
  const { data: su } = await db.from('signups').select('name').eq('id', f.signup_id).maybeSingle();
  return { ...f, first: String(su?.name || '').trim().split(/\s+/)[0] || 'there' };
}
// ---- getting started (project 0033): one branded email 2 hours after a website is ready if its tree is still empty,
// and one to a sign-up who never asked for a website. Never to demo or test families; only within 7 days, so nobody
// old is surprised. Signed by Vatavan, replies to hello@vatavan.com.
// the "Stop these reminders" token for one family website (HMAC of its id with SIGNUP_KEY)
async function remindToken(familyId: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('vatavan-remind:' + (Deno.env.get('SIGNUP_KEY') || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(familyId))).slice(0, 32);
}
// setup reminders (project 0034): an empty tree on days 3 and 7; a tree nobody has been invited to, 2 and 10 days after
// its first person. At most four in all, never demo/test sites, stops when the admin acts or presses Stop.
async function runReminders() {
  const now = Date.now();
  let sent = 0;
  const { data: fams } = await db.from('families').select('id, slug, admin_email, signup_id, shared, ready_at, remind_tree_n, remind_invite_n, reminded_at, reminders_off')
    .eq('status', 'ready').is('deleted_at', null).not('demo', 'is', true).not('test', 'is', true).eq('reminders_off', false)
    .gte('ready_at', new Date(now - 31 * 86_400_000).toISOString()).limit(200);
  for (const f of fams || []) {
    if (!f.shared || !f.admin_email || !f.ready_at) continue;
    const { data: pf } = await db.schema('public').from('families').select('id').eq('slug', f.slug).maybeSingle();
    if (!pf) continue;
    const pub = db.schema('public');
    const { count: people } = await pub.from('persons').select('id', { count: 'exact', head: true }).eq('family_id', pf.id);
    const { data: firstP } = await pub.from('persons').select('created_at').eq('family_id', pf.id).order('created_at', { ascending: true }).limit(1).maybeSingle();
    const { count: invited } = await pub.from('invitations').select('id', { count: 'exact', head: true }).eq('family_id', pf.id);
    const { count: others } = await pub.from('members').select('user_id', { count: 'exact', head: true }).eq('family_id', pf.id).eq('status', 'active').neq('role', 'admin');
    const due = reminderDue({ readyAt: f.ready_at, now, people: people ?? 1, firstPersonAt: firstP?.created_at || null, invited: invited ?? 1, joinedOthers: others ?? 1,
      treeN: f.remind_tree_n || 0, inviteN: f.remind_invite_n || 0, remindedAt: f.reminded_at, off: !!f.reminders_off });
    if (!due) continue;
    const { data: su } = await db.from('signups').select('name').eq('id', f.signup_id).maybeSingle();
    const first = String(su?.name || '').trim().split(/\s+/)[0] || 'there';
    const stop = stopLink(f.id, await remindToken(f.id));
    const m = due.kind === 'tree' ? treeReminder(first, f.slug, due.n, stop) : inviteReminder(first, f.slug, due.n, stop);
    try {
      await mail(f.admin_email, m.subject, m.email, { tags: [{ name: 'category', value: 'reminder' }] });
      await db.from('families').update({ reminded_at: new Date().toISOString(), ...(due.kind === 'tree' ? { remind_tree_n: due.n + 1 } : { remind_invite_n: due.n + 1 }) }).eq('id', f.id);
      sent++;
    } catch (e) { console.error('reminder', String(e).slice(0, 80)); }
  }
  return sent;
}

async function runNudges() {
  const now = Date.now(), H = 3_600_000;
  const from = new Date(now - NUDGE_WITHIN_D * 24 * H).toISOString(), to = new Date(now - NUDGE_AFTER_H * H).toISOString();
  const firstOf = (n: unknown) => String(n || '').trim().split(/\s+/)[0] || 'there';
  let sites = 0, signups = 0;
  const { data: fams } = await db.from('families').select('id, slug, admin_email, signup_id, shared')
    .eq('status', 'ready').is('nudged_at', null).is('deleted_at', null).not('demo', 'is', true).not('test', 'is', true)
    .gte('ready_at', from).lte('ready_at', to).limit(50);
  for (const f of fams || []) {
    if (!f.shared || !f.admin_email) continue;     // only the shared platform's trees can be counted from here
    const { data: pf } = await db.schema('public').from('families').select('id').eq('slug', f.slug).maybeSingle();
    if (!pf) continue;
    const { count } = await db.schema('public').from('persons').select('id', { count: 'exact', head: true }).eq('family_id', pf.id);
    if ((count ?? 1) > 0) continue;
    const { data: su } = await db.from('signups').select('name').eq('id', f.signup_id).maybeSingle();
    const m = siteNudge(firstOf(su?.name), f.slug);
    try { await mail(f.admin_email, m.subject, m.email); await db.from('families').update({ nudged_at: new Date().toISOString() }).eq('id', f.id); sites++; }
    catch (e) { console.error('nudge site', String(e).slice(0, 80)); }
  }
  const { data: sus } = await db.from('signups').select('id, name, email').not('verified_at', 'is', null).is('nudged_at', null)
    .gte('created_at', from).lte('created_at', to).limit(50);
  for (const su of sus || []) {
    const { count } = await db.from('families').select('id', { count: 'exact', head: true }).eq('signup_id', su.id);
    if ((count ?? 1) > 0) continue;
    const m = signupNudge(firstOf(su.name));
    try { await mail(su.email, m.subject, m.email); await db.from('signups').update({ nudged_at: new Date().toISOString() }).eq('id', su.id); signups++; }
    catch (e) { console.error('nudge signup', String(e).slice(0, 80)); }
  }
  const reminders = await runReminders().catch((e) => { console.error('reminders', String(e).slice(0, 80)); return 0; });
  return { sites, signups, reminders };
}
// ---- receipts (project 0029): one numbered receipt per Razorpay payment, emailed to the family's admin ----------------
type RzpPayment = { id?: string; amount?: number; method?: string; order_id?: string; email?: string };
async function issueReceipt(familyId: string | null, kind: 'family' | 'storage' | 'lifetime' | 'support', description: string, pay: RzpPayment,
  extra: { voucher?: string | null; subscriptionId?: string | null; periodEnd?: string | null } = {}) {
  if (!familyId || !pay.id || !(Number(pay.amount) > 0)) return;
  try {
    const { data: f } = await db.from('families').select('slug, family_name, admin_email, signup_id').eq('id', familyId).maybeSingle();
    if (!f) return;
    const { data: su } = await db.from('signups').select('name, email').eq('id', f.signup_id).maybeSingle();
    const name = String(su?.name || '').trim() || 'there', email = String(f.admin_email || su?.email || pay.email || '').trim();
    const { data: row, error } = await db.from('receipts').insert({ family_id: familyId, kind, description, amount: Number(pay.amount), voucher: extra.voucher || null,
      provider_payment_id: pay.id, provider_order_id: pay.order_id || null, provider_subscription_id: extra.subscriptionId || null, method: pay.method || null,
      period_end: extra.periodEnd || null, billed_to_name: name, billed_to_email: email || null }).select('id, number, paid_at').maybeSingle();
    if (error?.code === '23505' || !row) return;            // this payment already has its receipt
    if (!email) return;
    const data = { number: row.number, kind, description, amount: Number(pay.amount), voucher: extra.voucher, paymentId: pay.id, orderId: pay.order_id,
      subscriptionId: extra.subscriptionId, method: pay.method, paidAt: row.paid_at, periodEnd: extra.periodEnd, familyName: f.family_name || f.slug,
      site: `${f.slug}.vatavan.com`, name, email };
    await mail(email, receiptSubject(data), receiptEmail(data), { tags: [{ name: 'category', value: 'receipt' }] });
    await db.from('receipts').update({ emailed_at: new Date().toISOString() }).eq('id', row.id);
  } catch (e) { console.error('receipt', String(e)); }
}
const rupeesOf = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const EXPORTS = 'closing-exports';
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const exportPath = (slug: string, id: string, p: string) => `${slug}/${id}/${p}`;

// ---- payments (Razorpay): keys are Edge Function secrets; nothing here works until they are set ----
const RZP = { id: Deno.env.get('RAZORPAY_KEY_ID') || '', secret: Deno.env.get('RAZORPAY_KEY_SECRET') || '', hook: Deno.env.get('RAZORPAY_WEBHOOK_SECRET') || '' };
async function rzp(method: string, path: string, body?: unknown) {
  const r = await fetch('https://api.razorpay.com/v1' + path, { method, headers: { authorization: 'Basic ' + btoa(`${RZP.id}:${RZP.secret}`), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Razorpay: ' + (j?.error?.description || r.status));
  return j;
}
/** Razorpay's plan id for this key mode, kind and amount; made the first time it's needed (a voucher price is its own plan). */
async function planId(kind: 'family_yearly' | 'storage_yearly', amount: number) {
  const mode = modeOf(RZP.id), p = recurringInfo(kind, amount);
  const { data } = await db.from('billing_plans').select('provider_plan_id').eq('mode', mode).eq('plan', kind).eq('amount', amount).maybeSingle();
  if (data) return data.provider_plan_id as string;
  const made = await rzp('POST', '/plans', { period: p.period, interval: 1, item: { name: p.name, amount, currency: 'INR' } });
  await db.from('billing_plans').insert({ mode, plan: kind, amount, provider_plan_id: made.id });
  return made.id as string;
}
/** The family this browser asked for (by its sign-up token; `slug` picks one when the account has several). */
async function familyOf(token: unknown, slug?: unknown) {
  if (!uuid(token)) return null;
  let q = db.from('families').select('id, slug, family_name, status, shared').eq('signup_id', token).not('status', 'in', '(cancelled,deleted)');
  if (typeof slug === 'string' && slug) q = q.eq('slug', slug.toLowerCase().slice(0, 40));
  const { data: f } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!f) return null;
  const { data: su } = await db.from('signups').select('name, email').eq('id', token).maybeSingle();
  return { ...f, name: su?.name || '', email: su?.email || '' };
}
/** a shared family's plan and photo space, worked out again from its payments and written to the shared database */
async function syncPlan(familyId: string) {
  const { data: f } = await db.from('families').select('slug, shared, demo').eq('id', familyId).maybeSingle();
  if (!f?.shared || !SHARED.url || !SHARED.key) return null;
  if (f.demo) return { plan: 'lifetime', packs: 1, gb: 20 };   // demo sites keep every feature; set by Vatavan in SQL, never by billing
  const [{ data: subs }, { data: life }] = await Promise.all([
    db.from('subscriptions').select('plan, status, quantity').eq('family_id', familyId).eq('provider', 'razorpay'),
    db.from('payments').select('id').eq('family_id', familyId).eq('kind', 'lifetime').eq('status', 'paid').limit(1)]);
  const { plan, packs } = planFrom((subs || []) as { plan: string; status: string }[], !!life?.length);
  const r = await fetch(`${SHARED.url}/rest/v1/rpc/family_set_plan`, { method: 'POST', headers: { apikey: SHARED.key, ...(SHARED.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${SHARED.key}` }), 'content-type': 'application/json' },
    body: JSON.stringify({ p_slug: f.slug, p_plan: plan, p_quota_gb: quotaGb(plan, packs) }), signal: AbortSignal.timeout(10_000) });
  if (!r.ok) console.error('plan sync', f.slug, r.status);
  return { plan, packs, gb: quotaGb(plan, packs) };
}
/** Lifetime replaces Family: stop the yearly subscription (nothing more is charged) */
async function endFamilySub(familyId: string) {
  const { data: subs } = await db.from('subscriptions').select('id, provider_subscription_id').eq('family_id', familyId).eq('provider', 'razorpay').eq('plan', 'family_yearly').in('status', ['active', 'cancelling', 'past_due', 'created']);
  for (const x of subs || []) {
    await rzp('POST', `/subscriptions/${x.provider_subscription_id}/cancel`, { cancel_at_cycle_end: 0 }).catch((e) => console.error('cancel', String(e)));
    await db.from('subscriptions').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', x.id);
  }
}
const bearerOf = (req: Request) => (req.headers.get('authorization') || '').replace(/^Bearer /, '');
const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') || '';
  const cors: Record<string, string> = {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin',
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  if (origin && !ORIGINS.includes(origin)) return reply({ error: 'Not allowed' }, 403);
  const path = new URL(req.url).pathname.replace(/^.*\/vatavan/, '') || '/';
  // Razorpay, the build job and the sign-in helper prove themselves in their own way; everything else must come through the helper
  const OWN_PROOF = ['/billing/webhook', '/nudge/run', '/progress', '/provision/next', '/provision/standing-key', '/signup/verified', '/closing/next', '/closing/export', '/closing/mail', '/closing/done', '/closing/expire'];
  const viaHelper = await same(req.headers.get('x-vatavan-helper') || '', await helperKey());
  if (!OWN_PROOF.includes(path) && !viaHelper) return reply({ error: 'Not found' }, 404);
  // the visitor's address: set by the helper from Cloudflare's own header, so it can be trusted here
  const ip = (viaHelper ? req.headers.get('x-forwarded-for') : req.headers.get('cf-connecting-ip'))?.split(',')[0].trim() || 'unknown';
  // Razorpay's webhooks: the raw body is what's signed, so read it before anything else
  if (path === '/billing/webhook') {
    const raw = await req.text();
    if (!RZP.hook || !(await webhookSignatureOk(raw, req.headers.get('x-razorpay-signature') || '', RZP.hook))) return reply({ error: 'Not allowed' }, 401);
    let ev: { event?: string; payload?: { subscription?: { entity?: Record<string, unknown> } } } = {};
    try { ev = JSON.parse(raw); } catch { return reply({ error: 'Send JSON.' }, 400); }
    // a refund Vatavan issued from Razorpay (only ever an exception): note it on the receipt and tell the family once
    const refund = (ev.payload as { refund?: { entity?: { id?: string; amount?: number; payment_id?: string } } } | undefined)?.refund?.entity;
    if (ev.event === 'refund.processed' && refund?.id && refund.payment_id) {
      const { error: seen } = await db.from('billing_events').insert({ id: (req.headers.get('x-razorpay-event-id') || `refund.processed:${refund.id}`).slice(0, 200), event: 'refund.processed', provider_subscription_id: null });
      if (seen?.code === '23505') return reply({ ok: true, duplicate: true });
      const { data: rc } = await db.from('receipts').select('id, number, description, amount, refunded_amount, refund_ids, billed_to_name, billed_to_email, family_id').eq('provider_payment_id', refund.payment_id).maybeSingle();
      if (rc && !(rc.refund_ids || []).includes(refund.id)) {
        const refunded = Math.min(rc.amount, (rc.refunded_amount || 0) + Number(refund.amount || 0));
        await db.from('receipts').update({ refunded_amount: refunded, refunded_at: new Date().toISOString(), refund_ids: [...(rc.refund_ids || []), refund.id] }).eq('id', rc.id);
        await db.from('payments').update({ status: 'refunded' }).eq('provider_payment_id', refund.payment_id);
        if (rc.billed_to_email) {
          const { data: f } = await db.from('families').select('family_name, slug').eq('id', rc.family_id).maybeSingle();
          await mail(rc.billed_to_email, refundSubject(rc.number), refundEmail({ number: rc.number, description: rc.description, refunded: Number(refund.amount || 0), amount: rc.amount,
            refundId: refund.id, name: rc.billed_to_name || 'there', familyName: f?.family_name || f?.slug || 'your family' }), { tags: [{ name: 'category', value: 'refund' }] }).catch((e) => console.error('refund mail', String(e)));
        }
      }
      return reply({ ok: true });
    }
    const order = (ev.payload as { order?: { entity?: { id?: string; status?: string } } } | undefined)?.order?.entity;
    if (ev.event === 'order.paid' && order?.id) {
      const { error: seen } = await db.from('billing_events').insert({ id: (req.headers.get('x-razorpay-event-id') || `order.paid:${order.id}`).slice(0, 200), event: 'order.paid', provider_subscription_id: null });
      if (seen?.code === '23505') return reply({ ok: true, duplicate: true });
      const { data: p } = await db.from('payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('provider_order_id', order.id).eq('status', 'created').select('family_id, kind');
      if (p?.[0]?.family_id && p[0].kind === 'lifetime') { await endFamilySub(p[0].family_id); await syncPlan(p[0].family_id); }
      // the receipt: Checkout's own confirm may have marked it paid first, so look the payment up either way
      const pay = ((ev.payload as { payment?: { entity?: RzpPayment } } | undefined)?.payment?.entity || {}) as RzpPayment;
      const { data: po } = await db.from('payments').select('family_id, kind, voucher, amount').eq('provider_order_id', order.id).maybeSingle();
      if (po?.family_id) await issueReceipt(po.family_id, po.kind as 'lifetime' | 'support', po.kind === 'lifetime' ? 'Lifetime plan (10 GB), paid once' : `A gift to Vatavan, ${rupeesOf(Number(pay.amount || po.amount))}`,
        { ...pay, order_id: pay.order_id || order.id, amount: pay.amount || po.amount }, { voucher: po.voucher });
      return reply({ ok: true });
    }
    const ent = (ev.payload?.subscription?.entity || {}) as { id?: string; status?: string; current_end?: number };
    const eventId = req.headers.get('x-razorpay-event-id') || `${ev.event}:${ent.id}:${ent.current_end || ''}:${ent.status || ''}`;
    const { error: seen } = await db.from('billing_events').insert({ id: eventId.slice(0, 200), event: String(ev.event || '').slice(0, 60), provider_subscription_id: ent.id || null });
    if (seen?.code === '23505') return reply({ ok: true, duplicate: true });
    const change = statusFromEvent(String(ev.event || ''), ent);
    if (change && ent.id) {
      const patch: Record<string, unknown> = { status: change.status, updated_at: new Date().toISOString() };
      if (change.current_period_end !== undefined && change.current_period_end !== null) patch.current_period_end = change.current_period_end;
      // a cancellation asked for at the end of the paid period stays "cancelling" until Razorpay says it has ended
      const { data: row } = await db.from('subscriptions').update(patch).eq('provider_subscription_id', ent.id).select('family_id, plan, voucher, quantity');
      if (row?.[0]?.family_id) await syncPlan(row[0].family_id);
      // every successful charge (the first year and each renewal) gets its own receipt
      const pay = ((ev.payload as { payment?: { entity?: RzpPayment } } | undefined)?.payment?.entity || {}) as RzpPayment;
      if (ev.event === 'subscription.charged' && row?.[0]?.family_id && pay.id) {
        const r0 = row[0], fam = r0.plan === 'family_yearly';
        await issueReceipt(r0.family_id, fam ? 'family' : 'storage', fam ? 'Family plan (10 GB), one year' : `Extra storage, ${(Number(r0.quantity) || 1) * STORAGE_PACK.gb} GB, one year`, pay,
          { voucher: fam ? r0.voucher : null, subscriptionId: ent.id, periodEnd: change.current_period_end ? String(change.current_period_end) : null });
      }
    }
    return reply({ ok: true });
  }

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { return reply({ error: 'Send JSON.' }, 400); }

  try {
    if (path === '/view') {
      const page = text(b.page, 20);
      if (!PAGES.includes(page) || limited('v' + ip, 60)) return reply({ ok: true });
      await db.rpc('count_view', { p: page });
      return reply({ ok: true });
    }

    if (path === '/signup') {
      if (limited('s' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute and try again.' }, 429);
      if (text(b.website, 100)) return reply({ token: null, welcome: true });   // honeypot: people never fill it
      const row = {
        name: text(b.name, 120), email: text(b.email, 200).toLowerCase(),
        family_name: text(b.family_name, 120) || null, community: text(b.community, 40) || null,
        city: text(b.city, 80) || null, country: text(b.country, 80) || null,
        family_size: SIZES.includes(text(b.family_size, 20)) ? text(b.family_size, 20) : null,
        consent_text: CONSENT,
      };
      if (!row.name) return reply({ error: 'Please write your name.' }, 400);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return reply({ error: 'Please check your email address.' }, 400);
      if (throwaway(row.email)) return reply({ error: 'Please use an email address you keep, so we can reach you about your website.' }, 400);
      if (b.consent !== true) return reply({ error: 'Please tick the box to agree, so we can keep your sign-up.' }, 400);
      const { data, error } = await db.from('signups').insert(row).select('id').single();
      if (error) {
        // already signed up: change nothing, and give nothing back that would let a stranger edit or delete it
        if (error.code === '23505') return reply({ token: null, welcome: true });
        throw error;
      }
      return reply({ token: data.id, welcome: false });
    }

    if (path === '/signup/verified') {
      // from our sign-in helper only (api.vatavan.com, src/oauth.ts): the email was verified by Google, Microsoft or Yahoo,
      // so the browser may have this email's sign-up token, new or existing. Never reachable from the public pass-through.
      const want = Deno.env.get('SIGNUP_KEY');
      const got = req.headers.get('x-signup-key') || '';
      if (!want || !got || await sha256(got) !== await sha256(want)) return reply({ error: 'Not allowed' }, 403);
      const email = text(b.email, 200).toLowerCase(), name = text(b.name, 120) || email.split('@')[0];
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply({ error: 'No email.' }, 400);
      const { data: have } = await db.from('signups').select('id').eq('email', email).maybeSingle();
      if (have) {
        await db.from('signups').update({ verified_at: new Date().toISOString() }).eq('id', have.id).is('verified_at', null);
        return reply({ token: have.id, welcome: true });
      }
      const { data, error } = await db.from('signups').insert({ name, email, family_name: text(b.family_name, 120) || null,
        community: text(b.community, 40) || null, consent_text: CONSENT, verified_at: new Date().toISOString() }).select('id').single();
      if (error) throw error;
      return reply({ token: data.id, welcome: false });
    }

    if (path === '/signup/code') {
      // email this sign-up a 6-digit code (at most 3 an hour); nothing is said about whether an address exists
      if (!uuid(b.token) || limited('c' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const { data: su } = await db.from('signups').select('id, name, email, verified_at, code_sent_at, code_count').eq('id', b.token).maybeSingle();
      if (!su) return reply({ error: 'Please sign up again: we could not find your sign-up.' }, 400);
      if (su.verified_at) return reply({ ok: true, verified: true });
      const hourAgo = Date.now() - 3_600_000, recent = su.code_sent_at && Date.parse(su.code_sent_at) > hourAgo;
      if (recent && (su.code_count || 0) >= 3) return reply({ error: 'We’ve sent 3 codes this hour. Please use the newest one, or try again in an hour.' }, 429);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
      await db.from('signups').update({ code_hash: await sha256(`vatavan-code:${su.id}:${code}`), code_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        code_tries: 0, code_sent_at: recent ? su.code_sent_at : new Date().toISOString(), code_count: recent ? (su.code_count || 0) + 1 : 1 }).eq('id', su.id);
      try { await sendCode(su.email, su.name, code); } catch (e) { console.error('code mail', e); return reply({ error: 'We couldn’t send the email just now. Please try again in a few minutes, or continue with Google, Microsoft or Yahoo.' }, 503); }
      return reply({ ok: true, sent: true });
    }

    if (path === '/signup/email') {
      // sign up or sign in with just an email: we email a 6-digit code; the sign-up's token is given only for the right code.
      // The answer is the same whether or not the address was already signed up.
      if (limited('e' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute and try again.' }, 429);
      if (text(b.website, 100)) return reply({ ok: true, sent: true });   // honeypot
      const email = text(b.email, 200).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return reply({ error: 'Please check your email address, e.g. name@gmail.com.' }, 400);
      if (throwaway(email)) return reply({ error: 'Please use an email address you keep, so we can reach you about your website.' }, 400);
      let { data: su } = await db.from('signups').select('id, name, code_sent_at, code_count').eq('email', email).maybeSingle();
      if (!su) {
        if (b.consent !== true) return reply({ error: 'Please tick the box to agree first.' }, 400);
        const { data, error } = await db.from('signups').insert({ name: email.split('@')[0].slice(0, 120), email, consent_text: CONSENT }).select('id, name, code_sent_at, code_count').single();
        if (error && error.code !== '23505') throw error;
        su = data || (await db.from('signups').select('id, name, code_sent_at, code_count').eq('email', email).single()).data;
      }
      const hourAgo = Date.now() - 3_600_000, recent = su!.code_sent_at && Date.parse(su!.code_sent_at) > hourAgo;
      if (recent && (su!.code_count || 0) >= 3) return reply({ error: 'We’ve sent 3 codes this hour. Please use the newest one, or try again in an hour.' }, 429);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
      await db.from('signups').update({ code_hash: await sha256(`vatavan-code:${su!.id}:${code}`), code_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        code_tries: 0, code_sent_at: recent ? su!.code_sent_at : new Date().toISOString(), code_count: recent ? (su!.code_count || 0) + 1 : 1 }).eq('id', su!.id);
      try { await sendCode(email, su!.name || '', code); } catch (e) { console.error('code mail', e); return reply({ error: 'We couldn’t send the email just now. Please try again in a few minutes, or continue with Google, Microsoft or Yahoo.' }, 503); }
      return reply({ ok: true, sent: true });
    }

    if (path === '/signup/email/confirm') {
      // the right code → this browser gets the sign-up's token (and the email counts as verified)
      if (limited('k' + ip, 10)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const email = text(b.email, 200).toLowerCase(), code = text(b.code, 10).replace(/\D/g, '');
      const { data: su } = await db.from('signups').select('id, name, family_name, community, code_hash, code_expires_at, code_tries').eq('email', email).maybeSingle();
      const stale = 'That code has run out. Ask for a new one.';
      if (!su || !su.code_hash || !su.code_expires_at || Date.parse(su.code_expires_at) < Date.now() || (su.code_tries || 0) >= 5) return reply({ error: stale }, 400);
      if (!(await same(await sha256(`vatavan-code:${su.id}:${code}`), su.code_hash))) {
        await db.from('signups').update({ code_tries: (su.code_tries || 0) + 1 }).eq('id', su.id);
        return reply({ error: 'That code isn’t right. Check the newest email from Vatavan.' }, 400);
      }
      await db.from('signups').update({ verified_at: new Date().toISOString(), code_hash: null, code_expires_at: null, last_seen_at: new Date().toISOString() }).eq('id', su.id);
      return reply({ token: su.id, name: su.name || '', family_name: su.family_name || '', community: su.community || '' });
    }

    if (path === '/signup/confirm') {
      if (!uuid(b.token) || limited('k' + ip, 10)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const code = text(b.code, 10).replace(/\D/g, '');
      const { data: su } = await db.from('signups').select('id, verified_at, code_hash, code_expires_at, code_tries').eq('id', b.token).maybeSingle();
      if (!su) return reply({ error: 'Please sign up again: we could not find your sign-up.' }, 400);
      if (su.verified_at) return reply({ ok: true });
      if (!su.code_hash || !su.code_expires_at || Date.parse(su.code_expires_at) < Date.now() || (su.code_tries || 0) >= 5)
        return reply({ error: 'That code has run out. Ask for a new one.' }, 400);
      if (!(await same(await sha256(`vatavan-code:${su.id}:${code}`), su.code_hash))) {
        await db.from('signups').update({ code_tries: (su.code_tries || 0) + 1 }).eq('id', su.id);
        return reply({ error: 'That code isn’t right. Check the newest email from Vatavan.' }, 400);
      }
      await db.from('signups').update({ verified_at: new Date().toISOString(), code_hash: null, code_expires_at: null }).eq('id', su.id);
      return reply({ ok: true });
    }

    if (path === '/step') {
      const step = text(b.step, 30);
      if (!uuid(b.token) || !STEPS.includes(step) || limited('t' + ip, 60)) return reply({ ok: true });
      await db.from('setup_steps').upsert({ signup_id: b.token, step }, { onConflict: 'signup_id,step', ignoreDuplicates: true });
      await db.from('signups').update({ last_seen_at: new Date().toISOString() }).eq('id', b.token);
      return reply({ ok: true });
    }

    if (path === '/reminders/stop') {
      // "Stop these reminders" from a setup reminder email (project 0034): the link carries the family and its token
      const f = String(b.f || ''), t = String(b.t || '');
      if (!uuid(f) || !/^[0-9a-f]{32}$/.test(t) || !(await same(t, await remindToken(f)))) return reply({ error: 'That link doesn’t work. Reply to the email and we’ll stop them for you.' }, 400);
      await db.from('families').update({ reminders_off: true }).eq('id', f);
      return reply({ ok: true });
    }

    if (path === '/forget') {
      if (!uuid(b.token)) return reply({ error: 'Nothing to delete on this computer.' }, 400);
      await db.from('signups').delete().eq('id', b.token);
      return reply({ ok: true });
    }

    if (path === '/address') {
      // is this family address free? (no names or emails given back)
      if (limited('d' + ip, 30)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const slug = text(b.slug, 40).toLowerCase();
      const problem = newSlugProblem(slug);
      if (problem) return reply({ available: false, problem });
      const { count } = await db.from('families').select('id', { count: 'exact', head: true }).or(`slug.eq.${slug},old_slugs.cs.{${slug}}`);   // a closed family's address stays theirs
      return reply({ available: !count, problem: count ? 'Another family has that address. Try adding your town or a word, like sharma-jaipur.' : null });
    }

    if (path === '/family/delete/code' || path === '/family/delete') {
      // the family's admin deletes their own website: from the browser that signed up, confirmed by a code to their email
      if (!uuid(b.token) || limited('x' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const { data: su } = await db.from('signups').select('id, name, email, code_hash, code_expires_at, code_tries, code_sent_at, code_count').eq('id', b.token).maybeSingle();
      const { data: fam } = su ? await db.from('families').select('id, slug, family_name, status, demo').eq('signup_id', su.id).not('status', 'in', '(cancelled,deleted)').maybeSingle() : { data: null };
      if (!su || !fam) return reply({ error: 'This browser has no family website to delete. Write to privacy@vatavan.com and we’ll help.' }, 404);
      if (fam.demo) return reply({ error: 'This is a demo website. Write to hello@vatavan.com.' }, 400);
      if (fam.status === 'closing') return reply({ ok: true, closing: true });
      if (!['ready', 'paused', 'failed'].includes(fam.status)) return reply({ error: 'Your website is still being built. Try again once it’s ready.' }, 409);
      if (path === '/family/delete/code') {
        const hourAgo = Date.now() - 3_600_000, recent = su.code_sent_at && Date.parse(su.code_sent_at) > hourAgo;
        if (recent && (su.code_count || 0) >= 3) return reply({ error: 'We’ve sent 3 codes this hour. Please use the newest one, or try again in an hour.' }, 429);
        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
        await db.from('signups').update({ code_hash: await sha256(`vatavan-delete:${su.id}:${code}`), code_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
          code_tries: 0, code_sent_at: recent ? su.code_sent_at : new Date().toISOString(), code_count: recent ? (su.code_count || 0) + 1 : 1 }).eq('id', su.id);
        try {
          await mail(su.email, `${code} confirms deleting ${fam.slug}.vatavan.com`, { headline: 'Confirm deleting your website.', preheader: `${code} is your code. It works for 15 minutes.`,
            paras: [`Hello ${escH(String(su.name || '').split(/\s+/)[0] || 'there')},`,
              `Type this code on vatavan.com to delete <b>${escH(fam.family_name)}</b>’s website (${fam.slug}.vatavan.com). Before it goes, we’ll email you your family’s records.`,
              'If you didn’t ask to delete your family’s website, ignore this email: nothing changes without the code.'], code, codeNote: 'Works for 15 minutes' });
        } catch (e) { console.error('delete code mail', e); return reply({ error: 'We couldn’t send the email just now. Please try again in a few minutes.' }, 503); }
        return reply({ ok: true, sent: true });
      }
      if (text(b.slug, 40).toLowerCase() !== fam.slug) return reply({ error: `Type your web address exactly: ${fam.slug}` }, 400);
      const code = text(b.code, 10).replace(/\D/g, '');
      if (!su.code_hash || !su.code_expires_at || Date.parse(su.code_expires_at) < Date.now() || (su.code_tries || 0) >= 5) return reply({ error: 'That code has run out. Ask for a new one.' }, 400);
      if (!(await same(await sha256(`vatavan-delete:${su.id}:${code}`), su.code_hash))) {
        await db.from('signups').update({ code_tries: (su.code_tries || 0) + 1 }).eq('id', su.id);
        return reply({ error: 'That code isn’t right. Check the newest email from Vatavan.' }, 400);
      }
      await db.from('signups').update({ code_hash: null, code_expires_at: null }).eq('id', su.id);
      // stop renewal at once (payments already made aren't refunded)
      const { data: subs } = await db.from('subscriptions').select('id, provider_subscription_id, status').eq('family_id', fam.id).eq('provider', 'razorpay').in('status', ['active', 'cancelling', 'past_due', 'paused']);
      for (const sb of subs || []) {
        if (RZP.id && sb.provider_subscription_id) await rzp('POST', `/subscriptions/${sb.provider_subscription_id}/cancel`, { cancel_at_cycle_end: 0 }).catch((e) => console.error('cancel', String(e)));
        await db.from('subscriptions').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', sb.id);
      }
      const { data: ok } = await db.rpc('family_close_request', { p_family: fam.id });
      if (!ok) return reply({ error: 'We couldn’t start that just now. Write to privacy@vatavan.com.' }, 409);
      await wakeBuilder({ close_only: 'true' });
      return reply({ ok: true, closing: true });
    }

    if (path === '/family/start') {
      // the signed-up admin chooses the address and accepts the declaration; payment comes next
      if (!uuid(b.token)) return reply({ error: 'Please sign up first.' }, 400);
      if (limited('f' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const slug = text(b.slug, 40).toLowerCase(), problem = newSlugProblem(slug);
      if (problem) return reply({ error: problem }, 400);
      const answers = (b.declaration && typeof b.declaration === 'object') ? b.declaration as Record<string, unknown> : {};
      if (!DECLARATION_KEYS.every((k) => answers[k] === true)) return reply({ error: 'Please tick every box to continue.' }, 400);
      const { data: su } = await db.from('signups').select('id, email, family_name, community, verified_at').eq('id', b.token).maybeSingle();
      if (!su) return reply({ error: 'Please sign up again: we could not find your sign-up.' }, 400);
      if (!su.verified_at) return reply({ error: 'Please confirm your email first.', verify: true }, 403);
      const familyName = text(b.family_name, 120) || su.family_name;
      if (!familyName) return reply({ error: 'Please write your family\'s name.' }, 400);
      // traditions: asked on the setup page too (the sign-in shortcut skips the sign-up form)
      const picked = text(b.community, 30);
      const community = /^[a-z_]{2,30}$/.test(picked) ? picked : su.community;
      if (community && !su.community) await db.from('signups').update({ community }).eq('id', su.id);
      if (SIGNUPS_PAUSED) {
        // keep what they asked for, so we can email them the moment the new Vatavan opens
        await db.from('signups').update({ family_name: familyName }).eq('id', su.id);
        return reply({ error: 'New family websites open again soon.', paused: true }, 503);
      }
      const row = { signup_id: su.id, slug, family_name: familyName, community, admin_email: su.email,
        declaration_version: DECLARATION_VERSION, declaration: Object.fromEntries(DECLARATION_KEYS.map((k) => [k, true])) };
      // a cap per day, so nobody can fill our accounts with sites (each one is a real database)
      const { count: today } = await db.from('families').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
      if ((today || 0) >= DAILY_SITES) return reply({ error: 'We’re building a lot of family websites today. Please try again tomorrow, or write to hello@vatavan.com.' }, 429);
      const { data: fam, error } = await db.from('families').insert(row).select('id').single();
      if (error) {
        if (error.code === '23505') return reply({ error: /slug/.test(error.message) ? 'Another family has just taken that address. Please choose another.' : 'You already have a family site on the way.' }, 409);
        throw error;
      }
      // the shared platform (one database for every family): the site exists the moment its row does
      if (SHARED.url && SHARED.key) {
        const r = await fetch(`${SHARED.url}/rest/v1/rpc/create_family`, { method: 'POST', headers: { apikey: SHARED.key, ...(SHARED.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${SHARED.key}` }), 'content-type': 'application/json' },
          body: JSON.stringify({ p_slug: slug, p_name: familyName, p_community: community || '', p_admin_email: su.email, p_plan: 'free', p_quota_gb: 2 }), signal: AbortSignal.timeout(15_000) });
        if (!r.ok) {
          const msg = ((await r.json().catch(() => ({}))) as { message?: string }).message || '';
          await db.from('families').delete().eq('id', fam.id);
          return reply({ error: /taken/.test(msg) ? 'Another family has just taken that address. Please choose another.' : 'We couldn’t make your family’s website just now. Please try again in a minute.' }, /taken/.test(msg) ? 409 : 502);
        }
        const now = new Date().toISOString();
        const { error: up } = await db.from('families').update({ shared: true, status: 'ready', ready_at: now, site_url: `https://${slug}.vatavan.com`, updated_at: now }).eq('id', fam.id);
        if (up) throw up;
        await db.from('provision_events').insert({ family_id: fam.id, status: 'ready', message: 'made on the shared platform' });
        return reply({ ok: true, next: 'ready' });
      }
      // 14-day trial (0011), straight into the build queue; wake the build job at once if we can (else its 5-minute timer picks it up)
      await db.rpc('family_queue', { p_family: fam.id });
      await wakeBuilder();
      return reply({ ok: true, next: 'building' });
    }

    if (path === '/family/status') {
      // the progress page: only for the browser that signed up (its token), and only status and plain messages
      if (!uuid(b.token) || limited('p' + ip, 60)) return reply({ status: null });
      const { data } = await db.rpc('family_progress', { p_signup: b.token });
      return reply(data || { status: null });
    }

    if (path === '/account') {
      // vatavan.com's account page: every family website this person runs (matched by the email they signed up with),
      // its plan and address, and counts about it. Counts and dates only, never names or anything anyone wrote.
      if (!uuid(b.token) || limited('a' + ip, 30)) return reply({ families: [] });
      const { data: su } = await db.from('signups').select('id, name, email').eq('id', b.token).maybeSingle();
      if (!su) return reply({ families: [] });
      const email = String(su.email || '').toLowerCase();
      const { data: sibs } = email ? await db.from('signups').select('id').ilike('email', email) : { data: [{ id: su.id }] };
      const ids = [...new Set([su.id, ...((sibs || []) as { id: string }[]).map((x) => x.id)])];
      const { data: fams } = await db.from('families')
        .select('id, slug, family_name, status, site_url, ready_at, created_at, eta_at, claimed_at, demo, shared, admin_email')
        .or(`signup_id.in.(${ids.join(',')})${email ? `,admin_email.ilike.${email.replace(/[,()]/g, '')}` : ''}`)
        .not('status', 'in', '(cancelled,deleted,closing)').order('created_at', { ascending: true }).limit(20);
      const list = (fams || []) as { id: string; slug: string; family_name: string; status: string; site_url: string | null; ready_at: string | null; created_at: string; eta_at: string | null; claimed_at: string | null; demo: boolean; shared: boolean }[];
      const shared = list.filter((f) => f.shared).map((f) => f.slug);
      const { data: stats } = shared.length ? await db.schema('public').rpc('account_family_stats', { p_slugs: shared }) : { data: [] };
      const by = new Map(((stats || []) as { slug: string }[]).map((x) => [x.slug, x]));
      const { data: subs } = list.length ? await db.from('subscriptions').select('family_id, plan, status, current_period_end')
        .in('family_id', list.map((f) => f.id)).eq('provider', 'razorpay').eq('plan', 'family_yearly') : { data: [] };
      const renew = new Map(((subs || []) as { family_id: string; status: string; current_period_end: string | null }[])
        .filter((x) => ['active', 'cancelling', 'past_due'].includes(x.status)).map((x) => [x.family_id, { status: x.status, until: x.current_period_end }]));
      return reply({
        name: su.name || '', email: su.email || '',
        families: list.map(({ id, ...f }) => ({ ...f, stats: by.get(f.slug) || null, renewal: renew.get(id) || null })),
      });
    }

    if (path === '/billing/voucher') {
      // what a voucher takes off Family or Lifetime, before paying
      if (limited('v' + ip, 20)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const code = voucherCode(b.code), plan = b.plan === 'lifetime' ? 'lifetime' : 'family';
      const pct = voucherShape(code) ? (await db.rpc('voucher_peek', { p_code: code, p_plan: plan })).data as number | null : null;
      if (!pct) return reply({ ok: false, message: 'That voucher isn’t valid for this plan. Check the letters, or write to hello@vatavan.com.' });
      return reply({ ok: true, percent: pct, amount: discounted(PLANS[plan].amount, pct) });
    }

    if (path === '/billing/subscribe' || path === '/billing/order') {
      // Family or extra space (a yearly Razorpay subscription), Lifetime or support (a one-time order); Checkout opens in the browser
      if (limited('b' + ip, 10)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      if (!RZP.id || !RZP.secret) return reply({ ready: false, message: 'Payments open in a few days. Your website keeps working on the Free plan until then.' });
      const fam = await familyOf(b.token, b.slug);
      if (!fam) return reply({ error: 'We couldn’t find your family’s website from this computer. Sign in on vatavan.com with the email you signed up with.' }, 400);
      if (!fam.shared) return reply({ error: 'Your website moves to the new plans soon. There’s nothing to pay until then.' }, 409);
      const { data: subs } = await db.from('subscriptions').select('id, plan, status, quantity, amount, created_at, provider_subscription_id').eq('family_id', fam.id).eq('provider', 'razorpay');
      const { data: life } = await db.from('payments').select('id').eq('family_id', fam.id).eq('kind', 'lifetime').eq('status', 'paid').limit(1);
      const now = planFrom((subs || []) as { plan: string; status: string }[], !!life?.length);
      const live = (x: { status: string }) => ['active', 'cancelling', 'past_due'].includes(x.status);
      const what = String(b.plan || b.kind || '');
      const base = { ready: true, key_id: RZP.id, name: fam.name, email: fam.email, family_name: fam.family_name };
      // a voucher (Family or Lifetime only), used up when the payment is set up
      const code = voucherCode(b.voucher);
      let pct = 0;
      if (code && (what === 'family' || what === 'lifetime')) {
        pct = voucherShape(code) ? ((await db.rpc('voucher_peek', { p_code: code, p_plan: what })).data as number | null) || 0 : 0;
        if (!pct) return reply({ error: 'That voucher isn’t valid for this plan.' }, 400);
      }
      const take = async () => { if (code && pct) await db.rpc('voucher_take', { p_code: code, p_plan: what }); };
      if (path === '/billing/subscribe' && what === 'family') {
        if (now.plan !== 'free') return reply({ already: true, message: `You’re already on ${PLANS[now.plan].name}.` });
        const amount = discounted(PLANS.family.amount, pct);
        // reopening Checkout reuses today's unpaid subscription for the same price instead of making another
        const waiting = (subs || []).find((x) => x.plan === 'family_yearly' && x.status === 'created' && x.amount === amount && Date.now() - Date.parse(x.created_at as string) < 86_400_000);
        if (waiting?.provider_subscription_id) return reply({ ...base, subscription_id: waiting.provider_subscription_id, label: recurringInfo('family_yearly', amount).label });
        const made = await rzp('POST', '/subscriptions', { plan_id: await planId('family_yearly', amount), total_count: recurringInfo('family_yearly', amount).total, quantity: 1, customer_notify: 1, notes: { family: fam.slug } });
        await db.from('subscriptions').insert({ family_id: fam.id, provider: 'razorpay', provider_subscription_id: made.id, plan: 'family_yearly', status: 'created', amount, voucher: code && pct ? code : null });
        await take();
        return reply({ ...base, subscription_id: made.id, label: recurringInfo('family_yearly', amount).label });
      }
      if (path === '/billing/subscribe' && what === 'storage') {
        if (now.plan === 'free') return reply({ error: 'Extra photo space comes with Family or Lifetime. Choose one of those first.' }, 400);
        const packs = Math.round(Number(b.packs) || 1);
        if (!(packs >= 1 && packs <= STORAGE_PACK.max)) return reply({ error: `Choose between 1 and ${STORAGE_PACK.max} packs of ${STORAGE_PACK.gb} GB.` }, 400);
        if ((subs || []).some((x) => x.plan === 'storage_yearly' && live(x))) return reply({ error: 'You already have extra space. To change how much, cancel it and choose again, or write to hello@vatavan.com.' }, 409);
        const made = await rzp('POST', '/subscriptions', { plan_id: await planId('storage_yearly', STORAGE_PACK.amount), total_count: 30, quantity: packs, customer_notify: 1, notes: { family: fam.slug } });
        await db.from('subscriptions').insert({ family_id: fam.id, provider: 'razorpay', provider_subscription_id: made.id, plan: 'storage_yearly', status: 'created', quantity: packs, amount: STORAGE_PACK.amount * packs });
        return reply({ ...base, subscription_id: made.id, label: `${packs * STORAGE_PACK.gb} GB more storage, ₹${(STORAGE_PACK.amount * packs / 100).toLocaleString('en-IN')} a year` });
      }
      if (path === '/billing/order' && (what === 'lifetime' || what === 'support')) {
        if (what === 'lifetime' && now.plan === 'lifetime') return reply({ already: true, message: 'You already have Lifetime.' });
        const amount = what === 'lifetime' ? discounted(PLANS.lifetime.amount, pct) : supportPaise(b.amount);
        if (!amount) return reply({ error: 'Choose an amount between ₹99 and ₹50,000.' }, 400);
        const made = await rzp('POST', '/orders', { amount, currency: 'INR', receipt: `${what}-${fam.slug}`.slice(0, 40), notes: { family: fam.slug, kind: what } });
        await db.from('payments').insert({ family_id: fam.id, kind: what, provider_order_id: made.id, amount, voucher: code && pct ? code : null });
        await take();
        return reply({ ...base, order_id: made.id, amount, label: what === 'lifetime' ? `Lifetime, ₹${(amount / 100).toLocaleString('en-IN')} once` : `Support Vatavan, ₹${(amount / 100).toLocaleString('en-IN')}` });
      }
      return reply({ error: 'Choose Family, Lifetime, extra space or support.' }, 400);
    }

    if (path === '/billing/confirm') {
      // Checkout's signed answer once the family has paid or set up the payment (the webhook confirms it too)
      const fam = await familyOf(b.token, b.slug);
      const payId = text(b.razorpay_payment_id, 60), sig = text(b.razorpay_signature, 200);
      const sorry = 'We couldn’t confirm that payment. If money left your account, write to hello@vatavan.com and we’ll sort it out.';
      if (!fam || !RZP.secret) return reply({ error: sorry }, 400);
      if (b.razorpay_order_id) {
        const orderId = text(b.razorpay_order_id, 60);
        if (!(await orderSignatureOk(orderId, payId, sig, RZP.secret))) return reply({ error: sorry }, 400);
        const { data: p } = await db.from('payments').update({ status: 'paid', provider_payment_id: payId, paid_at: new Date().toISOString() })
          .eq('provider_order_id', orderId).eq('family_id', fam.id).eq('status', 'created').select('kind');
        if (p?.[0]?.kind === 'lifetime') await endFamilySub(fam.id);
        return reply({ ok: !!p?.length, plan: await syncPlan(fam.id) });
      }
      const subId = text(b.razorpay_subscription_id, 60);
      if (!(await checkoutSignatureOk(payId, subId, sig, RZP.secret))) return reply({ error: sorry }, 400);
      const { data } = await db.from('subscriptions').update({ status: 'active', updated_at: new Date().toISOString() }).eq('provider_subscription_id', subId).eq('family_id', fam.id).in('status', ['created', 'past_due']).select('id');
      return reply({ ok: !!data?.length, plan: await syncPlan(fam.id) });
    }

    if (path === '/billing/receipts') {
      // this family's receipts, newest first: number, date, item and amount (the email has the rest)
      if (limited('r' + ip, 30)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const fam = await familyOf(b.token, b.slug);
      if (!fam) return reply({ receipts: [] });
      const { data } = await db.from('receipts').select('number, paid_at, description, amount, refunded_amount, emailed_at').eq('family_id', fam.id).order('paid_at', { ascending: false }).limit(50);
      return reply({ receipts: data || [] });
    }

    if (path === '/billing/cancel') {
      // stop renewing Family or extra space: it keeps working until the end of what's paid for, then Family goes back to Free
      const fam = await familyOf(b.token, b.slug);
      if (!fam || !RZP.id) return reply({ error: 'We couldn’t find a plan to cancel from this computer.' }, 400);
      const kind = b.which === 'storage' ? 'storage_yearly' : 'family_yearly';
      const { data: s } = await db.from('subscriptions').select('id, provider_subscription_id, current_period_end').eq('family_id', fam.id).eq('provider', 'razorpay').eq('plan', kind).in('status', ['active', 'past_due']).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!s) return reply({ error: 'There’s nothing to cancel.' }, 400);
      await rzp('POST', `/subscriptions/${s.provider_subscription_id}/cancel`, { cancel_at_cycle_end: s.current_period_end ? 1 : 0 });
      await db.from('subscriptions').update({ status: s.current_period_end ? 'cancelling' : 'cancelled', updated_at: new Date().toISOString() }).eq('id', s.id);
      return reply({ ok: true, plan: await syncPlan(fam.id) });
    }

    if (path === '/family/standing') {
      // a family site's own helper asks (server to server) with that site's key: trial / active / grace / paused, nothing else
      const slug = text(b.slug, 40).toLowerCase();
      if (slugProblem(slug) || limited('s' + ip, 120) || !Deno.env.get('SIGNUP_KEY')) return reply({ state: null }, 400);
      if (!(await standingOk(req.headers.get('x-standing-key') || '', slug))) return reply({ state: null }, 403);
      const { data } = await db.rpc('family_standing', { p_slug: slug });
      // while payments are closed nobody can pay, so no site is paused: the site keeps working and the banner says so
      if (data && !RZP.id && (data.state === 'grace' || data.state === 'paused')) return reply({ ...data, hold: true });
      return reply(data || { state: null });
    }

    if (path === '/provision/standing-key') {
      // the build run for this family (its own 45-minute pass) collects the site's standing key for the Worker
      const slug = text(b.slug, 40).toLowerCase();
      if (slugProblem(slug) || !(await runTokenOk(bearerOf(req), slug))) return reply({ error: 'Not allowed' }, 403);
      return reply({ key: await standingKey(slug) });
    }

    if (path === '/progress') {
      // reports from the setup run (scripts/setup.mjs report()): the run's own pass for this family, or the operations token
      const got = bearerOf(req);
      if (!got || !(await runTokenOk(got, text(b.slug, 40)) || await isBuildJob(got))) return reply({ error: 'Not allowed' }, 403);
      const status = text(b.status, 10);
      if (!['working', 'ready', 'failed'].includes(status)) return reply({ error: 'Unknown status.' }, 400);
      const { error } = await db.rpc('provision_report', { p_slug: text(b.slug, 40), p_status: status, p_step: Number.isInteger(b.step) ? b.step : null, p_message: text(b.message, 500) });
      if (error) return reply({ error: 'No family in setup with that address.' }, 404);
      return reply({ ok: true });
    }

    if (path === '/provision/next') {
      // the build job (.github/workflows/provision.yml) asks for the next family to build; only with the operations token
      if (!await isBuildJob(bearerOf(req))) return reply({ error: 'Not allowed' }, 403);
      const { data, error } = await db.rpc('claim_next_family');
      if (error) throw error;
      return reply({ family: data || null, run_token: data?.slug ? await runToken(data.slug) : null });
    }

    if (path === '/admin/login') {
      // step one: the password; a 6-digit code goes to the owner's inbox (works 10 minutes, 5 tries)
      if (limited('a' + ip, 5)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      const ok = await passwordOk(text(b.key, 200));
      if (ok === null) return reply({ error: 'No admin password yet.', claim: true }, 401);
      if (!ok) return reply({ error: 'That password is not right.' }, 401);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
      const { data: k } = await db.from('admin_key').select('id').maybeSingle();
      await db.from('admin_key').update({ code_hash: await sha256('vatavan-admin-code:' + code), code_at: new Date().toISOString(), code_tries: 0 }).eq('id', k!.id);
      await mail(ADMIN_EMAIL(), `${code} is your Vatavan admin code`, { headline: 'Your admin code.', preheader: `${code} works for 10 minutes.`,
        paras: ['Someone typed the admin password on vatavan.com. Type this code to finish signing in.', 'If it wasn’t you, the password is known to someone else: change it now (delete the admin_key row and set a new one).'],
        code, codeNote: 'Works for 10 minutes' }, {}, 10_000);
      return reply({ code_sent: true });
    }
    if (path === '/admin/verify') {
      // step two: the code; then a 12-hour session
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await passwordOk(text(b.key, 200)))) return reply({ error: 'That password is not right.' }, 401);
      const { data: k } = await db.from('admin_key').select('id, code_hash, code_at, code_tries').maybeSingle();
      const fresh = k?.code_at && Date.now() - Date.parse(k.code_at) < 10 * 60_000 && (k.code_tries || 0) < 5;
      if (!k || !fresh) return reply({ error: 'That code has run out. Sign in again for a new one.' }, 401);
      if (!(await same(await sha256('vatavan-admin-code:' + text(b.code, 10).replace(/\D/g, '')), k.code_hash || ''))) {
        await db.from('admin_key').update({ code_tries: (k.code_tries || 0) + 1 }).eq('id', k.id);
        return reply({ error: 'That code is not right.' }, 401);
      }
      await db.from('admin_key').update({ code_hash: null, code_at: null, code_tries: 0 }).eq('id', k.id);
      const session = 'vs_' + hex(crypto.getRandomValues(new Uint8Array(32)));
      await db.from('admin_sessions').delete().lt('expires_at', new Date().toISOString());
      await db.from('admin_sessions').insert({ token_hash: await sha256('vatavan-admin-session:' + session), expires_at: new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString() });
      // No second "new sign-in" email (owner, 12 Dec 2026): the code email already says the password was typed, and
      // anyone able to finish signing in can read that same inbox, so a second email added noise, not safety.
      return reply({ session, hours: SESSION_HOURS });
    }
    if (path === '/admin/logout') {
      const t = text(b.key, 80);
      if (/^vs_[0-9a-f]{64}$/.test(t)) await db.from('admin_sessions').delete().eq('token_hash', await sha256('vatavan-admin-session:' + t));
      return reply({ ok: true });
    }

    if (path === '/admin/requeue') {
      const key = text(b.key, 200);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(key))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      const { data } = await db.rpc('requeue_family', { p_slug: text(b.slug, 40) });
      if (data) await wakeBuilder();
      return reply({ ok: !!data });
    }


    // ---- closing (the build job: GitHub identity) ----
    if (path === '/nudge/run') {
      // the build job asks every few minutes: families whose website has stood empty for 2 hours get one email on how to
      // start the tree, and sign-ups who never asked for a website get one reminder (project 0033: nudged_at)
      if (!(await isBuildJob(bearerOf(req)))) return reply({ error: 'Not allowed' }, 403);
      return reply(await runNudges());
    }
    if (path.startsWith('/closing/') && path !== '/closing/upload-urls') {
      if (!(await isBuildJob(bearerOf(req)))) return reply({ error: 'Not allowed' }, 403);
      if (path === '/closing/expire') {
        // leftovers of a closing that stopped halfway, older than 2 days (normally the copy is deleted straight after the last email)
        const { data: old } = await db.from('closing_exports').select('id, export_id, files, family_id').lt('created_at', new Date(Date.now() - 2 * 86_400_000).toISOString());
        for (const e of old || []) {
          const { data: f } = await db.from('families').select('slug, status').eq('id', e.family_id).maybeSingle();
          if (f?.status === 'closing') continue;
          const paths = ((e.files || []) as { path: string }[]).map((x) => exportPath(f?.slug || '', e.export_id, x.path));
          for (let i = 0; i < paths.length; i += 100) await db.storage.from(EXPORTS).remove(paths.slice(i, i + 100));
          await db.from('closing_exports').delete().eq('id', e.id);
        }
        return reply({ removed: (old || []).length });
      }
      // while families can't pay, only Vatavan's own test families (made-up data) are warned or closed
      const testOnly = !RZP.id;
      if (path === '/closing/next') {
        let warned = 0;
        const { data: due } = await db.rpc('closing_warn_due', { p_test_only: testOnly });
        for (const w of (due || []) as { kind: string; slug: string; family_name: string; admin_email: string; ends_at: string }[]) {
          const a = await adminOf(w.slug); if (!a) continue;
          const site = `https://${w.slug}.vatavan.com`, until = longDay(w.ends_at), trial = w.kind === 'trial';
          try {
            await mail(w.admin_email, trial ? `Your free trial ends on ${until}: choose a plan to keep ${w.slug}.vatavan.com` : `Your plan has ended: renew by ${until} to keep ${w.slug}.vatavan.com`, {
              headline: trial ? `Your free trial ends on ${until}.` : 'Your plan has ended.', button: { label: trial ? 'Choose a plan' : 'Renew your plan', href: 'https://vatavan.com/#billing' }, paras: [
              `Hello ${escH(a.first)},`,
              trial ? `The 14-day free trial for <b>${escH(w.family_name)}</b> ends on ${until}. To keep your website, <a href="${site}">${w.slug}.vatavan.com</a>, <a href="https://vatavan.com/#billing">choose a plan</a> before then.`
                : `The plan for <b>${escH(w.family_name)}</b> has ended (a payment didn’t go through, or it was cancelled). To keep your website, <a href="${site}">${w.slug}.vatavan.com</a>, <a href="https://vatavan.com/#billing">renew</a> by ${until}.`,
              `If not, on ${until} we’ll email you your family’s records (the family tree file, a printable tree and every photograph) and delete the website. After that we keep no copy.`,
              trial ? WHY : 'Thank you for being with Vatavan.'] });
            await db.from('families').update(trial ? { closing_warned_at: new Date().toISOString() } : { lapse_warned_at: new Date().toISOString() }).eq('slug', w.slug);
            warned++;
          } catch (e) { console.error('warn', w.slug, String(e)); }
        }
        const { data: pick } = await db.rpc('closing_pick', { p_test_only: testOnly });
        return reply({ warned, family: pick || null, test_only: testOnly });
      }
      const slug = text(b.slug, 40);
      const a = await adminOf(slug);
      if (!a || a.status !== 'closing') return reply({ error: 'Not closing' }, 409);
      if (path === '/closing/export') {
        // the family's own helper copies its records out, a batch at a time
        const url = a.shared ? `https://${slug}.vatavan.com/api/export/run` : `https://${slug}-api.vatavan.com/export/run`;
        const key = a.shared && sharedRoot() ? await standingKey(slug, sharedRoot()) : await standingKey(slug);
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-standing-key': key },
          body: JSON.stringify({ export_id: a.export_id, cursor: a.export_cursor }), signal: AbortSignal.timeout(110_000) });
        const j = await r.json().catch(() => ({})) as { files?: unknown[]; next?: number; done?: boolean; total?: number; error?: string };
        if (!r.ok) return reply({ error: `the site's helper answered ${r.status}: ${j.error || ''}` }, 502);
        const { data: ex } = await db.from('closing_exports').select('id, files').eq('export_id', a.export_id).single();
        await db.from('closing_exports').update({ files: [...((ex?.files || []) as unknown[]), ...(j.files || [])] }).eq('id', ex!.id);
        await db.from('families').update({ export_cursor: j.next ?? a.export_cursor, export_done_at: j.done ? new Date().toISOString() : null }).eq('id', a.id);
        return reply({ done: !!j.done, next: j.next, total: j.total });
      }
      if (path === '/closing/mail') {
        // the records as email attachments (no copy kept): the tree files and the first photos, then more emails for
        // the rest (under ~17 MB each, so every inbox accepts them); the working copy is deleted after the last one
        if (!a.export_done_at) return reply({ error: 'Not copied yet' }, 409);
        if (a.closed_mail_at) return reply({ ok: true, done: true });
        const { data: ex } = await db.from('closing_exports').select('id, files').eq('export_id', a.export_id).single();
        const files = (ex?.files || []) as { path: string; kind: string; size?: number; caption?: string | null }[];
        const trees = files.filter((x) => x.kind !== 'photo'), photos = files.filter((x) => x.kind === 'photo');
        const LIMIT = 17_000_000;
        const parts: typeof photos[] = [[]];
        let used = 0;
        for (const ph of photos) {
          const n = ph.size || 3_000_000;
          if (used + n > LIMIT && parts[parts.length - 1].length) { parts.push([]); used = 0; }
          parts[parts.length - 1].push(ph); used += n;
        }
        const k = a.mail_cursor || 0, total = parts.length;
        const load = async (f: { path: string }) => {
          const { data: blob } = await db.storage.from(EXPORTS).download(exportPath(slug, a.export_id, f.path));
          return blob ? { filename: `${slug}-${f.path.replace('/', '-')}`, content: b64(new Uint8Array(await blob.arrayBuffer())) } : null;
        };
        const attach = (await Promise.all([...(k === 0 ? trees : []), ...parts[k]].map(load))).filter(Boolean);
        if (k === 0 && attach.length < trees.length) return reply({ error: 'The family tree files are missing' }, 409);
        const why = a.close_reason;
        const first = why === 'admin'
          ? `As you asked, today we’re deleting <b>${escH(a.family_name)}</b>’s website (${slug}.vatavan.com). Here is everything your family put in it.`
          : why === 'ended'
            ? `Your plan for <b>${escH(a.family_name)}</b> has ended and wasn’t renewed, so today we’re closing the website (${slug}.vatavan.com). Here is everything your family put in it.`
            : `Your 14-day free trial has ended without a plan, so today we’re closing <b>${escH(a.family_name)}</b>’s website (${slug}.vatavan.com). Here is everything your family put in it.`;
        const subject = `Your family’s records from Vatavan: ${a.family_name}${total > 1 ? ` (${k + 1} of ${total})` : ''}`;
        const paras = k === 0 ? [
          `Hello ${escH(a.first)},`, first,
          `<b>Attached:</b> your family tree file (<i>.ged</i>, it opens in any family-tree app), a printable family tree${photos.length ? ` and ${parts[0].length === photos.length ? `all ${photos.length}` : `the first ${parts[0].length} of ${photos.length}`} photographs` : ''}.${total > 1 ? ` The other photographs follow in ${total - 1} more email${total > 2 ? 's' : ''}.` : ''}`,
          'Please save them now: once these emails are sent, we keep no copy of anything.',
          why === 'admin' ? 'Renewal has stopped, so you won’t be charged again. Payments already made aren’t refunded.' : WHY,
          `If you’d like your family’s website again, you can start a new one any time at <a href="https://vatavan.com">vatavan.com</a>. Thank you for trying Vatavan.`]
          : [`Hello ${escH(a.first)},`, `Here are more of <b>${escH(a.family_name)}</b>’s photographs (email ${k + 1} of ${total}). Please save them: we keep no copy.`];
        const headline = k > 0 ? `More of your photographs (${k + 1} of ${total}).` : why === 'admin' ? 'Your family’s records, as you asked.' : 'Your family’s records.';
        await mail(a.admin_email, subject, { headline, paras }, attach.length ? { attachments: attach } : {});
        if (k + 1 < total) { await db.from('families').update({ mail_cursor: k + 1 }).eq('id', a.id); return reply({ ok: true, done: false, sent: k + 1, total }); }
        // the last email has gone: delete the working copy now
        const paths = files.map((x) => exportPath(slug, a.export_id, x.path));
        for (let i = 0; i < paths.length; i += 100) await db.storage.from(EXPORTS).remove(paths.slice(i, i + 100));
        await db.from('closing_exports').delete().eq('id', ex!.id);
        await db.from('families').update({ closed_mail_at: new Date().toISOString(), mail_cursor: total }).eq('id', a.id);
        return reply({ ok: true, done: true, sent: total, total, photos: photos.length });
      }
      if (path === '/closing/done') {
        if (!a.closed_mail_at) return reply({ error: 'The records haven’t been sent yet' }, 409);
        if (a.shared) {
          // the shared platform: remove the family's rows and its logins there (its photo folder is emptied by the shared Worker)
          if (!SHARED.url || !SHARED.key) return reply({ error: 'The shared platform isn’t connected' }, 503);
          const r = await fetch(`${SHARED.url}/rest/v1/rpc/close_family`, { method: 'POST', headers: { apikey: SHARED.key, ...(SHARED.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${SHARED.key}` }), 'content-type': 'application/json' },
            body: JSON.stringify({ p_slug: a.slug }), signal: AbortSignal.timeout(60_000) });
          if (!r.ok) return reply({ error: `the shared platform answered ${r.status}` }, 502);
        }
        await db.from('families').update({ status: 'deleted', deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', a.id);
        await db.from('provision_events').insert({ family_id: a.id, status: 'ready', message: 'closed: records sent to the admin, site deleted' });
        return reply({ ok: true });
      }
      return reply({ error: 'Not found' }, 404);
    }

    if (path === '/closing/upload-urls') {
      // the closing site's own helper asks where to put each file (its STANDING_KEY proves which site it is)
      const slug = text(b.slug, 40), exportId = text(b.export_id, 40);
      if (slugProblem(slug) || !(await standingOk(req.headers.get('x-standing-key') || '', slug))) return reply({ error: 'Not allowed' }, 403);
      const { data: f } = await db.from('families').select('status, export_id').eq('slug', slug).maybeSingle();
      if (!f || f.status !== 'closing' || f.export_id !== exportId) return reply({ error: 'Not closing' }, 409);
      const paths = (Array.isArray(b.paths) ? b.paths : []).slice(0, 30).map((x) => text(x, 120));
      if (!paths.length || paths.some((x) => !/^(photos\/)?[a-z0-9][a-z0-9._-]{0,80}$/.test(x) || x.includes('..'))) return reply({ error: 'Bad file names' }, 400);
      const urls: Record<string, string> = {};
      for (const x of paths) {
        const { data, error } = await db.storage.from(EXPORTS).createSignedUploadUrl(exportPath(slug, exportId, x), { upsert: true });
        if (error || !data) return reply({ error: 'Could not make an upload address' }, 500);
        urls[x] = data.signedUrl;
      }
      return reply({ urls });
    }

    if (path === '/admin/community') {
      // the family's traditions, chosen by Vatavan when the sign-up didn't say; the site is rebuilt with them
      const key = text(b.key, 200), community = text(b.community, 30);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(key))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      if (!/^[a-z_]{2,30}$/.test(community)) return reply({ error: 'Choose a tradition.' }, 400);
      const slug = text(b.slug, 40);
      const { data, error } = await db.rpc('family_set_community', { p_slug: slug, p_community: community });
      if (error) throw error;
      const { data: f } = await db.from('families').select('shared').eq('slug', slug).maybeSingle();
      if (data && f?.shared) await db.schema('public').rpc('family_set_tradition', { p_slug: slug, p_community: community });
      else if (data) await wakeBuilder();
      return reply({ ok: !!data });
    }

    if (path === '/admin/claim') {
      const key = text(b.key, 200);
      if (limited('a' + ip, 5)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (key.length < 12) return reply({ error: 'Choose a password of at least 12 characters.' }, 400);
      const { data: have } = await db.from('admin_key').select('id').maybeSingle();
      if (have) return reply({ error: 'An admin password is already set. Sign in with it.' }, 409);
      // only the owner can set it: a one-time setup code, kept only as a fingerprint and used up here
      // setup codes work for 7 days
      const { data: used } = await db.from('admin_setup_code').delete().eq('hash', await sha256('vatavan-setup:' + text(b.code, 100))).gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).select('hash');
      if (!used?.length) return reply({ error: 'That setup code is not right. Check it, or ask for a new one.' }, 403);
      await db.from('admin_key').insert({ hash: await hashPassword(key) });
      return reply({ ok: true });
    }

    if (path === '/admin/offer') {
      // a voucher offer to one family's active admins (offer.ts). Every offer makes its own new code (owner, 12 Dec 2026):
      // one use, the chosen plan, percent (10 unless changed) and days; made only when sent, removed again if the email fails.
      if (limited('o' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(text(b.key, 200)))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      const slug = text(b.slug, 40), plan = b.plan === 'family' ? 'family' : 'lifetime';
      const percent = Math.round(Number(b.percent ?? VOUCHER_PERCENT)), days = Math.round(Number(b.days ?? 5));
      if (!(percent >= 1 && percent <= 99)) return reply({ error: 'Choose a discount between 1% and 99%.' }, 400);
      if (!(days >= 1 && days <= 60)) return reply({ error: 'Choose between 1 and 60 days.' }, 400);
      const { data: f } = await db.from('families').select('id, slug, family_name, admin_email, signup_id, shared, status').eq('slug', slug).maybeSingle();
      if (!f || ['deleted', 'cancelled'].includes(f.status)) return reply({ error: 'No open family with that address.' }, 404);
      // who: every active admin on the shared platform, else the admin who signed up
      let to: { email: string; first_name: string | null }[] = [];
      if (f.shared && SHARED.url && SHARED.key) {
        const r = await fetch(`${SHARED.url}/rest/v1/rpc/family_admin_contacts`, { method: 'POST', headers: { apikey: SHARED.key, ...(SHARED.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${SHARED.key}` }), 'content-type': 'application/json' },
          body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(20_000) });
        if (r.ok) to = await r.json();
      }
      if (!to.length && f.admin_email) {
        const { data: su } = await db.from('signups').select('name').eq('id', f.signup_id).maybeSingle();
        to = [{ email: f.admin_email, first_name: String(su?.name || '').trim().split(/\s+/)[0] || null }];
      }
      if (!to.length) return reply({ error: 'This family has no admin email to write to.' }, 409);
      const site = `https://${slug}.vatavan.com`;
      const mask = (e: string) => e.replace(/^(.).*(@.*)$/, '$1•••$2');
      const v: Voucher = { code: plan === 'lifetime' ? 'LIFE······' : 'FAM······', percent, plans: [plan], uses_left: 1, expires_at: endOfDayIn(days) };
      if (!b.send) {
        const m = voucherOffer(to[0].first_name, f.family_name, site, v);
        return reply({ to: to.map((x) => mask(x.email)), subject: m.subject, text: emailText(m.email), note: 'The code is made when you press Send.' });
      }
      let made = '';
      for (let i = 0; i < 5 && !made; i++) {
        const code = newCode(plan);
        const { error } = await db.from('vouchers').insert({ code, percent, plans: [plan], uses_left: 1, expires_at: v.expires_at, note: `offer to ${slug}` });
        if (!error) made = code;
      }
      if (!made) return reply({ error: 'Couldn’t make a new code. Try again.' }, 500);
      v.code = made;
      let sent = 0;
      try { for (const x of to) { const m = voucherOffer(x.first_name, f.family_name, site, v); await mail(x.email, m.subject, m.email); sent++; } }
      catch (e) { if (!sent) await db.from('vouchers').delete().eq('code', made); throw e; }
      await db.from('provision_events').insert({ family_id: f.id, status: f.status, message: `voucher ${made} (${percent}% ${plan}, ${days} days) offered by email to ${sent} admin(s)` });
      return reply({ ok: true, sent, code: made, expires_at: v.expires_at });
    }

    if (path === '/admin/note') {
      // a personal note to one sign-up, in the branded look (note.ts): Preview first, then Send. Records who, when and
      // the subject (signup_notes), never the message.
      if (limited('n' + ip, 20)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(text(b.key, 200)))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      const email = text(b.email, 200).toLowerCase(), subject = text(b.subject, NOTE_LIMITS.subject + 1).trim(), message = String(b.message ?? '').slice(0, NOTE_LIMITS.message + 1);
      if (!subject || subject.length > NOTE_LIMITS.subject) return reply({ error: `Write a subject (up to ${NOTE_LIMITS.subject} letters).` }, 400);
      if (!message.trim() || message.length > NOTE_LIMITS.message) return reply({ error: `Write a message (up to ${NOTE_LIMITS.message} letters).` }, 400);
      const { data: su } = await db.from('signups').select('id, name, email').ilike('email', email).maybeSingle();
      if (!su) return reply({ error: 'No sign-up with that email.' }, 404);
      const first = String(su.name || '').trim().split(/\s+/)[0] || null;
      const m = personalNote(first, subject, message, b.button !== false);
      if (!b.send) return reply({ to: su.email.replace(/^(.).*(@.*)$/, '$1•••$2'), subject: m.subject, text: emailText(m.email) });
      await mail(su.email, m.subject, m.email);
      const { error: logErr } = await db.from('signup_notes').insert({ signup_id: su.id, subject: m.subject });
      if (logErr) console.error('signup_notes', logErr.message);   // the email went; only the record failed
      return reply({ ok: true });
    }

    if (path === '/admin/delete-family') {
      // Vatavan's own admin deletes a family's website at once, with no closing email: typed address + the word DELETE.
      // Any renewal stops (no refund). The address stays taken; receipts stay for the accounts. Never a demo site.
      if (limited('d' + ip, 5)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(text(b.key, 200)))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      const slug = text(b.slug, 40);
      if (text(b.confirm, 40) !== slug || text(b.word, 10) !== 'DELETE') return reply({ error: 'Type the address and the word DELETE exactly.' }, 400);
      const { data: f } = await db.from('families').select('id, slug, shared, demo, status').eq('slug', slug).maybeSingle();
      if (!f) return reply({ error: 'No family with that address.' }, 404);
      if (f.demo) return reply({ error: 'Demo sites can’t be deleted here.' }, 409);
      if (!f.shared) return reply({ error: 'This website isn’t on the shared platform: close it with Build family sites (close_only).' }, 409);
      if (['deleted', 'cancelled'].includes(f.status)) return reply({ error: 'That website is already closed.' }, 409);
      const { data: live } = await db.from('subscriptions').select('id, provider_subscription_id').eq('family_id', f.id).eq('provider', 'razorpay').in('status', ['created', 'active', 'cancelling', 'past_due', 'paused']);
      for (const x of live || []) {
        if (RZP.id && x.provider_subscription_id) await rzp('POST', `/subscriptions/${x.provider_subscription_id}/cancel`, { cancel_at_cycle_end: 0 }).catch((e) => console.error('cancel', String(e)));
        await db.from('subscriptions').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', x.id);
      }
      if (!SHARED.url || !SHARED.key) return reply({ error: 'The shared platform isn’t connected' }, 503);
      const r = await fetch(`${SHARED.url}/rest/v1/rpc/close_family`, { method: 'POST', headers: { apikey: SHARED.key, ...(SHARED.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${SHARED.key}` }), 'content-type': 'application/json' },
        body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(60_000) });
      if (!r.ok) return reply({ error: `The shared platform answered ${r.status}. Nothing was deleted there; try again.` }, 502);
      const now = new Date().toISOString();
      await db.from('families').update({ status: 'deleted', close_reason: 'admin', deleted_at: now, updated_at: now }).eq('id', f.id);
      await db.from('provision_events').insert({ family_id: f.id, status: 'ready', message: 'deleted by Vatavan from #admin, no email' });
      return reply({ ok: true });
    }

    if (path === '/admin/ideas' || path === '/admin/idea') {
      // the ideas board (family migration 0084): members suggest inside their family sites; only Vatavan reads the private
      // wording here, rewrites it and publishes it (status considering/planned/done) for every family to see and vote on
      if (limited('a' + ip, 30)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(text(b.key, 200)))) return reply({ error: 'Please sign in again.', signin: true }, 401);
      const ideas = db.schema('public').from('ideas');
      if (path === '/admin/ideas') {
        const { data, error } = await ideas.select('id, created_at, category, title, body, status, public_title, public_body, reply, decided_at, votes, families(slug)')
          .order('created_at', { ascending: false }).limit(300);
        if (error) throw error;
        return reply({ ideas: (data || []).map(({ families, ...r }) => ({ ...r, slug: (families as { slug?: string } | null)?.slug || null })) });
      }
      const id = text(b.id, 40);
      if (!/^[0-9a-f-]{36}$/.test(id)) return reply({ error: 'Which idea?' }, 400);
      if (b.action === 'delete') {
        const { error } = await ideas.delete().eq('id', id);
        if (error) throw error;
        return reply({ ok: true });
      }
      const status = text(b.status, 20);
      if (!['new', 'considering', 'planned', 'done', 'declined'].includes(status)) return reply({ error: 'Choose a status.' }, 400);
      const pt = text(b.public_title, 120) || null, pb = String(b.public_body ?? '').trim().slice(0, 1000) || null, rp = String(b.reply ?? '').trim().slice(0, 1000) || null;
      if (!['new', 'declined'].includes(status) && (!pt || pt.length < 3)) return reply({ error: 'Write the title families will see before publishing.' }, 400);
      const { error } = await ideas.update({ status, public_title: pt, public_body: pb, reply: rp, decided_at: status === 'new' ? null : new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      return reply({ ok: true });
    }

    if (path === '/admin/stats') {
      const key = text(b.key, 200);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await adminSession(key))) {
        const { data: have } = await db.from('admin_key').select('id').maybeSingle();
        return reply(have ? { error: 'Please sign in again.', signin: true } : { error: 'No admin password yet.', claim: true }, 401);
      }
      const { data, error } = await db.rpc('stats');
      if (error) throw error;
      const { data: hosted } = await db.rpc('hosted_stats');
      // the shared platform: each family's size and photo space (counts only), its plan and Vatavan's income
      const { data: counts } = await db.schema('public').rpc('admin_family_counts');
      const { data: fams } = await db.from('families').select('id, slug, shared').eq('shared', true);
      const plans: Record<string, unknown> = {};
      for (const f of fams || []) plans[f.slug] = (await db.rpc('family_plan_of', { p_family: f.id })).data;
      const [{ data: subs }, { data: pays }] = await Promise.all([
        db.from('subscriptions').select('plan, status, amount, quantity').eq('provider', 'razorpay').in('status', ['active', 'cancelling', 'past_due']),
        db.from('payments').select('kind, amount').eq('status', 'paid')]);
      const yearly = (subs || []).reduce((n, x) => n + (Number(x.amount) || 0), 0);
      const once = (k: string) => (pays || []).filter((x) => x.kind === k).reduce((n, x) => n + (Number(x.amount) || 0), 0);
      // every family on the shared platform is marked as such (hosted_stats predates it), and the orders with their receipts
      const sharedSlugs = new Set((fams || []).map((f) => f.slug));
      const hs = hosted as { recent?: Record<string, unknown>[] } | null;
      if (hs?.recent) hs.recent = hs.recent.map((r) => ({ ...r, shared: !!r.shared || sharedSlugs.has(String(r.slug)) }));
      const { data: rc } = await db.from('receipts').select('number, paid_at, kind, description, amount, voucher, method, refunded_amount, emailed_at, provider_payment_id, family_id').order('paid_at', { ascending: false }).limit(200);
      const { data: fn } = await db.from('families').select('id, slug, family_name');
      const famOf = Object.fromEntries((fn || []).map((f) => [f.id, f]));
      const orders = (rc || []).map(({ family_id, ...r }) => ({ ...r, slug: famOf[family_id as string]?.slug || null, family_name: famOf[family_id as string]?.family_name || null }));
      const { count: ideasNew } = await db.schema('public').from('ideas').select('id', { count: 'exact', head: true }).eq('status', 'new');
      return reply({ ...data, hosted: hs || null, orders, ideas_new: ideasNew || 0, shared: { counts: counts || [], plans,
        money: { yearly, lifetime: once('lifetime'), support: once('support'), supporters: (pays || []).filter((x) => x.kind === 'support').length } } });
    }

    return reply({ error: 'Not found' }, 404);
  } catch (e) {
    console.error(path, e);
    return reply({ error: 'Something went wrong on our side. Please try again.' }, 500);
  }
});
