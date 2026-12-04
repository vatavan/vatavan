#!/usr/bin/env node
// After a family has moved to the shared platform (scripts/move-family.mjs): deletes its old per-family site, the way
// closing does (scripts/setup.mjs closeSite): its own database, helper Worker, Pages project, DNS names and email key.
// Refuses unless Vatavan's backend already sends the family to the shared platform and the shared database has it.
import { closeSite } from './setup.mjs';
const env = process.env, SLUG = env.SLUG || '', PROJECT_REF = env.PROJECT_REF || 'vxnzwoymzieyroduonnn', SHARED_REF = env.SHARED_REF || 'vxnzwoymzieyroduonnn';
if (!/^[a-z0-9-]{3,40}$/.test(SLUG)) throw new Error('Set SLUG.');
const sql = async (ref, query) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ query }) });
  if (!r.ok) throw new Error(`database ${r.status}`);
  return r.json();
};
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const [f] = await sql(PROJECT_REF, `select build_name, old_slugs, shared from vatavan.families where slug = ${q(SLUG)}`);
if (!f?.shared) throw new Error(`${SLUG} hasn't moved to the shared platform: nothing deleted.`);
const [s] = await sql(SHARED_REF, `select count(*)::int n from families where slug = ${q(SLUG)}`);
if (!s.n) throw new Error(`The shared database has no ${SLUG}: nothing deleted.`);
if (!/^vatavan-[a-z0-9-]+$/.test(f.build_name || '') || f.build_name === 'vatavan-families' || f.build_name === 'vatavan-api') throw new Error('No old site to delete.');
const io = { env: { ...env, VATAVAN_DOMAIN: 'vatavan.com' }, fetch: (...a) => fetch(...a), log: (l) => console.log('  ' + l) };
// its old addresses' DNS names go too, so *.vatavan.com (the shared site) answers for them
await closeSite(io, { slug: SLUG, buildName: f.build_name, oldSlugs: f.old_slugs || [] });
await sql(PROJECT_REF, `update vatavan.families set build_name = null, updated_at = now() where slug = ${q(SLUG)}`).catch(() => {});
console.log(`Deleted the old site of ${SLUG}; it lives on the shared platform now.`);
