#!/usr/bin/env node
// Vatavan's build job for hosted family sites (.github/workflows/provision.yml).
//
//   node scripts/hosted-job.mjs claim   → asks the project backend for the next family to build. If there is one:
//                                         hides the family's name and admin email from the (public) log, writes
//                                         site.config.json for it, and hands VATAVAN_SLUG / VATAVAN_ADMIN_EMAIL to the
//                                         next step. Prints found=true|false for the workflow.
//   node scripts/hosted-job.mjs close   → closes sites nobody paid for after the trial: warns admins whose trial just
//                                         ended, then for one site whose grace has ended: has its own helper copy the
//                                         records out, has the backend email them to the admin, deletes the site.
//                                         Prints only addresses and counts (families' records never pass through here).
//   node scripts/hosted-job.mjs failed  → tells the backend the build stopped, so the family's page and the admin
//                                         dashboard show it (the family sees only "we hit a snag").
//
// Needs: VATAVAN_FUNCTION_URL, PROVISION_TOKEN. Never commits anything: site.config.json stays in the runner.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const env = process.env;
// the build job proves itself with GitHub's identity token (or PROVISION_TOKEN if set), so no password is listed here
export const FAMILY_CONFIG = process.env.RUNNER_TEMP ? `${process.env.RUNNER_TEMP}/family.config.json` : 'family.config.json';
export const NEEDS = ['SUPABASE_ACCESS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'RESEND_API_KEY', 'REMINDER_EMAIL'];
const fn = env.VATAVAN_FUNCTION_URL || 'https://vxnzwoymzieyroduonnn.supabase.co/functions/v1/vatavan';
const out = (k, v) => { if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`); console.log(`${k}=${v}`); };
const setEnv = (k, v) => { if (env.GITHUB_ENV) appendFileSync(env.GITHUB_ENV, `${k}=${v}\n`); };
const mask = (v) => { if (v && env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${v}`); };
const post = (path, body, bearer) => fetch(fn + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer || ''}` },
  body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
/** GitHub's identity token for this run (needs `permissions: id-token: write`), or PROVISION_TOKEN if set */
async function identity() {
  if (env.PROVISION_TOKEN) return env.PROVISION_TOKEN;
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL) return '';
  const r = await fetch(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=vatavan-provision`, { headers: { authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
  return r.ok ? (await r.json()).value || '' : '';
}

/** site.config.json for one family, from the repository's template: their name and traditions; addresses come from setup.mjs */
/** The name under the phone's home-screen icon: at most 30 letters (owner, 12 Dec 2026; the phone may still shorten it under the icon) (a longer family name is shortened, never refused). */
export function shortName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ') || 'Family';
  if ([...n].length <= 30) return n;
  const first = n.split(' ')[0];
  if ([...first].length <= 30 && [...first].length >= 3) return first;
  return [...n].slice(0, 29).join('').trimEnd() + '…';
}
export function familyConfig(base, f) {
  const first = String(f.admin_name || '').trim().split(/\s+/)[0] || 'Family Admin';
  return { ...base, familyName: f.family_name, appName: shortName(f.family_name), community: f.community || 'english',
    familyStoryHint: 'Our family began with…', admin: { ...(base.admin || {}), name: f.admin_name || 'Family Admin', shortName: first, phone: '', whatsapp: '' },
    supabaseProjectUrl: 'https://YOUR-PROJECT.supabase.co', supabasePublishableKey: '', googleClientId: '', vapidPublicKey: '', emailSignIn: true };
}

