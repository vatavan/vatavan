#!/usr/bin/env node
// Moves one older per-family site (its own Supabase project) into the shared database (docs/SHARED-DB.md, Phase 6).
// Runs in GitHub Actions (**Move a family to the shared platform**) with SUPABASE_ACCESS_TOKEN; prints counts only, never rows
// (the repository is public). Dry by default: everything is inserted inside one transaction and rolled back, so the counts
// show exactly what a real move would do. MOVE_FOR_REAL=1 commits it and marks the family as shared in Vatavan's backend.
//
//   SOURCE_REF   the family's own Supabase project        SHARED_REF   the shared project
//   SLUG         the family's web address                 PROJECT_REF  Vatavan's backend (default vxnzwoymzieyroduonnn)
//   PLAN         free | family | lifetime (default: lifetime for demo sites, else free)
import { randomUUID } from 'node:crypto';

const env = process.env;
const { SOURCE_REF, SHARED_REF, SLUG } = env;
const PROJECT_REF = env.PROJECT_REF || 'vxnzwoymzieyroduonnn';
const REAL = env.MOVE_FOR_REAL === '1';
if (!/^[a-z]{20}$/.test(SOURCE_REF || '') || !/^[a-z]{20}$/.test(SHARED_REF || '') || !/^[a-z0-9-]{3,40}$/.test(SLUG || '')) throw new Error('Set SOURCE_REF, SHARED_REF and SLUG.');
if (SOURCE_REF === SHARED_REF) throw new Error('The source is the shared project.');

