// Vatavan project site API: sign-ups, setup progress, daily page counts, admin numbers.
// Public endpoints check their own input; no family data is ever accepted here.
// Reached from India through the Cloudflare helper (api/ in the repo), since supabase.co is blocked by some providers.
// Deployed to the `vatavan` Supabase project with verify_jwt = false (it checks its own input and the admin password).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';
import { planInfo, isPlan, modeOf, checkoutSignatureOk, webhookSignatureOk, startAt, statusFromEvent, FOUNDING_PLACES, type PlanId } from './billing.ts';

// localhost only when the function is run for development (DEV_ORIGINS=1), never in production
const ORIGINS = ['https://vatavan.com', 'https://www.vatavan.com', ...(Deno.env.get('DEV_ORIGINS') ? ['http://localhost:4179', 'http://localhost:5173'] : [])];
const STEPS = ['sheet_checked', 'settings_saved', 'seed_made', 'accounts_started', 'accounts_done', 'oneclick_chosen', 'byhand_chosen'];
const PAGES = ['home', 'signup', 'start', 'ready', 'privacy', 'terms', 'notfound', 'sheet', 'settings', 'database', 'accounts'];
const SIZES = ['small', 'medium', 'large', 'clan', 'bigger'];   // living people, one choice per plan (project 0013); older sign-ups kept under-50 / 50-200 / 200-plus
// hosted edition (docs/HOSTED.md): family addresses, the same rules as scripts/setup.mjs checkSlug()
const SLUG = /^[a-z](?:[a-z0-9]|-(?!-)){1,28}[a-z0-9]$/;
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'mail', 'email', 'smtp', 'support', 'help', 'status', 'blog', 'docs',
  'vatavan', 'privacy', 'legal', 'terms', 'billing', 'pay', 'login', 'signin', 'signup', 'account', 'accounts', 'ops', 'test', 'demo', 'dev', 'staging']);
const slugProblem = (s: string) => !SLUG.test(s) ? 'Use 3–30 small letters, numbers or hyphens, starting with a letter.' : (RESERVED.has(s) || s.endsWith('-api')) ? 'That address is kept for Vatavan itself.' : null;
// the declaration the admin ticks (docs/legal/declaration.md); bump the version when the wording changes
const DECLARATION_VERSION = '0.1-draft';
const DECLARATION_KEYS = ['own_family', 'relatives_only', 'children', 'keep_signin_safe', 'accept_terms'];
const CONSENT = 'I agree that Vatavan keeps these details to build and run my family’s website and to contact me about it. I can delete them any time.';

const secret = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return undefined; } })();
const db = createClient(Deno.env.get('SUPABASE_URL')!, secret || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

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
// a 6-digit code by email proves the sign-up's address before we build anything in its name (Resend, mail.vatavan.com)
async function sendCode(email: string, name: string, code: string) {
  const key = Deno.env.get('RESEND_KEY');
  if (!key) throw new Error('no mail key');
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#2b1d14"><p>Hello ${name.replace(/[<>&"]/g, '')},</p>
<p>Your Vatavan code is</p><p style="font-size:32px;letter-spacing:6px;font-weight:700;color:#b5451b">${code}</p>
<p>Type it on vatavan.com to confirm your email. It works for 15 minutes. If you didn't ask for it, you can ignore this email.</p><p>Vatavan · hello@vatavan.com</p></div>`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('MAIL_FROM') || 'Vatavan <hello@mail.vatavan.com>', to: [email], reply_to: 'hello@vatavan.com',
      subject: `${code} is your Vatavan code`, html, text: `Your Vatavan code is ${code}. It works for 15 minutes. If you didn't ask for it, ignore this email.` }),
    signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error('mail ' + r.status);
}
const DAILY_SITES = Number(Deno.env.get('DAILY_SITES') || 20);
/** Start the build job now (GitHub workflow_dispatch), when a token for it is set; otherwise its 5-minute timer runs it. */
async function wakeBuilder() {
  const token = Deno.env.get('GITHUB_DISPATCH_TOKEN');
  if (!token) return;
  await fetch('https://api.github.com/repos/vatavan/vatavan/actions/workflows/provision.yml/dispatches', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'vatavan' },
    body: JSON.stringify({ ref: 'main' }), signal: AbortSignal.timeout(5000) }).catch(() => {});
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
async function standingKey(slug: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('vatavan-standing:' + (Deno.env.get('SIGNUP_KEY') || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(slug)));
}
async function runTokenOk(token: string, slug: string) {
  const [tag, s, exp] = token.split('.');
  if (tag !== 'run' || s !== slug || !(Number(exp) > Date.now()) || !Deno.env.get('SIGNUP_KEY')) return false;
  return await sha256(token) === await sha256(await runToken(slug, Number(exp)));
}

