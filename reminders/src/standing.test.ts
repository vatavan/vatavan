import { beforeEach, describe, expect, it } from 'vitest';
import { clean, forgetStanding, getStanding, isPaused, pausedResponse, slugOf, standing } from './standing';

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const HOSTED = { AUTH_BROKER: 'https://api.vatavan.com', STANDING_KEY: 'k', SUPABASE_URL: 'https://db.example.org', SUPABASE_SERVICE_KEY: 'sb_secret_one' };
/** answers is_admin with `admin`, and the plan with `plan`; records what was asked */
function fake(admin: unknown, plan: unknown, seen: { url: string; headers: Headers }[] = []) {
  return (async (url: string, init?: RequestInit) => {
    seen.push({ url: String(url), headers: new Headers(init?.headers) });
    return String(url).includes('/rpc/is_admin') ? json(admin) : json(plan);
  }) as unknown as typeof fetch;
}
const asAdmin = () => new Request('https://x/standing', { headers: { authorization: 'Bearer user-token' } });

describe('plan standing for hosted sites', () => {
  beforeEach(() => forgetStanding());
  it('reads the family address from the site address', () => {
    expect(slugOf('https://sharma.vatavan.com')).toBe('sharma');
  });
  it('says nothing for self-hosted families', async () => {
    const r = await standing(new Request('https://x/standing'), {});
    expect((await r.json()).state).toBe(null);
  });
  it('answers only this site\'s signed-in admins', async () => {
    const plan = { state: 'trial', trial_ends_at: '2026-12-10' };
    expect((await standing(new Request('https://x/standing'), HOSTED, fake(true, plan))).status).toBe(401);
    expect((await standing(asAdmin(), HOSTED, fake(false, plan))).status).toBe(401);
    const seen: { url: string; headers: Headers }[] = [];
    const r = await standing(asAdmin(), HOSTED, fake(true, plan, seen));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ state: 'trial', trial_ends_at: '2026-12-10', grace_ends_at: null, size: null, hold: false });
    // the database decided with the member's own session; Vatavan was asked with this site's key
    expect(seen[0].headers.get('authorization')).toBe('Bearer user-token');
    expect(seen[1].headers.get('x-standing-key')).toBe('k');
  });
  it('passes on only the state, dates, size and hold', () => {
    expect(clean({ state: 'active', size: 'clan', amount: 1499000 })).toEqual({ state: 'active', trial_ends_at: null, grace_ends_at: null, size: 'clan', hold: false });
    expect(clean({ state: 'active', size: 'huge' }).size).toBe(null);
    expect(clean({ state: 'hacked' }).state).toBe(null);
  });
  it('pauses only past grace, and never while payments are closed', () => {
    expect(isPaused(clean({ state: 'paused' }))).toBe(true);
    expect(isPaused(clean({ state: 'paused', hold: true }))).toBe(false);
    expect(isPaused(clean({ state: 'grace' }))).toBe(false);
  });
  it('keeps the last answer for 10 minutes and never pauses on a network error', async () => {
    let calls = 0;
    const once = (async () => { calls++; return json({ state: 'paused' }); }) as unknown as typeof fetch;
    expect((await getStanding(HOSTED, once, 0)).state).toBe('paused');
    await getStanding(HOSTED, once, 5 * 60_000);
    expect(calls).toBe(1);
    forgetStanding();
    const down = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(isPaused(await getStanding(HOSTED, down))).toBe(false);
  });
  it('tells the app the site is paused, with no family data', async () => {
    const r = pausedResponse('https://x');
    expect(r.status).toBe(402);
    expect(await r.json()).toEqual({ code: 'VATAVAN_PAUSED', message: 'VATAVAN_PAUSED' });
  });
});
