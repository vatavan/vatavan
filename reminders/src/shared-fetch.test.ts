import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { forgetFamilies } from './shared';

const fams = [
  { id: '11111111-1111-1111-1111-111111111111', slug: 'sharma', name: 'Sharma', status: 'active', plan: 'family', community: 'hindi', old_slugs: ['sharmas'] },
  { id: '22222222-2222-2222-2222-222222222222', slug: 'rested', name: 'Rested', status: 'paused', plan: 'free', community: null, old_slugs: [] },
  { id: '33333333-3333-3333-3333-333333333333', slug: 'gone', name: 'Gone', status: 'closing', plan: 'free', community: null, old_slugs: [] },
];
const seen: { url: string; headers: Record<string, string> }[] = [];
function env() {
  return {
    SHARED: '1', BASE_DOMAIN: 'vatavan.com', SUPABASE_URL: 'https://db.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_x',
    ASSETS: { fetch: async (req: Request) => {
      const p = new URL(req.url).pathname;
      if (p === '/' || p === '/index.html') return new Response('<html><head><title>%FAMILY%</title></head><body></body></html>', { headers: { 'content-type': 'text/html' } });
      if (p === '/app.js') return new Response('console.log(1)', { headers: { 'content-type': 'text/javascript' } });
      return new Response('nope', { status: 404 });
    } },
  } as never;
}
afterEach(() => { vi.unstubAllGlobals(); forgetFamilies(); seen.length = 0; });
function stubFetch() {
  vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
    const req = new Request(input as string, init);
    seen.push({ url: req.url, headers: Object.fromEntries(req.headers) });
    if (req.url.endsWith('/rpc/families_for_worker')) return new Response(JSON.stringify(fams), { headers: { 'content-type': 'application/json' } });
    return new Response('[]', { headers: { 'content-type': 'application/json' } });
  });
}

describe('one Worker for every family', () => {
  it('serves each family its own page, with its name filled in', async () => {
    stubFetch();
    const r = await worker.fetch(new Request('https://sharma.vatavan.com/'), env());
    const html = await r.text();
    expect(r.status).toBe(200);
    expect(html).toContain('<title>Sharma</title>');
    expect(html).toContain('"siteUrl":"https://sharma.vatavan.com"');
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });
  it('sends an old address to the new one, keeps the path', async () => {
    stubFetch();
    const r = await worker.fetch(new Request('https://sharmas.vatavan.com/privacy.html?x=1'), env());
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('https://sharma.vatavan.com/privacy.html?x=1');
  });
  it('knows nothing of unknown or closed families', async () => {
    stubFetch();
    expect((await worker.fetch(new Request('https://nobody.vatavan.com/'), env())).status).toBe(404);
    expect((await worker.fetch(new Request('https://gone.vatavan.com/'), env())).status).toBe(410);
  });
  it('passes /api to the database with this family named, never the browser\'s choice', async () => {
    stubFetch();
    const r = await worker.fetch(new Request('https://sharma.vatavan.com/api/rest/v1/persons?select=id', {
      headers: { origin: 'https://sharma.vatavan.com', 'x-fam-family': '22222222-2222-2222-2222-222222222222' } }), env());
    expect(r.status).toBe(200);
    const call = seen.find((s) => s.url.startsWith('https://db.supabase.co/rest/v1/persons'))!;
    expect(call.headers['x-fam-family']).toBe('11111111-1111-1111-1111-111111111111');
    expect(call.headers['x-fam-proxy']).toBeTruthy();
    expect(r.headers.get('access-control-allow-origin')).toBe('https://sharma.vatavan.com');
  });
  it('a resting family keeps sign-in but its records answer 402', async () => {
    stubFetch();
    const r = await worker.fetch(new Request('https://rested.vatavan.com/api/rest/v1/persons'), env());
    expect(r.status).toBe(402);
  });
  it('another family\'s site may not read this family\'s answers in a browser', async () => {
    stubFetch();
    const r = await worker.fetch(new Request('https://sharma.vatavan.com/api/rest/v1/persons', { headers: { origin: 'https://rested.vatavan.com' } }), env());
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
});
