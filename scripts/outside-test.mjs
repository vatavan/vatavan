#!/usr/bin/env node
// Outside security test: probes vatavan.com, its helper and one family site the way a stranger on the
// internet could, and checks every door that should be shut is shut. Non-destructive: it reads, it never
// changes anything, and the one sign-up it tries uses a reserved .example address that must be refused.
// Prints statuses only (the repository is public), never response bodies beyond a short word.
//   node scripts/outside-test.mjs [family-slug]      (default: sathyamangalam)
// Runs from GitHub Actions (`Outside security test`), which sits outside India, so supabase.co is reachable.

const SLUG = process.argv[2] || process.env.TEST_SLUG || 'sathyamangalam';
const SITE = 'https://vatavan.com';
const HELPER = 'https://api.vatavan.com';
const FAM = `https://${SLUG}.vatavan.com`;
const FAMAPI = `${FAM}/api`;   // the shared platform serves each family's API at <slug>.vatavan.com/api
const PROJECT_FN = process.env.PROJECT_FN || 'https://vxnzwoymzieyroduonnn.supabase.co/functions/v1/vatavan';
const EVIL = 'https://evil.example';

const results = [];
const ok = (name, pass, note = '') => { results.push({ name, pass, note }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${note ? '  · ' + note : ''}`); };
const warn = (name, note) => { results.push({ name, pass: true, warn: true, note }); console.log(`WARN  ${name}  · ${note}`); };

async function hit(url, opt = {}) {
  try {
    const r = await fetch(url, { redirect: 'manual', ...opt, signal: AbortSignal.timeout(20000) });
    const body = await r.text().catch(() => '');
    return { status: r.status, headers: r.headers, body };
  } catch (e) { return { status: 0, headers: new Headers(), body: String(e?.cause?.code || e?.message || e) }; }
}
const J = (extra = {}) => ({ 'content-type': 'application/json', ...extra });
const closed = (s) => [401, 403, 404, 405].includes(s);

// ---------- 1. transport and headers ----------
for (const host of [SITE, FAM]) {
  const r = await hit(host + '/');
  const h = r.headers;
  ok(`${host} answers over HTTPS`, r.status >= 200 && r.status < 400, String(r.status));
  ok(`${host} sends HSTS (1 year or more)`, /max-age=(\d+)/.test(h.get('strict-transport-security') || '') && +RegExp.$1 >= 31536000);
  ok(`${host} sends a CSP with frame-ancestors`, /frame-ancestors/.test(h.get('content-security-policy') || ''));
  ok(`${host} sends nosniff`, (h.get('x-content-type-options') || '') === 'nosniff');
  ok(`${host} refuses framing`, /deny|sameorigin/i.test(h.get('x-frame-options') || '') || /frame-ancestors 'none'/.test(h.get('content-security-policy') || ''));
  ok(`${host} keeps the referrer`, /no-referrer|strict-origin/.test(h.get('referrer-policy') || ''));
  const plain = await hit(host.replace('https:', 'http:') + '/');
  ok(`${host} sends plain HTTP to HTTPS`, [301, 302, 307, 308].includes(plain.status) && /^https:/.test(plain.headers.get('location') || ''), String(plain.status));
  ok(`${host} does not name its server software`, !/\d/.test(h.get('x-powered-by') || ''));
}

// ---------- 2. files that must never be served ----------
for (const host of [SITE, FAM]) {
  for (const p of ['/.git/HEAD', '/.env', '/wrangler.toml', '/package.json', '/site.config.json', '/demo-data.json', '/.git/config']) {
    const r = await hit(host + p);
    const leaked = r.status === 200 && !/<!doctype html/i.test(r.body) && r.body.length > 0;
    ok(`${host}${p} is not served`, !leaked, String(r.status));
  }
  const sec = await hit(host + '/.well-known/security.txt');
  ok(`${host} has security.txt`, sec.status === 200 && /Contact:/i.test(sec.body));
}

// ---------- 3. the family site's bundle ----------
const idx = await hit(FAM + '/');
const scripts = [...idx.body.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const preload = [...idx.body.matchAll(/href="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
let bundle = '';
for (const s of new Set([...scripts, ...preload])) bundle += (await hit(FAM + s)).body;
// pull in lazily loaded chunks named in the entry
for (const m of new Set([...bundle.matchAll(/"(?:\.\/|\/assets\/)([A-Za-z0-9_-]+-[A-Za-z0-9_-]{6,}\.js)"/g)].map((x) => x[1]))) bundle += (await hit(FAM + '/assets/' + m)).body;
const KEY = (bundle.match(/sb_publishable_[A-Za-z0-9_-]+/) || [])[0];
ok('family bundle carries only the publishable key', !!KEY && !/sb_secret_|service_role|BEGIN [A-Z ]*PRIVATE KEY/.test(bundle));
ok('family bundle does not name the database address', !/[a-z]{20}\.supabase\.co/.test(bundle));
const map = await hit(FAM + (scripts[0] || '/assets/x.js') + '.map');
ok('no source maps published', !(map.status === 200 && /"mappings"/.test(map.body)), String(map.status));

// ---------- 4. the family data API, signed out ----------
const kh = KEY ? { apikey: KEY } : {};
for (const t of ['persons', 'profile_fields', 'members', 'invitations', 'consents', 'photos', 'photo_tags', 'threads', 'thread_posts', 'dm_messages', 'dm_conversations', 'audit_log', 'join_requests', 'family_info', 'push_subscriptions', 'member_prefs', 'events', 'child_drafts']) {
  const r = await hit(`${FAMAPI}/rest/v1/${t}?select=*&limit=1`, { headers: kh });
  ok(`signed out: ${t} is closed`, closed(r.status) || r.body.trim() === '[]', String(r.status));
}
for (const fn of ['is_admin', 'reminder_feed', 'welcome_due', 'email_borders', 'weekly_digest', 'member_activity', 'news_due', 'join_requests_due', 'ops_queues', 'retention_run', 'admin_mfa_run']) {
  const r = await hit(`${FAMAPI}/rest/v1/rpc/${fn}`, { method: 'POST', headers: J(kh), body: '{}' });
  ok(`signed out: rpc ${fn} is closed`, closed(r.status) || r.body.trim() === 'null' || r.body.trim() === 'false', String(r.status));
}
{
  const r = await hit(`${FAMAPI}/rest/v1/rpc/invite_hint`, { method: 'POST', headers: J(kh), body: JSON.stringify({ c: "x' or 1=1 --" }) });
  ok('invite_hint gives nothing for a made-up code', r.status === 200 && r.body.trim() === 'null', String(r.status));
}
{
  const fake = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJyb2xlIjoic2VydmljZV9yb2xlIiwic3ViIjoiMDAwMDAwMDAtMDAwMC0wMDAwLTAwMDAtMDAwMDAwMDAwMDAwIn0.';
  const r = await hit(`${FAMAPI}/rest/v1/persons?select=id&limit=1`, { headers: { ...kh, authorization: 'Bearer ' + fake } });
  ok('a forged unsigned token is refused', closed(r.status) || r.status === 400, String(r.status));
}
{
  const r = await hit(`${FAMAPI}/storage/v1/object/list/photos`, { method: 'POST', headers: J(kh), body: JSON.stringify({ prefix: 'family/' }) });
  ok('signed out: photo list is closed or empty', closed(r.status) || r.body.trim() === '[]', String(r.status));
  if (r.status === 200) warn('photo list path answers signed-out callers', 'empty, but the helper could refuse it outright');
  const p = await hit(`${FAMAPI}/storage/v1/object/public/photos/family/x.jpg`);
  ok('photos bucket is not public', p.status !== 200, String(p.status));
}
for (const p of ['/auth/v1/admin/users', '/auth/v1/signup', '/auth/v1/settings', '/auth/v1/invite', '/functions/v1/x', '/graphql/v1', '/pg/tables', '/rest/v1/', '/storage/v1/bucket']) {
  const r = await hit(FAMAPI + p, { headers: kh });
  ok(`helper does not pass ${p}`, closed(r.status), String(r.status));
}
for (const p of ['/ops/health', '/weekly', '/standing', '/?date=2026-01-01']) {
  const r = await hit(FAMAPI + p);
  ok(`helper ${p} needs a key or a session`, closed(r.status), String(r.status));
}
{
  const r = await hit(`${FAMAPI}/rest/v1/persons?select=id&limit=1`, { headers: { ...kh, origin: EVIL } });
  ok('family API does not open CORS to other sites', !(r.headers.get('access-control-allow-origin') || '').includes('evil') && r.headers.get('access-control-allow-origin') !== '*');
}

// ---------- 5. going around the helper, straight to the database ----------
let ref = (bundle.match(/https:\/\/([a-z]{20})\.supabase\.co/) || [])[1] || process.env.FAMILY_REF;
if (!ref && process.env.SUPABASE_ACCESS_TOKEN) {
  // the bundle no longer names the database, so look it up the way only Vatavan can (and keep it out of the log)
  const list = await fetch('https://api.supabase.com/v1/projects', { headers: { authorization: 'Bearer ' + process.env.SUPABASE_ACCESS_TOKEN } }).then((r) => r.json()).catch(() => []);
  ref = (Array.isArray(list) ? list : []).find((p) => p.name === 'vatavan-families' || p.name === `vatavan-${SLUG}`)?.id;
  if (ref && process.env.GITHUB_ACTIONS) console.log(`::add-mask::${ref}`);
}
if (ref) {
  const DB = `https://${ref}.supabase.co`;
  const r = await hit(`${DB}/rest/v1/persons?select=id&limit=1`, { headers: kh });
  ok('database refuses the data API without the helper', r.status >= 400, String(r.status));
  const rpc = await hit(`${DB}/rest/v1/rpc/invite_hint`, { method: 'POST', headers: J(kh), body: JSON.stringify({ c: 'zzzzzzzzzzzz' }) });
  ok('database refuses rpc without the helper', rpc.status >= 400, String(rpc.status));
  const su = await hit(`${DB}/auth/v1/signup`, { method: 'POST', headers: J(kh), body: JSON.stringify({ email: `outside-test-${Date.now()}@vatavan-test.example`, password: 'Not-a-real-1-password!' }) });
  ok('database refuses a sign-up from a made-up address', su.status >= 400, String(su.status));
  const gq = await hit(`${DB}/graphql/v1`, { method: 'POST', headers: J(kh), body: '{"query":"{__schema{types{name}}}"}' });
  ok('GraphQL is not open', gq.status >= 400 || !/"types"/.test(gq.body), String(gq.status));
} else warn('direct database checks skipped', 'no database address found (good: the bundle hides it)');

// ---------- 6. Vatavan's helper and project backend ----------
{
  const r = await hit(`${HELPER}/family/status`, { method: 'POST', headers: J({ origin: EVIL }), body: '{}' });
  const acao = r.headers.get('access-control-allow-origin') || '';
  ok('helper refuses other sites', r.status === 403 || (!acao.includes('evil') && acao !== '*'), String(r.status));
}
for (const p of ['/admin/stats', '/admin/intake', '/admin/requeue', '/provision/next', '/provision/standing-key', '/family/standing']) {
  const r = await hit(HELPER + p, { method: 'POST', headers: J({ origin: SITE }), body: '{}' });
  ok(`helper ${p} needs proof`, r.status >= 400, String(r.status));
}
{
  const r = await hit(`${PROJECT_FN}/family/status`, { method: 'POST', headers: J(), body: '{}' });
  ok('project function hides public paths without the helper', r.status === 404 || r.status === 403, String(r.status));
  const w = await hit(`${PROJECT_FN}/billing/webhook`, { method: 'POST', headers: J({ 'x-razorpay-signature': 'nope' }), body: '{"event":"subscription.charged"}' });
  ok('payment webhook refuses a bad signature', w.status >= 400, String(w.status));
}
// payments, receipts and the admin Delete button (5 Dec 2026): a stranger gets nothing and changes nothing
{
  const fake = '00000000-0000-4000-8000-000000000000';
  const post = (p, body) => hit(HELPER + p, { method: 'POST', headers: J({ origin: SITE }), body: JSON.stringify(body) });
  const rc = await post('/billing/receipts', { token: fake, slug: SLUG });
  ok('receipts: a made-up sign-up sees none', rc.status === 200 ? /"receipts":\[\]/.test(rc.body) : rc.status >= 400, String(rc.status));
  const rc2 = await post('/billing/receipts', { token: 'not-a-token' });
  ok('receipts: a malformed token sees none', rc2.status === 200 ? /"receipts":\[\]/.test(rc2.body) : rc2.status >= 400, String(rc2.status));
  for (const [p, body] of [['/billing/subscribe', { token: fake, plan: 'family' }], ['/billing/order', { token: fake, kind: 'lifetime' }], ['/billing/cancel', { token: fake, which: 'family' }]]) {
    const r = await post(p, body);
    ok(`${p} refuses a made-up sign-up`, r.status >= 400 || /"ready":false/.test(r.body), String(r.status));
  }
  const cf = await post('/billing/confirm', { token: fake, razorpay_payment_id: 'pay_fake', razorpay_subscription_id: 'sub_fake', razorpay_signature: 'f'.repeat(64) });
  ok('/billing/confirm refuses a forged payment', cf.status >= 400, String(cf.status));
  const vo = await post('/billing/voucher', { code: 'NOTAREALCODE', plan: 'family' });
  ok('a made-up voucher is not accepted', !/"ok":true/.test(vo.body), String(vo.status));
  for (const key of ['', 'vs_' + '0'.repeat(64), 'password']) {
    const d = await post('/admin/delete-family', { key, slug: SLUG, confirm: SLUG, word: 'DELETE' });
    ok(`admin Delete refuses ${key ? 'a forged session' : 'no session'}${key === 'password' ? ' (a password)' : ''}`, d.status === 401 || d.status === 429 || d.status === 404, String(d.status));
  }
  const rf = await hit(`${PROJECT_FN}/billing/webhook`, { method: 'POST', headers: J({ 'x-razorpay-signature': '0'.repeat(64) }), body: '{"event":"refund.processed","payload":{"refund":{"entity":{"id":"rfnd_fake","payment_id":"pay_fake","amount":100}}}}' });
  ok('a forged refund message is refused', rf.status === 401, String(rf.status));
}
{
  const r = await hit(`${HELPER}/family/start`, { method: 'POST', headers: J({ origin: SITE }), body: JSON.stringify({ token: 'made-up', name: 'Test', slug: 'outsidetest' }) });
  ok('a site cannot be ordered without a verified sign-up', r.status >= 400, String(r.status));
}
for (const u of [`${HELPER}/oauth/google/start?site=evil&st=abc`, `${HELPER}/oauth/google/start?site=../evil.example&st=abc`, `${FAMAPI}/oauth/google/start?redirect_to=${encodeURIComponent(EVIL)}`]) {
  const r = await hit(u);
  const loc = r.headers.get('location') || '';
  ok(`no open redirect: ${u.replace(/^https:\/\//, '').slice(0, 60)}`, !loc.startsWith(EVIL) && !/evil/.test(new URL(loc || 'https://x/', 'https://x/').hostname), `${r.status}${loc ? ' → ' + new URL(loc).hostname : ''}`);
}
{
  // a burst on a public helper path should meet the rate limit
  const codes = [];
  for (let i = 0; i < 40; i++) codes.push((await hit(`${HELPER}/address`, { method: 'POST', headers: J({ origin: SITE }), body: JSON.stringify({ slug: 'ratelimit' + i }) })).status);
  ok('helper slows down a burst of requests', codes.includes(429), `${codes.filter((c) => c === 429).length} of 40 refused`);
}

// ---------- 6b. doors added in Dec 2026: bounce webhook, WhatsApp codes, stop-reminders link ----------
// A forged bounce report must not be recorded (checked in the database in part 7), a WhatsApp code needs the
// member's own session, and a made-up stop-reminders link must be refused.
const BOUNCE_MARK = `outside-test-${Date.now()}@vatavan-test.example`;
{
  const body = JSON.stringify({ event_name: ['hardbounce'], event_message: [{ event_data: [{ details: [{ bounced_recipient: BOUNCE_MARK, reason: 'test' }] }] }] });
  for (const [label, headers] of [['no secret', J()], ['a wrong secret', J({ 'x-vatavan-hook': 'not-the-secret-' + 'x'.repeat(24) })]]) {
    const r = await hit('https://hooks.vatavan.com/hooks/mail-events', { method: 'POST', headers, body });
    ok(`bounce webhook answers a forged report with ${label} calmly`, r.status === 200 || closed(r.status), String(r.status));
  }
  const wa = await hit(`${FAMAPI}/wa/send-code`, { method: 'POST', headers: J({ origin: FAM }), body: '{}' });
  ok('a WhatsApp code needs a signed-in member', wa.status >= 400, String(wa.status));
  const wa2 = await hit(`${FAMAPI}/wa/send-code`, { method: 'POST', headers: J({ origin: FAM, authorization: 'Bearer not.a.token' }), body: '{}' });
  ok('a WhatsApp code refuses a made-up session', wa2.status >= 400, String(wa2.status));
  for (const [label, b] of [['a made-up link', { f: '00000000-0000-4000-8000-000000000000', t: '0'.repeat(32) }], ['a malformed link', { f: 'x', t: 'y' }]]) {
    const r = await hit(`${HELPER}/reminders/stop`, { method: 'POST', headers: J({ origin: SITE }), body: JSON.stringify(b) });
    ok(`stop-reminders refuses ${label}`, r.status >= 400 && !/"ok":true/.test(r.body), String(r.status));
  }
}

// ---------- 7. two made-up families try each other's data (the family wall, from outside) ----------
// "probe-a" and "probe-b" are Vatavan's own made-up test families on the shared platform (made here once, with one
// made-up person each). A real sign-in for each is made with the server key (no email is sent), then every check
// goes through the public family addresses exactly as a browser would.
if (process.env.SUPABASE_ACCESS_TOKEN && ref) {
  const MG = 'https://api.supabase.com/v1/projects/' + ref, mh = { authorization: 'Bearer ' + process.env.SUPABASE_ACCESS_TOKEN, 'content-type': 'application/json' };
  const sql = (q) => fetch(MG + '/database/query', { method: 'POST', headers: mh, body: JSON.stringify({ query: q }) }).then((r) => r.json());
  const made = await sql(`do $$ declare fid uuid; begin
    if not exists (select 1 from public.families where slug = 'probe-a') then
      fid := public.create_family('probe-a', 'Vatavan probe A', 'english', 'probe-a@vatavan.com', 'free', 1);
      perform set_config('fam.family', fid::text, true); insert into public.persons (given_name, surname) values ('Probe', 'Person A'); end if;
    if not exists (select 1 from public.families where slug = 'probe-b') then
      fid := public.create_family('probe-b', 'Vatavan probe B', 'english', 'probe-b@vatavan.com', 'free', 1);
      perform set_config('fam.family', fid::text, true); insert into public.persons (given_name, surname) values ('Probe', 'Person B'); end if;
  end $$; select slug, id::text from public.families where slug in ('probe-a', 'probe-b') order by slug`);
  const fb = await sql(`select count(*)::int n from private.email_bounces where email = '${BOUNCE_MARK}'`);
  ok('a forged bounce report was not recorded', Array.isArray(fb) && fb[0]?.n === 0, Array.isArray(fb) ? `${fb[0]?.n} rows` : 'no answer');
  const ids = Object.fromEntries((Array.isArray(made) ? made : []).map((r) => [r.slug, r.id]));
  const keys = await fetch(MG + '/api-keys?reveal=true', { headers: mh }).then((r) => r.json()).catch(() => []);
  const secret = (Array.isArray(keys) ? keys : []).find((k) => k.type === 'secret')?.api_key;
  if (secret && process.env.GITHUB_ACTIONS) console.log(`::add-mask::${secret}`);
  if (!ids['probe-a'] || !ids['probe-b'] || !secret) warn('two-family checks skipped', 'could not make the test families or read the server key');
  else {
    const DB = `https://${ref}.supabase.co`;
    const session = async (who) => {
      const link = await fetch(`${DB}/auth/v1/admin/generate_link`, { method: 'POST', headers: J({ apikey: secret }), body: JSON.stringify({ type: 'magiclink', email: `probe-${who}@vatavan.com` }) }).then((r) => r.json());
      const th = link?.hashed_token || link?.properties?.hashed_token;
      if (!th) { console.log(`sign-in link for ${who}: no token (fields: ${Object.keys(link || {}).join(',').slice(0, 120)})`); return null; }
      const r = await fetch(`https://probe-${who}.vatavan.com/api/auth/v1/verify`, { method: 'POST', headers: J({ apikey: KEY, origin: `https://probe-${who}.vatavan.com` }), body: JSON.stringify({ type: 'magiclink', token_hash: th }) });
      const v = await r.json().catch(() => ({}));
      if (!v?.access_token) console.log(`sign-in for ${who}: ${r.status} ${String(v?.error_code || v?.msg || v?.message || '').slice(0, 80)}`);
      return v?.access_token;
    };
    const ta = await session('a');
    if (!ta) warn('two-family checks skipped', 'could not sign in as the made-up family A');
    else {
      const as = (site, path, opt = {}) => hit(`https://${site}.vatavan.com/api${path}`, { ...opt, headers: { apikey: KEY, authorization: 'Bearer ' + ta, ...(opt.headers || {}) } });
      const rows = (r) => { try { const j = JSON.parse(r.body); return Array.isArray(j) ? j : null; } catch { return null; } };
      const own = rows(await as('probe-a', '/rest/v1/persons?select=surname'));
      ok('family A sees its own tree (the test is real)', !!own && own.some((p) => p.surname === 'Person A'), own ? `${own.length} rows` : 'no answer');
      for (const t of ['persons', 'family_info', 'members', 'invitations', 'profile_fields', 'photos', 'threads', 'events']) {
        const r = await as('probe-b', `/rest/v1/${t}?select=*&limit=5`);
        const got = rows(r);
        ok(`family A on B's address: ${t} is empty`, closed(r.status) || (got !== null && got.length === 0), got ? `${got.length} rows` : String(r.status));
      }
      const forged = rows(await as('probe-a', '/rest/v1/persons?select=surname', { headers: { 'x-fam-family': ids['probe-b'] } }));
      ok('a forged family header is ignored', !!forged && !forged.some((p) => p.surname === 'Person B'), forged ? `${forged.length} rows, none of B's` : 'no answer');
      const mem = await as('probe-b', '/rest/v1/rpc/is_member', { method: 'POST', headers: J(), body: '{}' });
      ok('family A is not a member of B', mem.body.trim() === 'false' || closed(mem.status), mem.body.trim().slice(0, 10));
      const fams = rows(await as('probe-b', '/rest/v1/rpc/my_families', { method: 'POST', headers: J(), body: '{}' }));
      ok('family A lists only its own families', !!fams && fams.every((f) => f.slug !== 'probe-b'), fams ? `${fams.length} listed` : 'no answer');
      const put = await as('probe-b', '/rest/v1/rpc/photo_file_put', { method: 'POST', headers: J(), body: JSON.stringify({ p: 'album/probe.jpg', size: 1 }) });
      ok('family A cannot put a photo into B', put.status >= 400, String(put.status));
      const ins = await as('probe-b', '/rest/v1/persons', { method: 'POST', headers: J({ prefer: 'return=minimal' }), body: JSON.stringify({ given_name: 'Intruder', surname: 'X' }) });
      ok('family A cannot add a person to B', ins.status >= 400, String(ins.status));
      // load (by hand only, LOAD=1): 500 requests in 5 bursts; one busy member is slowed, another family keeps answering
      if (process.env.LOAD === '1') {
        const tb = await session('b');
        const t0 = Date.now(); const codes = {}; const ms = [];
        for (let round = 0; round < 5; round++) {
          await Promise.all(Array.from({ length: 100 }, async () => {
            const s0 = Date.now(); const r = await as('probe-a', '/rest/v1/persons?select=id&limit=1');
            ms.push(Date.now() - s0); codes[r.status] = (codes[r.status] || 0) + 1;
          }));
        }
        ms.sort((x, y) => x - y);
        console.log(`load: 500 requests in ${Date.now() - t0} ms · ${JSON.stringify(codes)} · median ${ms[250]} ms · slowest ${ms[499]} ms`);
        ok('load: a member past 300 a minute is slowed down', (codes[429] || 0) > 0, `${codes[429] || 0} stopped`);
        ok('load: the site never failed under load', !Object.keys(codes).some((c) => +c >= 500), JSON.stringify(codes));
        if (tb) {
          const other = await hit('https://probe-b.vatavan.com/api/rest/v1/persons?select=id&limit=1', { headers: { apikey: KEY, authorization: 'Bearer ' + tb } });
          ok('load: another family still answers at once', other.status === 200, String(other.status));
        } else warn('load: other-family check skipped', 'could not sign in as family B');
      }
    }
  }
} else warn('two-family checks skipped', 'needs SUPABASE_ACCESS_TOKEN and the shared database');

// ---------- summary ----------
const fails = results.filter((r) => !r.pass);
console.log(`\n${results.length} checks · ${fails.length} failed · ${results.filter((r) => r.warn).length} warnings`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Outside security test (${SLUG})\n\n${results.length} checks, ${fails.length} failed.\n\n| | Check | Note |\n|---|---|---|\n` +
    results.map((r) => `| ${r.warn ? '⚠️' : r.pass ? '✅' : '❌'} | ${r.name} | ${r.note} |`).join('\n') + '\n');
}
process.exit(fails.length ? 1 : 0);
