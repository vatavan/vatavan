#!/usr/bin/env node
// One-time and repeatable setup of the SHARED family platform (docs/SHARED-DB.md): one Supabase project for every
// family, one Worker (reminders/wrangler.shared.toml) serving <slug>.vatavan.com, photos in R2. Safe to run again.
// Runs in GitHub Actions (Set up the shared platform) with repository secrets; prints no secrets.
//   SHARED_REF                 the shared Supabase project (e.g. vxnzwoymzieyroduonnn)
//   SUPABASE_ACCESS_TOKEN, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, RESEND_API_KEY (full-access build key)
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, createHmac } from 'node:crypto';
import { migrationsFrom } from './setup.mjs';

const env = process.env;
const REF = env.SHARED_REF, DOMAIN = env.VATAVAN_DOMAIN || 'vatavan.com', MAIL = env.VATAVAN_MAIL_DOMAIN || `mail.${DOMAIN}`;
const need = ['SHARED_REF', 'SUPABASE_ACCESS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'RESEND_API_KEY'].filter((k) => !env[k]);
if (need.length) { console.error('Missing: ' + need.join(', ')); process.exit(1); }
const mask = (v) => { if (v && env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${v}`); return v; };
const ok = (s) => console.log('✓ ' + s);

async function api(base, token, method, path, body, { unwrap = false, quiet404 = false } = {}) {
  const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'vatavan-shared-setup' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (quiet404 && r.status === 404) return null;
  if (!r.ok || (unwrap && data?.success === false)) throw new Error(`${base.split('/')[2]} ${method} ${path.split('?')[0]}: ${r.status} ${JSON.stringify(data?.errors || data?.message || data).slice(0, 300)}`);
  return unwrap ? data?.result : data;
}
const sb = (m, p, b) => api('https://api.supabase.com', env.SUPABASE_ACCESS_TOKEN, m, p, b);
const cf = (m, p, b, o) => api('https://api.cloudflare.com/client/v4', env.CLOUDFLARE_API_TOKEN, m, p, b, { unwrap: true, ...o });
const rs = (m, p, b) => api('https://api.resend.com', env.RESEND_API_KEY, m, p, b);
const sql = (query) => sb('POST', `/v1/projects/${REF}/database/query`, { query });

// ---- 1 · the database: every migration not yet applied ------------------------------------------------------
await sql(`create table if not exists public._migrations (name text primary key, at timestamptz not null default now());
  alter table public._migrations enable row level security; revoke all on public._migrations from anon, authenticated;`);
const applied = new Set((await sql('select name from public._migrations')).map((r) => r.name));
const setupSql = readFileSync('supabase/setup.sql', 'utf8');
let n = 0;
for (const [name, body] of migrationsFrom(setupSql, '0000')) {
  if (applied.has(name)) continue;
  await sql(`${body}\ninsert into public._migrations(name) values ('${name}') on conflict do nothing;`);
  n++;
}
// the placeholder family a fresh database starts with (0059) is not a real family
await sql(`delete from public.families f where slug = 'family' and not exists (select 1 from public.members m where m.family_id = f.id) and not exists (select 1 from public.persons p where p.family_id = f.id)`);
// the guard table added by this script is global (no family)
ok(`Database: ${n} migration(s) applied`);

// ---- 2 · keys -----------------------------------------------------------------------------------------------
let keys = (await sb('GET', `/v1/projects/${REF}/api-keys?reveal=true`)) || [];
for (const type of ['publishable', 'secret']) if (!keys.some((k) => k.type === type)) await sb('POST', `/v1/projects/${REF}/api-keys?reveal=true`, { type, name: 'default' });
keys = (await sb('GET', `/v1/projects/${REF}/api-keys?reveal=true`)) || [];
const publishable = keys.find((k) => k.type === 'publishable')?.api_key, secret = mask(keys.find((k) => k.type === 'secret')?.api_key);
if (!publishable || !secret) throw new Error('No API keys');
ok('API keys ready');

// ---- 3 · Cloudflare: R2 bucket, wildcard name, Worker ---------------------------------------------------------
const acct = env.CLOUDFLARE_ACCOUNT_ID;
const BUCKET = 'vatavan-family-photos';
let r2 = true;
try {
  const buckets = await cf('GET', `/accounts/${acct}/r2/buckets`);
  if (!(buckets?.buckets || []).some((b) => b.name === BUCKET)) await cf('POST', `/accounts/${acct}/r2/buckets`, { name: BUCKET, locationHint: 'apac' });
  ok(`Photo storage: ${BUCKET}`);
} catch (e) {
  r2 = false;   // deploy without photos for now; add "Workers R2 Storage: Edit" to the Cloudflare token and run again
  console.log(`::warning::Photo storage (R2) not set up: ${String(e.message).slice(0, 160)}. Give the Cloudflare token "Workers R2 Storage: Edit" and run this again.`);
}
const zones = await cf('GET', `/zones?name=${DOMAIN}`);
const zone = zones?.[0]?.id; if (!zone) throw new Error('No Cloudflare zone for ' + DOMAIN);
const recs = await cf('GET', `/zones/${zone}/dns_records?name=*.${DOMAIN}`);
if (!recs?.length) await cf('POST', `/zones/${zone}/dns_records`, { type: 'AAAA', name: `*.${DOMAIN}`, content: '100::', proxied: true, comment: 'every family address → the shared Worker' });
ok(`*.${DOMAIN} points at the shared Worker`);

// sending: a send-only key for the shared Worker (family emails from ${MAIL})
const domains = (await rs('GET', '/domains'))?.data || [];
const mailDomain = domains.find((d) => d.name === MAIL);
if (!mailDomain) throw new Error(`Resend has no ${MAIL}`);
// a new sending key replaces the old ones (Resend shows a key only once, so the Worker's copy is the only one)
const oldKeys = ((await rs('GET', '/api-keys'))?.data || []).filter((k) => /^vatavan-families-/.test(k.name));
const sendKey = mask((await rs('POST', '/api-keys', { name: `vatavan-families-${new Date().toISOString().slice(0, 10)}`, permission: 'sending_access', domain_id: mailDomain.id })).token);
ok('Email sending key made');

// the send-email hook (sign-in emails as each family) and auth settings
const hookSecret = mask('v1,whsec_' + randomBytes(32).toString('base64'));
await sb('PATCH', `/v1/projects/${REF}/config/auth`, {
  site_url: `https://${DOMAIN}`, uri_allow_list: `https://*.${DOMAIN}/**`,
  hook_send_email_enabled: true, hook_send_email_uri: `https://hooks.${DOMAIN}/hooks/send-email`, hook_send_email_secrets: hookSecret,
  external_email_enabled: true, mailer_otp_exp: 3600, rate_limit_email_sent: 200, password_min_length: 32,
});
ok('Sign-in settings and the send-email hook');

// VAPID keys for phone notifications: made once, the public half kept in shared.config.json
const shared = JSON.parse(readFileSync('shared.config.json', 'utf8'));
let vapidPrivate = null;
if (!shared.vapidPublicKey) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }), priv = privateKey.export({ format: 'jwk' });
  shared.vapidPublicKey = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]).toString('base64url');
  vapidPrivate = mask(priv.d);
}
shared.supabasePublishableKey = publishable;
shared.supabaseRef = REF;
writeFileSync('shared.config.json', JSON.stringify(shared, null, 2) + '\n');
const brokerKey = String(await fetch(`https://api.${DOMAIN}/oauth/broker-key`).then((r) => r.ok ? r.json() : {}).then((j) => j?.x || '').catch(() => ''));
if (!/^[A-Za-z0-9_-]{20,}$/.test(brokerKey)) console.log('::warning::Could not read the shared sign-in key; Google/Microsoft/Yahoo sign-in will wait for the next run.');