async function sql(ref, query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: 'POST',
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json', 'user-agent': 'vatavan-move-family' },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(120_000) });
  const t = await r.text();
  // an error may quote a row: print only its first line, which names the statement, not the data
  if (!r.ok) throw new Error(`${ref === SHARED_REF ? 'shared' : ref === SOURCE_REF ? 'source' : 'backend'} database: ${r.status} ${t.split('\n')[0].slice(0, 300)}`);
  return t ? JSON.parse(t) : [];
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
/** a dollar-quoted literal that can't be closed by the data inside it */
function dq(s) { let tag = 'mv'; while (s.includes(`$${tag}$`)) tag += 'x'; return `$${tag}$${s}$${tag}$`; }

// tables that hold only machine state for the old site, or device addresses tied to its old keys
const SKIP = new Set(['ops_runs', 'ops_alerts', 'proxy_tokens', 'member_presence', 'push_subscriptions', 'push_queue', 'ai_usage', 'dev_docs', 'policy_versions', '_migrations']);

const cols = async (ref, schema) => (await sql(ref, `select table_name t, column_name c, is_generated g, is_identity i, data_type d, coalesce(column_default, '') f from information_schema.columns
  where table_schema = ${lit(schema)} and table_name in (select table_name from information_schema.tables where table_schema = ${lit(schema)} and table_type = 'BASE TABLE')`));
const byTable = (rows) => rows.reduce((m, r) => ((m[r.t] ||= []).push(r), m), {});

// ---- 1 · what each side has ----------------------------------------------------------------------------------
const [srcCols, dstCols] = [byTable(await cols(SOURCE_REF, 'public')), byTable(await cols(SHARED_REF, 'public'))];
const famTables = Object.keys(dstCols).filter((t) => dstCols[t].some((c) => c.c === 'family_id') && srcCols[t] && !SKIP.has(t));
const missing = Object.keys(srcCols).filter((t) => !dstCols[t] && !SKIP.has(t));
if (missing.length) console.log(`::warning::Tables only the old site has (not moved): ${missing.join(', ')}`);
const [{ n: files }] = await sql(SOURCE_REF, 'select count(*)::int n from storage.objects');
if (files) throw new Error(`The old site has ${files} stored file(s); copying files into R2 isn't built into this move yet.`);
const [taken] = await sql(SHARED_REF, `select count(*)::int n from families where slug = ${lit(SLUG)} or ${lit(SLUG)} = any (old_slugs)`);
if (taken.n) throw new Error(`${SLUG} is already on the shared platform.`);
const [fam] = await sql(PROJECT_REF, `select family_name, demo, old_slugs, shared from vatavan.families where slug = ${lit(SLUG)} and status = 'ready'`);
if (!fam) throw new Error(`Vatavan's backend has no ready family at ${SLUG}.`);
if (fam.shared) throw new Error(`${SLUG} is already marked as shared in Vatavan's backend.`);
const plan = ['free', 'family', 'lifetime'].includes(env.PLAN) ? env.PLAN : fam.demo ? 'lifetime' : 'free';
const quota = plan === 'free' ? 2 : 10;

// ---- 2 · read everything from the old site (kept in memory only) ---------------------------------------------
const data = {};
for (const t of famTables) {
  const [{ j }] = await sql(SOURCE_REF, `select coalesce(json_agg(x), '[]') j from public.${t} x`);
  data[t] = j;
}
const authSrc = byTable(await cols(SOURCE_REF, 'auth')), authDst = byTable(await cols(SHARED_REF, 'auth'));
const AUTH = ['users', 'identities', 'mfa_factors'];
const auth = {};
for (const t of AUTH) { const [{ j }] = await sql(SOURCE_REF, `select coalesce(json_agg(x), '[]') j from auth.${t} x`); auth[t] = j; }

// a login whose email the shared project already has keeps that login there (one account, many families): use its id
const remap = {};
if (auth.users.length) {
  const emails = auth.users.map((u) => String(u.email || '').toLowerCase()).filter(Boolean);
  const have = emails.length ? await sql(SHARED_REF, `select id, lower(email) e from auth.users where lower(email) in (${emails.map(lit).join(',')})`) : [];
  for (const h of have) { const u = auth.users.find((x) => String(x.email || '').toLowerCase() === h.e); if (u && u.id !== h.id) remap[u.id] = h.id; }
}
const swap = (v) => { let s = JSON.stringify(v); for (const [a, b] of Object.entries(remap)) s = s.split(a).join(b); return JSON.parse(s); };
const newUsers = auth.users.filter((u) => !remap[u.id] && !Object.values(remap).includes(u.id));
const keepAuth = { users: newUsers, identities: auth.identities.filter((x) => newUsers.some((u) => u.id === x.user_id)), mfa_factors: auth.mfa_factors.filter((x) => newUsers.some((u) => u.id === x.user_id)) };
if (Object.keys(remap).length) console.log(`${Object.keys(remap).length} login(s) already on the shared platform: their family rows are joined to those logins.`);

// ---- 3 · write it all in one transaction ---------------------------------------------------------------------
const fid = randomUUID();
const insertsFor = (schema, table, rows, srcC, dstC, extra = {}) => {
  if (!rows.length) return '';
  const have = new Set(srcC.map((c) => c.c));
  // numbered ids (identity / sequence) are made afresh: other families already use the old site's numbers, and nothing points at them
  const numbered = (c) => schema === 'public' && (c.i === 'YES' || c.f.startsWith('nextval('));
  const use = dstC.filter((c) => c.g === 'NEVER' && !numbered(c) && (have.has(c.c) || c.c in extra)).map((c) => c.c);
  const body = rows.map((r) => ({ ...swap(r), ...extra }));
  const identity = schema === 'auth' && dstC.some((c) => c.i === 'YES' && use.includes(c.c));
  const list = use.map((c) => `"${c}"`).join(', ');
  return `insert into ${schema}.${table} (${list}) ${identity ? 'overriding system value ' : ''}select ${list} from jsonb_populate_recordset(null::${schema}.${table}, ${dq(JSON.stringify(body))}::jsonb)${schema === 'auth' ? ' on conflict do nothing' : ''};\n`;
};
let q = `begin;\nset local session_replication_role = replica;\n`;   // no triggers: rows go in exactly as they were (stamps, audit and queues untouched)
q += `insert into public.families (id, slug, name, plan, photo_quota_gb, old_slugs) values (${lit(fid)}, ${lit(SLUG)}, ${lit(fam.family_name)}, ${lit(plan)}, ${quota}, ${lit(`{${(fam.old_slugs || []).join(',')}}`)});\n`;
for (const t of AUTH) q += insertsFor('auth', t, keepAuth[t], authSrc[t] || [], authDst[t] || []);
// parents before children: the tree, then everything that points at it (FK checks are off, but keep a sensible order)
const ORDER = ['persons', 'family_info', 'members', 'parent_links', 'partnerships', 'consents', 'managers', 'profile_fields', 'invitations'];
for (const t of [...ORDER.filter((x) => famTables.includes(x)), ...famTables.filter((x) => !ORDER.includes(x))])
  q += insertsFor('public', t, data[t], srcCols[t], dstCols[t], { family_id: fid });
// sequences and identities must stay ahead of the rows that just came in
q += `do $s$ declare r record; s text; begin
  for r in select table_name t, column_name c from information_schema.columns where table_schema = 'public' and (is_identity = 'YES' or column_default like 'nextval%') loop
    s := pg_get_serial_sequence('public.' || quote_ident(r.t), r.c);
    if s is not null then execute format('select setval(%L, greatest((select last_value from %s), coalesce((select max(%I) from public.%I), 1)))', s, s, r.c, r.t); end if;
  end loop; end $s$;\n`;
q += `select json_build_object(${famTables.map((t) => `${lit(t)}, (select count(*) from public.${t} where family_id = ${lit(fid)})`).join(', ')},
  'logins', (select count(*) from public.members where family_id = ${lit(fid)} and user_id in (select id from auth.users))) as counts;\n`;
q += REAL ? 'commit;\n' : 'rollback;\n';
const [res] = await sql(SHARED_REF, q);
const counts = res?.counts || {};
const want = Object.fromEntries(famTables.map((t) => [t, data[t].length]));
const short = famTables.filter((t) => Number(counts[t]) !== want[t]);
console.log(`${REAL ? 'Moved' : 'Practice run (rolled back)'}: ${SLUG} → shared platform, plan ${plan} (${quota} GB).`);
for (const t of famTables.filter((x) => want[x])) console.log(`  ${t}: ${counts[t]} of ${want[t]}`);
console.log(`  logins: ${newUsers.length} new, ${Object.keys(remap).length} joined to existing; members with a login: ${counts.logins}`);
if (short.length) throw new Error(`Row counts differ for: ${short.join(', ')}`);

// ---- 4 · Vatavan's backend: this family now lives on the shared platform -------------------------------------
if (REAL) {
  await sql(PROJECT_REF, `update vatavan.families set shared = true, site_url = ${lit(`https://${SLUG}.vatavan.com`)}, updated_at = now() where slug = ${lit(SLUG)};
    insert into vatavan.provision_events (family_id, status, message) select id, 'ready', 'moved to the shared platform' from vatavan.families where slug = ${lit(SLUG)};`);
  console.log('Vatavan’s backend now sends this family to the shared platform.');
}
