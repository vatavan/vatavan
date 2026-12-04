#!/usr/bin/env node
// Moves Vatavan's own backend (sign-ups, families, plans and payments: project/supabase) out of its separate Supabase
// project into the shared project, in a schema of its own (`vatavan`), so Vatavan pays for one database instead of two.
// Runs in GitHub Actions (**Move Vatavan's backend into the shared database**); prints counts only, never rows.
//
//   1. replays project/supabase/migrations with every public. → vatavan. (and search_path) inside one transaction
//   2. copies every table's rows (triggers off, numbered ids kept, sequences moved past them)
//   3. lets the data API serve the vatavan schema (to the service role only: nothing is granted to anon or authenticated)
//
// Safe to run again before the switch: it stops if the vatavan schema already has rows, unless FORCE=1 (which empties it).
import { readdirSync, readFileSync } from 'node:fs';

const env = process.env;
const FROM = env.FROM_REF || 'hpabuhhqdguxyfjwoxik', TO = env.TO_REF || 'vxnzwoymzieyroduonnn', S = 'vatavan';
if (FROM === TO) throw new Error('Nothing to move: same project.');
async function sql(ref, query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: 'POST',
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json', 'user-agent': 'vatavan-move-backend' },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(180_000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${ref === TO ? 'shared' : 'old backend'} database: ${r.status} ${t.split('\n')[0].slice(0, 400)}`);
  return t ? JSON.parse(t) : [];
}
const api = async (method, path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t.slice(0, 200)}`); return t ? JSON.parse(t) : null;
};
function dq(s) { let tag = 'mv'; while (s.includes(`$${tag}$`)) tag += 'x'; return `$${tag}$${s}$${tag}$`; }

// ---- 1 · the schema --------------------------------------------------------------------------------------------
const [{ n: exists }] = await sql(TO, `select count(*)::int n from information_schema.schemata where schema_name = '${S}'`);
if (exists) {
  const [{ n: rows }] = await sql(TO, `select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) c from ${S}.%I', table_name), false, true, '')))[1]::text::int), 0)::int n
    from information_schema.tables where table_schema = '${S}' and table_type = 'BASE TABLE'`);
  if (rows && env.FORCE !== '1') throw new Error(`The ${S} schema already has ${rows} rows. Run with FORCE=1 to empty it and copy again.`);
  await sql(TO, `drop schema ${S} cascade; select cron.unschedule(jobid) from cron.job where jobname = 'vatavan-retention';`).catch(() => sql(TO, `drop schema if exists ${S} cascade`));
}
const dir = 'project/supabase/migrations';
const moved = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => `-- ${f}\n` + readFileSync(`${dir}/${f}`, 'utf8')
  .replace(/\bpublic\./g, `${S}.`)
  .replace(/search_path\s*(=|to)\s*'?public'?(\s*,\s*pg_temp)?/gi, (m, op, temp) => `search_path = ${S}${temp ? ', pg_temp' : ''}`)).join('\n\n');
await sql(TO, `begin;
create schema ${S};
revoke all on schema ${S} from public, anon, authenticated;
grant usage on schema ${S} to service_role;
set local search_path = ${S}, extensions;
${moved}
grant all on all tables in schema ${S} to service_role;
grant all on all sequences in schema ${S} to service_role;
grant execute on all functions in schema ${S} to service_role;
revoke all on all tables in schema ${S} from anon, authenticated;
revoke all on all functions in schema ${S} from public, anon, authenticated;
grant execute on all functions in schema ${S} to service_role;
alter default privileges in schema ${S} grant all on tables to service_role;
alter default privileges in schema ${S} revoke all on functions from public;
commit;`);
console.log(`✓ The ${S} schema made from ${readdirSync(dir).filter((f) => f.endsWith('.sql')).length} migrations`);

// ---- 2 · the rows ----------------------------------------------------------------------------------------------
const cols = async (ref, schema) => (await sql(ref, `select table_name t, column_name c, is_generated g from information_schema.columns
  where table_schema = '${schema}' and table_name in (select table_name from information_schema.tables where table_schema = '${schema}' and table_type = 'BASE TABLE')`))
  .reduce((m, r) => ((m[r.t] ||= []).push(r), m), {});
const [src, dst] = [await cols(FROM, 'public'), await cols(TO, S)];
const tables = Object.keys(src).filter((t) => dst[t]);
const only = Object.keys(src).filter((t) => !dst[t]);
if (only.length) console.log(`::warning::Tables the old backend has that the migrations don't make (not moved): ${only.join(', ')}`);
let q = `begin;\nset local session_replication_role = replica;\ntruncate ${tables.map((t) => `${S}.${t}`).join(', ')};\n`;
const want = {};
for (const t of tables) {
  const [{ j }] = await sql(FROM, `select coalesce(json_agg(x), '[]') j from public.${t} x`);
  want[t] = j.length;
  if (!j.length) continue;
  const have = new Set(src[t].map((c) => c.c));
  const use = dst[t].filter((c) => c.g === 'NEVER' && have.has(c.c)).map((c) => `"${c.c}"`).join(', ');
  q += `insert into ${S}.${t} (${use}) overriding system value select ${use} from jsonb_populate_recordset(null::${S}.${t}, ${dq(JSON.stringify(j))}::jsonb);\n`;
}
q += `do $s$ declare r record; s text; begin
  for r in select table_name t, column_name c from information_schema.columns where table_schema = '${S}' and (is_identity = 'YES' or column_default like 'nextval%') loop
    s := pg_get_serial_sequence('${S}.' || quote_ident(r.t), r.c);
    if s is not null then execute format('select setval(%L, greatest(coalesce((select max(%I) from ${S}.%I), 0), 1))', s, r.c, r.t); end if;
  end loop; end $s$;
select json_build_object(${tables.map((t) => `'${t}', (select count(*) from ${S}.${t})`).join(', ')}) counts;
commit;`;
const [{ counts }] = await sql(TO, q);
const off = tables.filter((t) => Number(counts[t]) !== want[t]);
for (const t of tables.filter((x) => want[x])) console.log(`  ${t}: ${counts[t]} of ${want[t]}`);
if (off.length) throw new Error(`Row counts differ: ${off.join(', ')}`);
console.log(`✓ Rows copied (${tables.length} tables)`);

// ---- 3 · the data API serves the schema (service role only) ----------------------------------------------------
const pg = await api('GET', `/v1/projects/${TO}/postgrest`);
const schemas = new Set(String(pg.db_schema || 'public').split(',').map((x) => x.trim()).filter(Boolean)); schemas.add(S);
await api('PATCH', `/v1/projects/${TO}/postgrest`, { db_schema: [...schemas].join(',') });
await sql(TO, `notify pgrst, 'reload schema';`);
console.log(`✓ The data API serves ${S} (to Vatavan's backend only)`);