// ---- 4 · build the one website, deploy the Worker -------------------------------------------------------------
execFileSync('npx', ['vitest', 'run'], { cwd: 'web', stdio: 'inherit' });   // the website's own tests, on the example settings
const site = JSON.parse(readFileSync('site.config.json', 'utf8'));
writeFileSync('site.config.json', JSON.stringify({ ...site, familyName: 'Family', appName: 'Family', siteUrl: `https://family.${DOMAIN}`, apiUrl: `https://family.${DOMAIN}/api`,
  otherSiteUrls: [], emailFrom: `family@${MAIL}`, privacyEmail: `privacy@${DOMAIN}`, supabasePublishableKey: publishable, googleClientId: '', vapidPublicKey: shared.vapidPublicKey,
  community: 'english', emailSignIn: true }, null, 2));
execFileSync('npx', ['vite', 'build'], { cwd: 'web', stdio: 'inherit', env: { ...env, VATAVAN_SHARED: '1', VITE_SIGNIN_PROVIDERS: 'google,azure,custom:yahoo' } });
writeFileSync('site.config.json', JSON.stringify(site, null, 2) + '\n');   // never commit the shared build's settings over the example
let toml = readFileSync('reminders/wrangler.shared.toml', 'utf8')
  .replace(/^SUPABASE_URL = ".*"$/m, `SUPABASE_URL = "https://${REF}.supabase.co"`)
  .replace(/^VAPID_PUBLIC = ".*"$/m, `VAPID_PUBLIC = "${shared.vapidPublicKey}"`)
  .replace(/^BROKER_PUBLIC_KEY = ".*"$/m, `BROKER_PUBLIC_KEY = "${/^[A-Za-z0-9_-]+$/.test(brokerKey) ? brokerKey : ''}"`);
