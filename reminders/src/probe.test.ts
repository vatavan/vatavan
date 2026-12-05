import { describe, it, expect } from 'vitest';
import { probeSignal, noteProbe, PROBE_THRESHOLD } from './probe';

const req = (path: string, init: RequestInit = {}) => new Request('https://x-api.example' + path, init);
class MemCache { m = new Map<string, string>(); async match(r: Request) { const v = this.m.get(r.url); return v === undefined ? undefined : new Response(v); }
  async put(r: Request, res: Response) { this.m.set(r.url, await res.text()); } }

describe('cross-family probe alarm', () => {
  it('notices a forged family header and closed addresses, not normal reads', () => {
    expect(probeSignal(req('/rest/v1/persons', { headers: { 'x-fam-family': 'someone-else' } }), true)).toBe('sent its own family header');
    expect(probeSignal(req('/auth/v1/admin/users'), true)).toBe('asked for a closed address');
    expect(probeSignal(req('/storage/v1/object/list/photos', { method: 'POST' }), true)).toBe('asked for a closed address');
    expect(probeSignal(req('/rest/v1/persons?select=*'), true)).toBeNull();
    expect(probeSignal(req('/auth/v1/admin/users', { method: 'OPTIONS' }), true)).toBeNull();
  });
  it('records once, on the third try from the same visitor, without naming them', async () => {
    const cache = new MemCache() as unknown as Cache;
    const calls: string[] = [];
    const record = async (_j: string, _ok: boolean, d: string) => { calls.push(d); };
    const r = () => req('/auth/v1/admin/users', { headers: { 'cf-connecting-ip': '203.0.113.9', 'cf-ipcountry': 'IN' } });
    for (let i = 0; i < PROBE_THRESHOLD + 2; i++) await noteProbe(r(), 'asked for a closed address', 'demo.vatavan.com', record, cache);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('a signed-out visitor (IN)');
    expect(calls[0]).not.toContain('203.0.113.9');
  });
});
