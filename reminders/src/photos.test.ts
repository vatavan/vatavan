import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { forgetFamilies } from './shared';

const A = '11111111-1111-1111-1111-111111111111', B2 = '22222222-2222-2222-2222-222222222222';
const fams = [
  { id: A, slug: 'sharma', name: 'Sharma', status: 'active', plan: 'family', community: 'hindi', old_slugs: [] },
  { id: B2, slug: 'iyer', name: 'Iyer', status: 'active', plan: 'family', community: 'tamil', old_slugs: [] },
];
const store = new Map<string, { body: ArrayBuffer; type: string }>();
const r2 = {
  async put(k: string, v: ArrayBuffer, o?: { httpMetadata?: { contentType?: string } }) { store.set(k, { body: v, type: o?.httpMetadata?.contentType || '' }); },
  async get(k: string) { const o = store.get(k); return o ? { body: new Response(o.body).body!, httpMetadata: { contentType: o.type }, size: o.body.byteLength } : null; },
  async head(k: string) { return store.get(k) || null; },
  async delete(ks: string | string[]) { for (const k of [ks].flat()) store.delete(k); },
};
const env = () => ({ SHARED: '1', BASE_DOMAIN: 'vatavan.com', SUPABASE_URL: 'https://db.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_x', PHOTOS: r2, ASSETS: { fetch: async () => new Response('') } }) as never;
let allow = true;
afterEach(() => { vi.unstubAllGlobals(); forgetFamilies(); store.clear(); allow = true; });
function stub() {
  vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
    const req = new Request(input as string, init);
    const fn = new URL(req.url).pathname.split('/').pop();
    const reply = (v: unknown, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { 'content-type': 'application/json' } });
    if (fn === 'families_for_worker') return reply(fams);
    const body = req.method === 'POST' ? await req.json() as { paths?: string[]; p?: string } : {};
    if (fn === 'photo_access') return reply(allow ? body.paths : []);
    if (fn === 'photo_file_put') return reply(null);
    if (fn === 'photo_file_drop') return reply(allow ? body.paths : []);
    return reply([]);
  });
}
const auth = { authorization: 'Bearer eyJ.x.y', apikey: 'sb_publishable_x', origin: 'https://sharma.vatavan.com' };

describe('photos on the shared Worker', () => {
  it('stores a photo in the family\'s own folder, and gives back a short-lived link only that family\'s address opens', async () => {
    stub();
    const up = await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/upload?path=album/p1.jpg', { method: 'POST', body: new Uint8Array([1, 2, 3]), headers: { ...auth, 'content-type': 'image/jpeg' } }), env());
    expect(up.status).toBe(200);
    expect([...store.keys()]).toEqual([`${A}/album/p1.jpg`]);
    const sign = await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/sign', { method: 'POST', body: JSON.stringify({ paths: ['album/p1.jpg'] }), headers: auth }), env());
    const link = (await sign.json() as { urls: Record<string, string> }).urls['album/p1.jpg'];
    expect(link).toMatch(/^https:\/\/sharma\.vatavan\.com\/api\/photos\/file\/album\/p1\.jpg\?e=\d+&s=[0-9a-f]{64}$/);
    const got = await worker.fetch(new Request(link), env());
    expect(got.status).toBe(200);
    expect(got.headers.get('content-security-policy')).toContain('sandbox');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    // the same link on another family's address opens nothing
    const other = await worker.fetch(new Request(link.replace('sharma.', 'iyer.')), env());
    expect(other.status).toBe(404);
    // a tampered or expired link opens nothing
    expect((await worker.fetch(new Request(link.replace(/s=([0-9a-f])/, (_m, c: string) => `s=${c === '0' ? '1' : '0'}`)), env())).status).toBe(404);   // always a different first character
    expect((await worker.fetch(new Request(link.replace(/e=\d+/, 'e=1000')), env())).status).toBe(404);
  });
  it('refuses what the database refuses, and never touches another family\'s folder', async () => {
    stub();
    store.set(`${B2}/album/theirs.jpg`, { body: new Uint8Array([9]).buffer, type: 'image/jpeg' });
    allow = false;
    const up = await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/upload?path=album/p2.jpg', { method: 'POST', body: new Uint8Array([1]), headers: { ...auth, 'content-type': 'image/jpeg' } }), env());
    expect(up.status).toBe(403);
    allow = true;
    const rm = await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/remove', { method: 'POST', body: JSON.stringify({ paths: ['album/theirs.jpg'] }), headers: auth }), env());
    expect(rm.status).toBe(200);
    expect(store.has(`${B2}/album/theirs.jpg`)).toBe(true);   // removing in family one only ever touches family one's folder
    expect((await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/upload?path=../x.jpg', { method: 'POST', body: new Uint8Array([1]), headers: { ...auth, 'content-type': 'image/jpeg' } }), env())).status).toBe(400);
    expect((await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/upload?path=album/x.html', { method: 'POST', body: new Uint8Array([1]), headers: { ...auth, 'content-type': 'text/html' } }), env())).status).toBe(415);
  });
  it('needs a signed-in member', async () => {
    stub();
    const r = await worker.fetch(new Request('https://sharma.vatavan.com/api/photos/sign', { method: 'POST', body: JSON.stringify({ paths: ['album/p1.jpg'] }) }), env());
    expect(r.status).toBe(401);
  });
});
