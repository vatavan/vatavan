import { describe, expect, it } from 'vitest';
import { oauth } from './oauth';
import { siteFor, type FamilyRow } from './shared';
import { withFamily } from './site';

// A shared family with its own domain (0073): Google/Microsoft/Yahoo sign-in can only come back to <slug>.<base>,
// so a sign-in started on the family's own domain begins at its Vatavan address and returns to the domain.
const row: FamilyRow = { id: '33333333-3333-3333-3333-333333333333', slug: 'raman', name: 'Raman', status: 'active', plan: 'lifetime',
  community: null, old_slugs: [], domain: 'ramanfamily.in' };
const plain: FamilyRow = { ...row, id: '44444444-4444-4444-4444-444444444444', slug: 'sharma', domain: null };
const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'server-key-for-tests', BASE_DOMAIN: 'vatavan.com',
  AUTH_BROKER: 'https://api.vatavan.com', BROKER_PUBLIC_KEY: 'x' } as Parameters<typeof oauth>[1];

const start = (f: FamilyRow, url: string) => withFamily(siteFor(f, env as never), () => oauth(new Request(url), env));

describe('brokered sign-in for a family on its own domain', () => {
  it('starts on the Vatavan address, remembering to come back to the own domain', async () => {
    const r = await start(row, 'https://ramanfamily.in/oauth/google/start?return=https://ramanfamily.in/');
    expect(r.status).toBe(302);
    const to = new URL(r.headers.get('Location')!);
    expect(to.origin + to.pathname).toBe('https://raman.vatavan.com/api/oauth/google/start');
    expect(to.searchParams.get('return')).toBe('https://ramanfamily.in');
    expect(r.headers.get('Set-Cookie')).toBeNull();
  });
  it('from the Vatavan address it goes to the shared sign-in for this family, cookie on that address', async () => {
    const r = await start(row, 'https://raman.vatavan.com/oauth/google/start?return=https://ramanfamily.in');
    const to = new URL(r.headers.get('Location')!);
    expect(to.origin).toBe('https://api.vatavan.com');
    expect(to.searchParams.get('site')).toBe('raman');
    expect(to.searchParams.get('shape')).toBe('api');
    expect(r.headers.get('Set-Cookie')).toMatch(/^fam_oauth_broker=.+; Path=\/api\/oauth\/broker;/);
  });
  it('a family without its own domain is unchanged', async () => {
    const r = await start(plain, 'https://sharma.vatavan.com/oauth/yahoo/start?return=https://sharma.vatavan.com');
    const to = new URL(r.headers.get('Location')!);
    expect(to.origin).toBe('https://api.vatavan.com');
    expect(to.searchParams.get('site')).toBe('sharma');
  });
  it('never sends the person to an address that is not the family\'s', async () => {
    const r = await start(row, 'https://ramanfamily.in/oauth/google/start?return=https://evil.example/');
    expect(new URL(r.headers.get('Location')!).searchParams.get('return')).toBe('https://ramanfamily.in');
  });
});