// ---- payments (Razorpay): keys are Edge Function secrets; nothing here works until they are set ----
const RZP = { id: Deno.env.get('RAZORPAY_KEY_ID') || '', secret: Deno.env.get('RAZORPAY_KEY_SECRET') || '', hook: Deno.env.get('RAZORPAY_WEBHOOK_SECRET') || '' };
async function rzp(method: string, path: string, body?: unknown) {
  const r = await fetch('https://api.razorpay.com/v1' + path, { method, headers: { authorization: 'Basic ' + btoa(`${RZP.id}:${RZP.secret}`), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Razorpay: ' + (j?.error?.description || r.status));
  return j;
}
/** Razorpay's plan id for this key mode and amount; made the first time it's needed. */
async function planId(plan: PlanId) {
  const mode = modeOf(RZP.id), p = planInfo(plan);
  const { data } = await db.from('billing_plans').select('provider_plan_id').eq('mode', mode).eq('plan', plan).eq('amount', p.amount).maybeSingle();
  if (data) return data.provider_plan_id as string;
  const made = await rzp('POST', '/plans', { period: p.period, interval: 1, item: { name: p.name, amount: p.amount, currency: 'INR' } });
  await db.from('billing_plans').insert({ mode, plan, amount: p.amount, provider_plan_id: made.id });
  return made.id as string;
}
/** The family this browser asked for (by its sign-up token), with the sign-up's name and email. */
async function familyOf(token: unknown) {
  if (!uuid(token)) return null;
  const { data: f } = await db.from('families').select('id, slug, family_name, status').eq('signup_id', token).not('status', 'in', '(cancelled,deleted)').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!f) return null;
  const { data: su } = await db.from('signups').select('name, email').eq('id', token).maybeSingle();
  return { ...f, name: su?.name || '', email: su?.email || '' };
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
  const OWN_PROOF = ['/billing/webhook', '/progress', '/provision/next', '/provision/standing-key', '/signup/verified'];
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
    const ent = (ev.payload?.subscription?.entity || {}) as { id?: string; status?: string; current_end?: number };
    const eventId = req.headers.get('x-razorpay-event-id') || `${ev.event}:${ent.id}:${ent.current_end || ''}:${ent.status || ''}`;
    const { error: seen } = await db.from('billing_events').insert({ id: eventId.slice(0, 200), event: String(ev.event || '').slice(0, 60), provider_subscription_id: ent.id || null });
    if (seen?.code === '23505') return reply({ ok: true, duplicate: true });
    const change = statusFromEvent(String(ev.event || ''), ent);
    if (change && ent.id) {
      const patch: Record<string, unknown> = { status: change.status, updated_at: new Date().toISOString() };
      if (change.current_period_end !== undefined && change.current_period_end !== null) patch.current_period_end = change.current_period_end;
      // a cancellation asked for at the end of the paid period stays "cancelling" until Razorpay says it has ended
      await db.from('subscriptions').update(patch).eq('provider_subscription_id', ent.id);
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

    if (path === '/forget') {
      if (!uuid(b.token)) return reply({ error: 'Nothing to delete on this computer.' }, 400);
      await db.from('signups').delete().eq('id', b.token);
      return reply({ ok: true });
    }

    if (path === '/address') {
      // is this family address free? (no names or emails given back)
      if (limited('d' + ip, 30)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const slug = text(b.slug, 40).toLowerCase();
      const problem = slugProblem(slug);
      if (problem) return reply({ available: false, problem });
      const { count } = await db.from('families').select('id', { count: 'exact', head: true }).or(`slug.eq.${slug},old_slugs.cs.{${slug}}`).neq('status', 'deleted');
      return reply({ available: !count, problem: count ? 'Another family has that address. Try adding your town or a word, like sharma-jaipur.' : null });
    }

    if (path === '/family/start') {
      // the signed-up admin chooses the address and accepts the declaration; payment comes next
      if (!uuid(b.token)) return reply({ error: 'Please sign up first.' }, 400);
      if (limited('f' + ip, 5)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      const slug = text(b.slug, 40).toLowerCase(), problem = slugProblem(slug);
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

    if (path === '/billing/subscribe') {
      // choose a plan: makes a Razorpay subscription that starts charging when the trial ends; Checkout opens in the browser
      if (limited('b' + ip, 10)) return reply({ error: 'Too many tries. Please wait a minute.' }, 429);
      if (!RZP.id || !RZP.secret) return reply({ ready: false, message: 'Payments open in a few days. Your website keeps working, and we’ll email you before your trial ends.' });
      const plan = b.plan;
      if (!isPlan(plan)) return reply({ error: 'Choose a plan: Small, Medium, Large or Clan, yearly or monthly.' }, 400);
      const fam = await familyOf(b.token);
      if (!fam) return reply({ error: 'We couldn’t find your family’s website from this computer. Sign in on vatavan.com with the email you signed up with.' }, 400);
      const { data: subs } = await db.from('subscriptions').select('id, plan, status, provider, provider_subscription_id, trial_ends_at, created_at').eq('family_id', fam.id).order('created_at', { ascending: false });
      if ((subs || []).some((x) => x.provider === 'razorpay' && ['active', 'cancelling', 'past_due'].includes(x.status))) return reply({ already: true });
      // founding prices are for the first families only (each still has its own database)
      const { data: paid } = await db.from('subscriptions').select('family_id').eq('provider', 'razorpay').in('status', ['active', 'cancelling', 'past_due']);
      if (new Set((paid || []).map((x) => x.family_id)).size >= FOUNDING_PLACES)
        return reply({ full: true, message: `All ${FOUNDING_PLACES} founding places are taken. Write to hello@vatavan.com and we’ll keep your website open while we open more.` });
      const trialEnds = (subs || []).map((x) => x.trial_ends_at).filter(Boolean).sort()[0] || null;
      const open = (subs || []).find((x) => x.provider === 'razorpay' && x.status === 'created' && x.plan === plan && Date.now() - new Date(x.created_at).getTime() < 86_400_000);
      let subId = open?.provider_subscription_id as string | undefined;
      if (!subId) {
        const st = startAt(trialEnds);
        const made = await rzp('POST', '/subscriptions', { plan_id: await planId(plan), total_count: planInfo(plan).total, quantity: 1, customer_notify: 1,
          ...(st ? { start_at: st } : {}), notes: { family: fam.slug } });
        subId = made.id;
        await db.from('subscriptions').insert({ family_id: fam.id, provider: 'razorpay', provider_subscription_id: subId, plan, status: 'created', trial_ends_at: trialEnds });
      }
      return reply({ ready: true, key_id: RZP.id, subscription_id: subId, name: fam.name, email: fam.email, family_name: fam.family_name, label: planInfo(plan).label, starts_at: trialEnds });
    }

    if (path === '/billing/confirm') {
      // Checkout's signed answer once the family has set up the payment (the webhook confirms it too)
      const fam = await familyOf(b.token);
      const subId = text(b.razorpay_subscription_id, 60), payId = text(b.razorpay_payment_id, 60);
      if (!fam || !RZP.secret || !(await checkoutSignatureOk(payId, subId, text(b.razorpay_signature, 200), RZP.secret))) return reply({ error: 'We couldn’t confirm that payment. If money left your account, write to hello@vatavan.com and we’ll sort it out.' }, 400);
      const { data } = await db.from('subscriptions').update({ status: 'active', updated_at: new Date().toISOString() }).eq('provider_subscription_id', subId).eq('family_id', fam.id).in('status', ['created', 'past_due']).select('id');
      return reply({ ok: !!data?.length });
    }

    if (path === '/billing/cancel') {
      // stop renewing: the site keeps working until the end of what's paid for
      const fam = await familyOf(b.token);
      if (!fam || !RZP.id) return reply({ error: 'We couldn’t find a plan to cancel from this computer.' }, 400);
      const { data: s } = await db.from('subscriptions').select('id, provider_subscription_id, current_period_end').eq('family_id', fam.id).eq('provider', 'razorpay').in('status', ['active', 'past_due']).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!s) return reply({ error: 'There’s no plan to cancel.' }, 400);
      await rzp('POST', `/subscriptions/${s.provider_subscription_id}/cancel`, { cancel_at_cycle_end: s.current_period_end ? 1 : 0 });
      await db.from('subscriptions').update({ status: s.current_period_end ? 'cancelling' : 'cancelled', updated_at: new Date().toISOString() }).eq('id', s.id);
      return reply({ ok: true });
    }

    if (path === '/family/standing') {
      // a family site's own helper asks (server to server) with that site's key: trial / active / grace / paused, nothing else
      const slug = text(b.slug, 40).toLowerCase();
      if (slugProblem(slug) || limited('s' + ip, 120) || !Deno.env.get('SIGNUP_KEY')) return reply({ state: null }, 400);
      if (!(await same(req.headers.get('x-standing-key') || '', await standingKey(slug)))) return reply({ state: null }, 403);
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

    if (path === '/admin/requeue') {
      const key = text(b.key, 200);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await passwordOk(key))) return reply({ error: 'That password is not right.' }, 401);
      const { data } = await db.rpc('requeue_family', { p_slug: text(b.slug, 40) });
      if (data) await wakeBuilder();
      return reply({ ok: !!data });
    }

    if (path === '/admin/community') {
      // the family's traditions, chosen by Vatavan when the sign-up didn't say; the site is rebuilt with them
      const key = text(b.key, 200), community = text(b.community, 30);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!(await passwordOk(key))) return reply({ error: 'That password is not right.' }, 401);
      if (!/^[a-z_]{2,30}$/.test(community)) return reply({ error: 'Choose a tradition.' }, 400);
      const { data, error } = await db.rpc('family_set_community', { p_slug: text(b.slug, 40), p_community: community });
      if (error) throw error;
      if (data) await wakeBuilder();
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

    if (path === '/admin/stats') {
      const key = text(b.key, 200);
      if (limited('a' + ip, 10)) return reply({ error: 'Too many tries. Wait a minute.' }, 429);
      const ok = await passwordOk(key);
      if (ok === null) return reply({ error: 'No admin password yet.', claim: true }, 401);
      if (!ok) return reply({ error: 'That password is not right.' }, 401);
      const { data, error } = await db.rpc('stats');
      if (error) throw error;
      const { data: hosted } = await db.rpc('hosted_stats');
      return reply({ ...data, hosted: hosted || null });
    }

    return reply({ error: 'Not found' }, 404);
  } catch (e) {
    console.error(path, e);
    return reply({ error: 'Something went wrong on our side. Please try again.' }, 500);
  }
});
