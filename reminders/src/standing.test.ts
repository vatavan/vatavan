import { describe, expect, it } from 'vitest';
import { slugOf, standing } from './standing';

describe('plan standing for hosted sites', () => {
  it('reads the family address from the site address', () => {
    expect(slugOf('https://sharma.vatavan.com')).toBe('sharma');
  });
  it('says nothing for self-hosted families', async () => {
    const r = await standing(new Request('https://x/standing'), {});
    expect(await r.json()).toEqual({ state: null });
  });
  it('passes on only the state, dates and plan size', async () => {
    const fake = (async () => new Response(JSON.stringify({ state: 'trial', trial_ends_at: '2026-12-10', secret: 'no' }))) as unknown as typeof fetch;
    const r = await standing(new Request('https://x/standing'), { AUTH_BROKER: 'https://api.vatavan.com' }, fake);
    expect(await r.json()).toEqual({ state: 'trial', trial_ends_at: '2026-12-10', grace_ends_at: null, size: null });
    const paid = (async () => new Response(JSON.stringify({ state: 'active', size: 'medium', amount: 799000 }))) as unknown as typeof fetch;
    expect(await (await standing(new Request('https://x/standing'), { AUTH_BROKER: 'https://api.vatavan.com' }, paid)).json()).toEqual({ state: 'active', trial_ends_at: null, grace_ends_at: null, size: 'medium' });
    const odd = (async () => new Response(JSON.stringify({ state: 'active', size: 'huge' }))) as unknown as typeof fetch;
    expect((await (await standing(new Request('https://x/standing'), { AUTH_BROKER: 'https://api.vatavan.com' }, odd)).json()).size).toBe(null);
  });
  it('treats anything unexpected as nothing to show', async () => {
    const fake = (async () => new Response(JSON.stringify({ state: 'hacked' }))) as unknown as typeof fetch;
    const r = await standing(new Request('https://x/standing'), { AUTH_BROKER: 'https://api.vatavan.com' }, fake);
    expect((await r.json()).state).toBe(null);
  });
});
