import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { makeClient } from './sbclient';

// The slim client must send exactly what supabase-js sends (same addresses, methods, headers, bodies),
// signed in and signed out, so the proxy and row-level security can't tell them apart.
const URL_ = 'https://api.example.test';
const KEY = 'sb_publishable_testkey';
const KEY_NAME = 'fam-auth';
type Req = { url: string; method: string; headers: Record<string, string>; body: string | null };

function memory(session?: object) {
  const m = new Map<string, string>(session ? [[KEY_NAME, JSON.stringify(session)]] : []);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const session = () => ({
  access_token: 'user.jwt.token', refresh_token: 'r1', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'a@b.c', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' },
});

let seen: Req[] = [];
beforeEach(() => {
  seen = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const h: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => { if (k !== 'x-client-info') h[k] = v; });
    const body = init?.body == null ? null : typeof init.body === 'string' ? init.body : `[${(init.body as object).constructor.name}]`;
    seen.push({ url: String(input), method: init?.method || 'GET', headers: h, body });
    const json = String(input).includes('/sign') ? [{ signedURL: '/x', path: 'a.jpg' }] : String(input).includes('/storage/') ? { Key: 'photos/a.jpg', Id: '1' } : [];
    return new Response(JSON.stringify(json), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
});
afterEach(() => vi.unstubAllGlobals());

const opts = (s?: object) => ({ persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce' as const, storageKey: KEY_NAME, storage: memory(s) });

/** the same calls the website makes */
async function exercise(c: { from: (t: string) => any; rpc: (f: string, a?: Record<string, unknown>) => any; storage: any }) {
  await c.from('persons').select('id,given_name').order('sort_key').range(0, 999);
  await c.from('threads').insert({ title: 'Hello', body: 'x' }).select().single();
  await c.from('reactions').delete().eq('id', 'r1');
  await c.rpc('heartbeat');
  await c.rpc('dm_open', { other: 'P1' });
  await c.storage.from('photos').upload('album/a.jpg', new Blob(['x'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
  await c.storage.from('photos').createSignedUrls(['album/a.jpg'], 600);
  await c.storage.from('photos').remove(['album/a.jpg']);
}

async function compare(s?: object) {
  const official = createClient(URL_, KEY, { auth: opts(s) });
  await official.auth.getSession();
  seen = [];
  await exercise(official);
  const a = seen;

  const slim = makeClient(URL_, KEY, opts(s));
  await slim.auth.getSession();
  seen = [];
  await exercise(slim);
  return { official: a, slim: seen };
}

describe('slim Supabase client', () => {
  it('sends the same requests as supabase-js when signed in', async () => {
    const { official, slim } = await compare(session());
    expect(slim.length).toBe(8);
    expect(slim).toEqual(official);
    expect(slim[0].headers.authorization).toBe('Bearer user.jwt.token');
    expect(slim[0].headers.apikey).toBe(KEY);
  });

  it('sends the same requests as supabase-js when signed out', async () => {
    const { official, slim } = await compare();
    expect(slim).toEqual(official);
    expect(slim[3].headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('sign-in steps go to the same auth addresses with the same headers', async () => {
    const run = async (c: { auth: any }) => {
      seen = [];
      await c.auth.signInWithOtp({ email: 'a@b.c', options: { shouldCreateUser: true } }).catch(() => {});
      await c.auth.verifyOtp({ token_hash: 'th', type: 'email' }).catch(() => {});
      return seen.map((r) => ({ ...r, body: r.body && JSON.parse(r.body).code_challenge ? '[pkce]' : r.body }));
    };
    const a = await run(createClient(URL_, KEY, { auth: opts() }));
    const b = await run(makeClient(URL_, KEY, opts()));
    expect(b.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });
});
