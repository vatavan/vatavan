#!/usr/bin/env node
// Encrypted backups of the shared platform, kept in Vatavan's own private R2 bucket (not in this public repo).
// Used by .github/workflows/shared-backup.yml and shared-restore-test.yml. Prints counts and sizes only, never names.
// Needs CLOUDFLARE_API_TOKEN (with "Workers R2 Storage: Edit") and CLOUDFLARE_ACCOUNT_ID.
//
//   node scripts/shared-backup.mjs prepare                 make the bucket and its 30-day clean-up rule
//   node scripts/shared-backup.mjs put <file> <prefix>     upload a file in 90 MB parts + manifest.json (sha256)
//   node scripts/shared-backup.mjs photos <dir>            copy every family photo from R2 into a folder
//   node scripts/shared-backup.mjs latest <db|photos>      print the newest backup's prefix
//   node scripts/shared-backup.mjs get <prefix> <file>     download the parts, check the sha256, join them
import { createHash } from 'node:crypto';
import { mkdir, writeFile, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const BACKUPS = process.env.BACKUP_BUCKET || 'vatavan-backups';
export const PHOTOS = process.env.PHOTO_BUCKET || 'vatavan-family-photos';
export const KEEP_DAYS = 30;
export const PART = 90 * 1024 * 1024;   // under the API's request size limit

const token = process.env.CLOUDFLARE_API_TOKEN, acct = process.env.CLOUDFLARE_ACCOUNT_ID;
const base = () => `https://api.cloudflare.com/client/v4/accounts/${acct}/r2/buckets`;
const H = () => ({ Authorization: `Bearer ${token}` });

async function call(method, path, body, raw = false) {
  for (let tryNo = 1; ; tryNo++) {
    const r = await fetch(base() + path, { method, headers: { ...H(), ...(body && !raw ? { 'content-type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    if (r.ok) return r;
    if (tryNo < 4 && (r.status >= 500 || r.status === 429)) { await new Promise((ok) => setTimeout(ok, 2000 * tryNo)); continue; }
    throw new Error(`${method} ${path.replace(/objects\/.*/, 'objects/…')}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
}
const json = async (r) => (await r.json()).result;
const obj = (bucket, key) => `/${bucket}/objects/${encodeURIComponent(key)}`;

/** every key in a bucket under a prefix (the list API pages with a cursor) */
export async function listKeys(bucket, prefix = '') {
  const keys = [];
  let cursor = '';
  for (;;) {
    const r = await call('GET', `/${bucket}/objects?per_page=1000${prefix ? `&prefix=${encodeURIComponent(prefix)}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    const body = await r.json();
    for (const o of body.result || []) keys.push({ key: o.key, size: Number(o.size || 0) });
    cursor = body.result_info?.cursor || '';
    if (!cursor || !body.result_info?.is_truncated) return keys;
  }
}

/** the newest backup of a kind: prefixes look like db/2026-12-05T2030Z */
export function newestPrefix(keys, kind) {
  const prefixes = [...new Set(keys.filter((k) => k.key.endsWith('/manifest.json') && k.key.startsWith(kind + '/')).map((k) => k.key.slice(0, -'/manifest.json'.length)))];
  return prefixes.sort().pop() || null;
}

export function lifecycleRules() {
  return { rules: [{ id: `delete-after-${KEEP_DAYS}-days`, enabled: true, conditions: { prefix: '' }, deleteObjectsTransition: { condition: { type: 'Age', maxAge: KEEP_DAYS * 86400 } } }] };
}

async function prepare() {
  const list = await json(await call('GET', ''));
  if (!(list?.buckets || []).some((b) => b.name === BACKUPS)) { await call('POST', '', { name: BACKUPS, locationHint: 'apac' }); console.log('backup bucket made'); }
  await call('PUT', `/${BACKUPS}/lifecycle`, lifecycleRules());
  console.log(`backups are deleted after ${KEEP_DAYS} days`);
}

async function put(file, prefix) {
  const fh = await open(file, 'r');
  const hash = createHash('sha256');
  const size = (await fh.stat()).size;
  let n = 0;
  for (let at = 0; at < size; at += PART, n++) {
    const buf = Buffer.alloc(Math.min(PART, size - at));
    await fh.read(buf, 0, buf.length, at);
    hash.update(buf);
    await call('PUT', obj(BACKUPS, `${prefix}/part-${String(n).padStart(3, '0')}`), buf, true);
  }
  await fh.close();
  const manifest = { parts: n, bytes: size, sha256: hash.digest('hex'), at: new Date().toISOString() };
  await call('PUT', obj(BACKUPS, `${prefix}/manifest.json`), JSON.stringify(manifest), true);
  console.log(`uploaded ${prefix}: ${(size / 1048576).toFixed(1)} MB in ${n} part${n === 1 ? '' : 's'}`);
}

async function get(prefix, file) {
  const manifest = JSON.parse(await (await call('GET', obj(BACKUPS, `${prefix}/manifest.json`))).text());
  const hash = createHash('sha256');
  const out = await open(file, 'w');
  for (let n = 0; n < manifest.parts; n++) {
    const buf = Buffer.from(await (await call('GET', obj(BACKUPS, `${prefix}/part-${String(n).padStart(3, '0')}`))).arrayBuffer());
    hash.update(buf); await out.write(buf);
  }
  await out.close();
  if (hash.digest('hex') !== manifest.sha256) throw new Error('the backup does not match its checksum');
  const age = Math.round((Date.now() - Date.parse(manifest.at)) / 3600000);
  console.log(`downloaded ${prefix}: ${(manifest.bytes / 1048576).toFixed(1)} MB, ${age} hours old, checksum matches`);
  return age;
}

async function photos(dir) {
  const keys = await listKeys(PHOTOS);
  let bytes = 0;
  for (const { key } of keys) {
    const buf = Buffer.from(await (await call('GET', obj(PHOTOS, key))).arrayBuffer());
    bytes += buf.length;
    await mkdir(dirname(join(dir, key)), { recursive: true });
    await writeFile(join(dir, key), buf);
  }
  console.log(`copied ${keys.length} photo files, ${(bytes / 1048576).toFixed(1)} MB`);
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  if (!token || !acct) { console.error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.'); process.exit(1); }
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === 'prepare') await prepare();
    else if (cmd === 'put') await put(a, b);
    else if (cmd === 'photos') await photos(a);
    else if (cmd === 'latest') { const p = newestPrefix(await listKeys(BACKUPS, a + '/'), a); if (!p) throw new Error(`no ${a} backup found`); console.log(p); }
    else if (cmd === 'get') { const age = await get(a, b); if (process.env.GITHUB_ENV) await writeFile(process.env.GITHUB_ENV, `BACKUP_AGE_H=${age}\n`, { flag: 'a' }); }
    else { console.error('Use: prepare | put <file> <prefix> | photos <dir> | latest <db|photos> | get <prefix> <file>'); process.exit(1); }
  } catch (e) { console.error(`::error::${e.message}`); process.exit(1); }
}