async function claim() {
  // don't take a family off the queue unless this run can actually build it
  const missing = NEEDS.filter((k) => !env[k]);
  if (missing.length) { console.log(`Not building yet: these secrets aren't set: ${missing.join(', ')}. Families stay in the queue.`); return out('found', 'false'); }
  const who = await identity();
  if (!who) { console.log('No identity for this run (id-token permission or PROVISION_TOKEN): nothing to do.'); return out('found', 'false'); }
  mask(who);
  const r = await post('/provision/next', {}, who);
  if (!r.ok) throw new Error(`The backend answered ${r.status} when asked for the next family.`);
  const { family: f, run_token: runToken } = await r.json();
  if (!f) { console.log('No family is waiting.'); return out('found', 'false'); }
  for (const v of [f.admin_email, f.admin_name, f.family_name, ...String(f.admin_name || '').split(/\s+/)]) if (v && v.length > 2) mask(v);
  // the family's settings wait beside the repo until the code has been tested on the sample settings (provision.yml)
  writeFileSync(FAMILY_CONFIG, JSON.stringify(familyConfig(JSON.parse(readFileSync('site.config.json', 'utf8')), f), null, 2) + '\n');
  setEnv('VATAVAN_SLUG', f.slug);
  setEnv('VATAVAN_ADMIN_EMAIL', f.admin_email);
  setEnv('VATAVAN_BUILD_NAME', f.build_name || `vatavan-${f.slug}`);   // kept when Vatavan changes a family's address
  setEnv('VATAVAN_OLD_SLUGS', (f.old_slugs || []).join(','));
  mask(runToken); setEnv('VATAVAN_PROGRESS_TOKEN', runToken || '');   // this run's pass for reporting progress
  console.log(`Building ${f.slug}.`);
  out('found', 'true');
}

async function failed() {
  if (!env.VATAVAN_SLUG) return;
  await post('/progress', { slug: env.VATAVAN_SLUG, status: 'failed', message: 'The build stopped. See the "Build family sites" run in GitHub Actions.' }, env.VATAVAN_PROGRESS_TOKEN).catch(() => {});
}

async function close() {
  const missing = NEEDS.filter((k) => !env[k]);
  if (missing.length) { console.log(`Not closing anything: these secrets aren't set: ${missing.join(', ')}.`); return; }
  const who = await identity();
  if (!who) { console.log('No identity for this run: nothing to do.'); return; }
  mask(who);
  const call = async (path, body = {}, timeout = 120_000) => {
    const r = await fetch(fn + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${who}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${path}: ${r.status} ${j.error || ''}`);
    return j;
  };
  await call('/closing/expire').then((j) => j.removed && console.log(`Removed ${j.removed} expired download(s).`));
  await call('/nudge/run').then((j) => (j.sites || j.signups) && console.log(`Getting-started emails: ${j.sites || 0} website(s), ${j.signups || 0} sign-up(s).`)).catch((e) => console.log(`Getting-started emails skipped: ${String(e.message).slice(0, 80)}`));
  const next = await call('/closing/next');
  if (next.test_only) console.log('Payments are closed: only test families are warned or closed.');
  if (next.warned) console.log(`Told ${next.warned} family admin(s) that their trial has ended.`);
  const f = next.family;
  if (!f) { console.log('No site to close.'); return; }
  console.log(`Closing ${f.slug}.vatavan.com (${f.reason === 'admin' ? 'the admin asked to delete it' : 'no plan by the end of the trial'}).`);
  if (!f.exported) {
    for (let i = 0; i < 400; i++) {
      const j = await call('/closing/export', { slug: f.slug });
      console.log(`  copied ${j.next ?? '?'} of ${j.total ?? '?'} photographs`);
      if (j.done) break;
      if (i === 399) throw new Error('The copy didn\'t finish; it carries on next run.');
    }
  }
  if (!f.mailed) {
    for (let i = 0; i < 200; i++) {
      const j = await call('/closing/mail', { slug: f.slug });
      console.log(`  emailed the admin part ${j.sent ?? '?'} of ${j.total ?? '?'} of the records`);
      if (j.done) break;
      if (i === 199) throw new Error('The emails didn\'t finish; they carry on next run.');
    }
  }
  if (f.shared) console.log('  on the shared platform: the backend removes the family there (nothing of its own to delete)');
  else {
    const { closeSite } = await import('./setup.mjs');
    const io = { env: { ...env, VATAVAN_DOMAIN: env.VATAVAN_DOMAIN || 'vatavan.com' }, fetch: (...a) => fetch(...a), log: (l) => console.log('  ' + l) };
    await closeSite(io, { slug: f.slug, buildName: f.build_name, oldSlugs: f.old_slugs || [] });
  }
  await call('/closing/done', { slug: f.slug });
  console.log(`Closed ${f.slug}.vatavan.com.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2];
  (cmd === 'claim' ? claim() : cmd === 'failed' ? failed() : cmd === 'close' ? close() : Promise.reject(new Error('Use: claim | close | failed')))
    .catch((e) => { console.error(e.message || e); process.exit(1); });
}
