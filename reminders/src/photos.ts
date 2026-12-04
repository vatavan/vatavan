/**
 * Photos on the shared Worker (0062): files live in Cloudflare R2 under <family_id>/<path>; the database decides who
 * may read, add or remove each one (photo_access, asked as the signed-in member through the usual pass-through
 * headers), and the Worker only ever touches the current family's folder.
 *   POST /photos/upload?path=album/x.jpg   body: the JPEG (EXIF already stripped in the browser), up to 25 MB
 *   POST /photos/sign      { paths: [...] } → { urls: { path: link } }, links last 10 minutes
 *   GET  /photos/file/<path>?e=<expiry>&s=<signature>
 *   POST /photos/remove    { paths: [...] }
 */
import { familyHeader, PROXY_HEADER, proxyToken } from './keys';
import { currentFamily, S } from './site';

export interface R2Like {
  put(key: string, value: ReadableStream | ArrayBuffer | string, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string }; size: number } | null>;
  head(key: string): Promise<unknown | null>;
  delete(keys: string | string[]): Promise<void>;
  list?(o: { prefix: string; cursor?: string; limit?: number }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
}
export interface PhotoEnv { SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string; PHOTOS?: R2Like }

const MAX = 25 * 1024 * 1024;
const TTL = 10 * 60;   // seconds (security review M3)
const PATH = /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/;

function json(v: unknown, status = 200, origin?: string | null) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (origin && S.SITE_URLS.includes(origin)) { h['Access-Control-Allow-Origin'] = origin; h.Vary = 'Origin'; }
  return new Response(JSON.stringify(v), { status, headers: h });
}
const keyOf = (path: string) => `${currentFamily()!.id}/${path}`;

async function hmac(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** a link that works for TTL seconds, for this family and this path only */
export async function signedLink(env: PhotoEnv, path: string, now = Date.now()): Promise<string> {
  const e = Math.floor(now / 1000) + TTL;
  const s = await hmac(env.SUPABASE_SERVICE_KEY, `photo-v1|${currentFamily()!.id}|${path}|${e}`);
  return `${S.API_URL}/photos/file/${path.split('/').map(encodeURIComponent).join('/')}?e=${e}&s=${s}`;
}
export async function linkOk(env: PhotoEnv, path: string, e: string, s: string, now = Date.now()): Promise<boolean> {
  if (!/^\d+$/.test(e) || Number(e) < now / 1000 || !/^[0-9a-f]{64}$/.test(s)) return false;
  const want = await hmac(env.SUPABASE_SERVICE_KEY, `photo-v1|${currentFamily()!.id}|${path}|${e}`);
  return [...want].reduce((x, c, i) => x | (c.charCodeAt(0) ^ s.charCodeAt(i)), 0) === 0;
}

/** ask the database as the signed-in member (their token, our proof, this family) */
async function asMember<T>(env: PhotoEnv, req: Request, fn: string, args: object): Promise<{ ok: boolean; status: number; data?: T; message?: string }> {
  const auth = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || '';
  if (!/^Bearer \S+$/.test(auth) || !apikey) return { ok: false, status: 401, message: 'Please sign in again.' };
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args),
    headers: { Authorization: auth, apikey, 'Content-Type': 'application/json', [PROXY_HEADER]: await proxyToken(env.SUPABASE_SERVICE_KEY), ...familyHeader() } });
  const t = await r.text();
  let data: unknown; try { data = t ? JSON.parse(t) : null; } catch { data = null; }
  return r.ok ? { ok: true, status: 200, data: data as T } : { ok: false, status: r.status, message: (data as { message?: string } | null)?.message || 'That didn’t work.' };
}

export async function photos(req: Request, env: PhotoEnv, path: string): Promise<Response> {
  const origin = req.headers.get('origin');
  if (!env.PHOTOS || !currentFamily()?.id) return json({ message: 'Not found' }, 404, origin);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: origin && S.SITE_URLS.includes(origin) ? {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin' } : {} });

  if (req.method === 'GET' && path.startsWith('/photos/file/')) {
    const u = new URL(req.url);
    const p = path.slice('/photos/file/'.length).split('/').map(decodeURIComponent).join('/');
    if (!PATH.test(p) || p.includes('..') || !(await linkOk(env, p, u.searchParams.get('e') || '', u.searchParams.get('s') || ''))) return new Response('Not found', { status: 404 });
    const obj = await env.PHOTOS.get(keyOf(p));
    if (!obj) return new Response('Not found', { status: 404 });
    return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg', 'Cache-Control': 'private, max-age=600',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin' } });
  }
  if (req.method !== 'POST') return json({ message: 'Not found' }, 404, origin);

  if (path === '/photos/upload') {
    const p = new URL(req.url).searchParams.get('path') || '';
    if (!PATH.test(p) || p.includes('..')) return json({ message: 'That isn’t a photo address.' }, 400, origin);
    const type = req.headers.get('content-type') || '';
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ message: 'Please choose a photo (JPEG).' }, 415, origin);
    const body = await req.arrayBuffer();
    if (!body.byteLength || body.byteLength > MAX) return json({ message: 'That photo is too large (25 MB at most).' }, 413, origin);
    const ok = await asMember<string[]>(env, req, 'photo_access', { paths: [p], action: 'write' });
    if (!ok.ok) return json({ message: ok.message }, ok.status, origin);
    if (!ok.data?.includes(p)) return json({ message: 'You can’t add that photo.' }, 403, origin);
    if (await env.PHOTOS.head(keyOf(p))) return json({ message: 'That photo is already there.' }, 409, origin);
    // record first (enforces the family's allowance), then store; a failed store leaves a record the next upload replaces
    const rec = await asMember(env, req, 'photo_file_put', { p, size: body.byteLength });
    if (!rec.ok) return json({ message: rec.message }, rec.status === 400 ? 413 : rec.status, origin);
    await env.PHOTOS.put(keyOf(p), body, { httpMetadata: { contentType: type } });
    return json({ path: p }, 200, origin);
  }

  const b = await req.json().catch(() => ({})) as { paths?: unknown };
  const paths = Array.isArray(b.paths) ? b.paths.filter((x): x is string => typeof x === 'string' && PATH.test(x) && !x.includes('..')).slice(0, 200) : [];
  if (path === '/photos/sign') {
    if (!paths.length) return json({ urls: {} }, 200, origin);
    const ok = await asMember<string[]>(env, req, 'photo_access', { paths, action: 'read' });
    if (!ok.ok) return json({ message: ok.message }, ok.status, origin);
    const urls: Record<string, string> = {};
    for (const p of ok.data || []) urls[p] = await signedLink(env, p);
    return json({ urls }, 200, origin);
  }
  if (path === '/photos/remove') {
    if (!paths.length) return json({ removed: [] }, 200, origin);
    const ok = await asMember<string[]>(env, req, 'photo_file_drop', { paths });
    if (!ok.ok) return json({ message: ok.message }, ok.status, origin);
    // files with a record the member may delete; plus files never recorded (made before records) they may delete
    const extra = await asMember<string[]>(env, req, 'photo_access', { paths: paths.filter((p) => !(ok.data || []).includes(p)), action: 'delete' });
    const gone = [...(ok.data || []), ...(extra.ok ? extra.data || [] : [])];
    if (gone.length) await env.PHOTOS.delete(gone.map(keyOf));
    return json({ removed: gone }, 200, origin);
  }
  return json({ message: 'Not found' }, 404, origin);
}