writeFileSync('reminders/wrangler.shared.toml', toml);
// without R2 yet: deploy from a copy that leaves the photo binding out (the committed file keeps it)
const deployToml = r2 ? 'wrangler.shared.toml' : 'wrangler.shared.nophotos.toml';
if (!r2) writeFileSync('reminders/wrangler.shared.nophotos.toml', toml.replace(/\n# photo files[\s\S]*?bucket_name = "[^"]+"\n/, '\n'));
const wenv = { ...env, CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: acct };
execFileSync('npx', ['wrangler', 'deploy', '-c', deployToml], { cwd: 'reminders', stdio: 'inherit', env: wenv });
// a fresh root for the per-family plan-status keys, given to both sides in this run (Worker + project function)
const standingRoot = mask(env.STANDING_ROOT || randomBytes(32).toString('base64url'));
const secrets = { SUPABASE_SERVICE_KEY: secret, RESEND_API_KEY: sendKey, SEND_EMAIL_HOOK_SECRET: hookSecret, ...(vapidPrivate ? { VAPID_PRIVATE: vapidPrivate } : {}),
  STANDING_ROOT: standingRoot };
writeFileSync('/tmp/shared-secrets.json', JSON.stringify(secrets));
execFileSync('npx', ['wrangler', 'secret', 'bulk', '/tmp/shared-secrets.json', '-c', deployToml], { cwd: 'reminders', stdio: 'inherit', env: wenv });
writeFileSync('/tmp/shared-secrets.json', '{}');
for (const k of oldKeys) await rs('DELETE', `/api-keys/${k.id}`).catch(() => {});   // the Worker now has the new one
ok('Website and Worker deployed');
// the project backend makes new families here and asks the shared Worker for exports: keep its secrets in step
const PROJECT_REF = env.PROJECT_REF || 'hpabuhhqdguxyfjwoxik';
await sb('POST', `/v1/projects/${PROJECT_REF}/secrets`, [
  { name: 'SHARED_SUPABASE_URL', value: `https://${REF}.supabase.co` }, { name: 'SHARED_SERVICE_KEY', value: secret },
  { name: 'SHARED_STANDING_ROOT', value: standingRoot }]);
ok('Vatavan.com can now make families on the shared platform');

// ---- 5 · 0047: only our Worker may call the data API -----------------------------------------------------------
const proof = createHmac('sha256', secret).update('fam-proxy-v1').digest('hex');
await sql(`select public.proxy_token_set('${createHash('sha256').update(proof).digest('hex')}')`);
await sql(`alter role authenticator set pgrst.db_pre_request = 'private.check_request'; notify pgrst, 'reload config'`);
ok('Direct database calls refused (only the Worker may call)');
