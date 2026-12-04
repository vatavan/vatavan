#!/usr/bin/env node
// End-to-end test of closing an unpaid trial, on one of Vatavan's own TEST families (families.test = true; made-up
// people only: the repository's sample family, templates/sample-family.xlsx, plus three generated pictures).
//   node scripts/closing-test.mjs <slug>   → fills that test site with the sample family and pictures, then ends its
//                                            trial now, so the next "hosted-job.mjs close" warns, exports, emails and deletes.
// Refuses anything that isn't marked as a test family in Vatavan's backend.
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';

const env = process.env, slug = process.argv[2] || '';
const PROJECT = 'vxnzwoymzieyroduonnn';   // Vatavan's own backend (families, subscriptions)
if (!/^[a-z][a-z0-9-]{1,28}[a-z0-9]$/.test(slug)) throw new Error('Give the test family\'s address.');
const api = async (method, path, body) => {
  const r = await fetch('https://api.supabase.com' + path, { method, headers: { authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path.split('?')[0]}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
};
const sql = (ref, query) => api('POST', `/v1/projects/${ref}/database/query`, { query });
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const fam = (await sql(PROJECT, `select id, build_name, status from vatavan.families where slug = ${q(slug)} and test`))[0];
if (!fam) throw new Error(`${slug} isn't a test family. Nothing done.`);
if (fam.status !== 'ready') throw new Error(`${slug} is ${fam.status}, not ready.`);
const project = ((await api('GET', '/v1/projects')) || []).find((p) => p.name === fam.build_name);
if (!project) throw new Error(`No database ${fam.build_name}.`);
const ref = project.ref || project.id;

// the made-up sample family (no invitation: the site's admin is already invited)
const seed = spawnSync('node', ['scripts/import-sheet.mjs', 'templates/sample-family.xlsx', '--admin-email', 'test@example.org', '--admin-person', 'P001'], { encoding: 'utf8' });
if (seed.status !== 0) throw new Error('The sample family didn\'t convert: ' + seed.stderr);
const have = (await sql(ref, 'select count(*)::int as n from persons'))[0].n;
if (!have) await sql(ref, seed.stdout.split('\n').filter((l) => !/invitations/.test(l)).join('\n'));
console.log(`✓ The test site has the sample family (${have || 29} people)`);

// three generated pictures (plain colour bands), as the site's own photos
const png = (w, h, rgb) => {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const f = 0.6 + 0.4 * (y / h); raw[o] = rgb[0] * f; raw[o + 1] = rgb[1] * f; raw[o + 2] = rgb[2] * f; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const keys = await api('GET', `/v1/projects/${ref}/api-keys?reveal=true`);
const secret = (keys.find((k) => k.type === 'secret') || keys.find((k) => k.name === 'service_role'))?.api_key;
if (!secret) throw new Error('No server key for the test site.');
if (env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${secret}`);
const pics = [['saffron', [222, 92, 42], 'A made-up test picture (saffron)', 1990], ['leaf', [43, 110, 69], 'A made-up test picture (leaf)', 2005], ['marigold', [242, 163, 58], null, null]];
for (const [name, rgb] of pics) {
  const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/photos/album/test-${name}.jpg`, { method: 'POST',
    headers: { apikey: secret, ...(secret.startsWith('sb_') ? {} : { authorization: `Bearer ${secret}` }), 'content-type': 'image/png', 'x-upsert': 'true' }, body: png(320, 240, rgb) });
  if (!r.ok) throw new Error(`picture upload: ${r.status} ${(await r.text()).slice(0, 120)}`);
}
await sql(ref, `select set_config('fam.as_author', gen_random_uuid()::text, true);
  insert into photos (path, caption, taken_year) values ${pics.map(([n, , c, y]) => `('album/test-${n}.jpg', ${c ? q(c) : 'null'}, ${y || 'null'})`).join(', ')} on conflict (path) do nothing;`);
console.log('✓ Three test pictures are in its photos');

// end the trial now (test families only), so the closing job takes it next
await sql(PROJECT, `update vatavan.subscriptions set trial_ends_at = now() - interval '1 minute' where family_id = ${q(fam.id)}
  and exists (select 1 from vatavan.families where id = ${q(fam.id)} and test);`);
console.log('✓ Its trial has ended: the closing job takes it next');
