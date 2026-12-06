import { describe, it, expect } from 'vitest';
import { importPhotos } from './import';

const FID = '11111111-2222-3333-4444-555555555555';
function store(keys: string[] = []) {
  const files = new Map<string, ArrayBuffer>(keys.map((k) => [k, new ArrayBuffer(1)]));
  return {
    files,
    async put(k: string, v: ArrayBuffer) { files.set(k, v); },
    async get() { return null; }, async head() { return null; }, async delete() {},
    async list({ prefix }: { prefix: string }) { return { objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
  };
}
const env = (photos: ReturnType<typeof store>, extra = {}) => ({
  SUPABASE_URL: 'https://shared.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_shared', PHOTOS: photos as never,
  IMPORT_FAMILY: FID, IMPORT_FROM_URL: 'https://oldfamily.supabase.co', IMPORT_FROM_KEY: 'sb_secret_old', ...extra,
});
function fake(paths: string[], seen: { url: string; key: string }[], fail: string[] = []) {
  return (async (url: string, init?: RequestInit) => {
    const key = (init?.headers as Record<string, string>)?.apikey;
    seen.push({ url, key });
    if (url.includes('/rest/v1/photo_files')) return new Response(JSON.stringify(paths.map((path) => ({ path }))));
    if (fail.some((f) => url.endsWith(f))) return new Response('no', { status: 404 });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } });
  }) as typeof fetch;
}

describe('importPhotos', () => {
  it('copies only the missing files, under the family id, with the old key', async () => {
    const s = store([`${FID}/album/a.jpg`]), seen: { url: string; key: string }[] = [];
    const log = await importPhotos(env(s), 40, fake(['album/a.jpg', 'album/b.jpg', 'family/c.jpg'], seen));
    expect([...s.files.keys()].sort()).toEqual([`${FID}/album/a.jpg`, `${FID}/album/b.jpg`, `${FID}/family/c.jpg`]);
    const src = seen.filter((x) => x.url.startsWith('https://oldfamily'));
    expect(src.map((x) => x.url)).toEqual(['https://oldfamily.supabase.co/storage/v1/object/photos/album/b.jpg', 'https://oldfamily.supabase.co/storage/v1/object/photos/family/c.jpg']);
    expect(src.every((x) => x.key === 'sb_secret_old')).toBe(true);
    expect(seen[0].key).toBe('sb_secret_shared');
    expect(log[0]).toBe('photo import: 2 copied, 0 failed, 0 still to copy of 3');
    expect(log.join()).not.toContain('album');
  });
  it('stops at max per run and counts failures', async () => {
    const s = store(), seen: { url: string; key: string }[] = [];
    const log = await importPhotos(env(s), 2, fake(['album/1.jpg', 'album/2.jpg', 'album/3.jpg'], seen, ['album/1.jpg']));
    expect(s.files.size).toBe(1);
    expect(log[0]).toBe('photo import: 1 copied, 1 failed, 2 still to copy of 3');
  });
  it('says so when everything is in place', async () => {
    const s = store([`${FID}/album/a.jpg`]);
    expect(await importPhotos(env(s), 40, fake(['album/a.jpg'], []))).toEqual(['photo import: all 1 file(s) are in place']);
  });
  it('skips odd paths and does nothing without its settings', async () => {
    const s = store(), seen: { url: string; key: string }[] = [];
    await importPhotos(env(s), 40, fake(['../x/y.jpg', 'a/b/c.jpg'], seen));
    expect(s.files.size).toBe(0);
    for (const bad of [{ IMPORT_FAMILY: '' }, { IMPORT_FROM_URL: 'https://evil.example.com' }, { IMPORT_FROM_KEY: '' }]) {
      const calls: { url: string; key: string }[] = [];
      expect(await importPhotos(env(store(), bad), 40, fake(['album/a.jpg'], calls))).toEqual([]);
      expect(calls).toEqual([]);
    }
  });
});
