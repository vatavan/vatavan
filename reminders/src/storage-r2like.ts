/**
 * Photo files in a private Supabase Storage bucket, behind the same small interface as Cloudflare R2 (photos.ts).
 * Used by the shared Worker until R2 is switched on (its card check failed on 5 Dec 2026); moving to R2 later is a
 * copy of the bucket and one binding. Only the Worker touches it, with the server key; the database still decides
 * who may read, add or remove each file (photo_access).
 */
import { serverHeaders } from './keys';
import type { R2Like } from './photos';

export function storageBucket(supabaseUrl: string, serverKey: string, bucket = 'family-photos'): R2Like {
  const base = `${supabaseUrl}/storage/v1`;
  // never the family header: the bucket is the Worker's own, keyed by family id in the path
  const h = (extra: Record<string, string> = {}) => { const x = serverHeaders(serverKey); delete x['x-fam-family']; return { ...x, ...extra }; };
  const obj = (key: string) => `${base}/object/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return {
    async put(key, value, opts) {
      const r = await fetch(obj(key), { method: 'POST', headers: h({ 'Content-Type': opts?.httpMetadata?.contentType || 'application/octet-stream', 'x-upsert': 'false' }), body: value as BodyInit });
      if (!r.ok) throw new Error(`storage put ${r.status}`);
    },
    async get(key) {
      const r = await fetch(obj(key), { headers: h() });
      if (!r.ok || !r.body) return null;
      return { body: r.body, httpMetadata: { contentType: r.headers.get('content-type') || 'image/jpeg' }, size: Number(r.headers.get('content-length') || 0) };
    },
    async head(key) {
      const r = await fetch(obj(key), { method: 'HEAD', headers: h() });
      return r.ok ? {} : null;
    },
    async delete(keys) {
      const list = [keys].flat();
      for (let i = 0; i < list.length; i += 500) {
        await fetch(`${base}/object/${bucket}`, { method: 'DELETE', headers: h({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: list.slice(i, i + 500) }) });
      }
    },
    async list({ prefix, cursor, limit = 1000 }) {
      const offset = Number(cursor || 0);
      const folder = prefix.replace(/\/$/, '');
      const out: { key: string }[] = [];
      // a family's folder holds sub-folders (album/, family/, <person>/): list each level
      const walk = async (dir: string) => {
        const r = await fetch(`${base}/object/list/${bucket}`, { method: 'POST', headers: h({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefix: dir, limit: 1000, offset: 0 }) });
        const items = r.ok ? await r.json() as { name: string; id: string | null }[] : [];
        for (const it of items) { if (it.id) out.push({ key: `${dir}/${it.name}` }); else await walk(`${dir}/${it.name}`); }
      };
      await walk(folder);
      const page = out.slice(offset, offset + limit);
      return { objects: page, truncated: offset + limit < out.length, cursor: String(offset + limit) };
    },
  };
}
