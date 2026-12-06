/**
 * Copying a moved family's photo files (supabase/move/move_family.sql made their photo_files rows) from the family's
 * old Supabase Storage bucket into the shared photo store, under <family id>/<path>. Server to server only: the files
 * never pass through anyone's computer or a build runner.
 *
 * Switched on by three Worker secrets, set by Vatavan's owner for the length of the move and removed afterwards:
 *   IMPORT_FAMILY    the family's id on the shared platform
 *   IMPORT_FROM_URL  the old project's address (https://<ref>.supabase.co)
 *   IMPORT_FROM_KEY  the old project's server key (read only what this job reads: its photos bucket)
 * Every minute it copies up to `max` files that are listed but not yet in the store; when nothing is missing it does
 * nothing but one listing. Logs counts only, never paths.
 */
import { serverHeaders } from './keys';
import type { R2Like } from './photos';

export interface ImportEnv {
  SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string; PHOTOS?: R2Like;
  IMPORT_FAMILY?: string; IMPORT_FROM_URL?: string; IMPORT_FROM_KEY?: string; IMPORT_FROM_BUCKET?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PATH = /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/;
const plain = (key: string) => { const h = serverHeaders(key); delete h['x-fam-family']; return h; };

export async function importPhotos(env: ImportEnv, max = 40, fetcher: typeof fetch = fetch): Promise<string[]> {
  const fid = env.IMPORT_FAMILY || '', from = (env.IMPORT_FROM_URL || '').replace(/\/+$/, '');
  if (!UUID.test(fid) || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(from) || !env.IMPORT_FROM_KEY || !env.PHOTOS?.list) return [];
  const bucket = env.IMPORT_FROM_BUCKET || 'photos';
  // what the family's records list (the server key reads past the family wall; nothing is sent to a browser)
  const r = await fetcher(`${env.SUPABASE_URL}/rest/v1/photo_files?select=path&family_id=eq.${fid}&order=path`, { headers: plain(env.SUPABASE_SERVICE_KEY) });
  if (!r.ok) return [`photo import: could not read the list (${r.status})`];
  const listed = (await r.json() as { path: string }[]).map((x) => x.path).filter((p) => PATH.test(p) && !p.includes('..'));
  // what is already in the store
  const have = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await env.PHOTOS.list({ prefix: `${fid}/`, cursor, limit: 1000 });
    for (const o of page.objects) have.add(o.key.slice(fid.length + 1));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const missing = listed.filter((p) => !have.has(p));
  if (!missing.length) return listed.length ? [`photo import: all ${listed.length} file(s) are in place`] : [];
  let copied = 0, failed = 0;
  for (const p of missing.slice(0, max)) {
    const src = await fetcher(`${from}/storage/v1/object/${bucket}/${p.split('/').map(encodeURIComponent).join('/')}`, { headers: plain(env.IMPORT_FROM_KEY) }).catch(() => null);
    if (!src || !src.ok || !src.body) { failed++; continue; }
    await env.PHOTOS.put(`${fid}/${p}`, await src.arrayBuffer(), { httpMetadata: { contentType: src.headers.get('content-type') || 'image/jpeg' } })
      .then(() => { copied++; }, () => { failed++; });
  }
  return [`photo import: ${copied} copied, ${failed} failed, ${missing.length - copied} still to copy of ${listed.length}`];
}
