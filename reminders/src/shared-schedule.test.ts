import { afterEach, describe, expect, it, vi } from 'vitest';
import { sharedSchedule } from './index';
import { forgetFamilies } from './shared';

const A = '11111111-1111-1111-1111-111111111111', Bid = '22222222-2222-2222-2222-222222222222';
const fams = [
  { id: A, slug: 'sharma', name: 'Sharma', status: 'active', plan: 'family', community: 'hindi', old_slugs: [] },
  { id: Bid, slug: 'iyer', name: 'Iyer', status: 'active', plan: 'free', community: 'tamil', old_slugs: [] },
];
afterEach(() => { vi.unstubAllGlobals(); forgetFamilies(); });

describe('the shared Worker\'s jobs', () => {
  it('sends each family\'s emails as that family, asking the database about that family only', async () => {
    const emails: { from: string; to: string[]; subject: string; html: string }[] = [];
    const asked: { fn: string; family?: string }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
      const req = new Request(input as string, init);
      const fam = req.headers.get('x-fam-family') || undefined;
      if (req.url.includes('api.resend.com')) {
        const b = await req.json() as unknown;
        for (const m of (Array.isArray(b) ? b : [b]) as typeof emails) emails.push(m);
        return new Response(JSON.stringify({ id: 'x', data: [] }));
      }
      const fn = new URL(req.url).pathname.split('/').pop()!;
      asked.push({ fn, family: fam });
      const reply = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
      if (fn === 'families_for_worker') return reply(fams);
      if (fn === 'families_with_work') return reply([{ family_id: A, push: 0, emails: 1 }, { family_id: Bid, push: 0, emails: 1 }]);
      if (fn === 'welcome_due') return reply([{ user_id: fam === A ? 'u-a' : 'u-b', email: fam === A ? 'asha@x.in' : 'bala@x.in', given_name: fam === A ? 'Asha' : 'Bala', invited_by_name: null, admins: '', people: 3 }]);
      return reply([]);
    });
    const log = await sharedSchedule(new Date('2026-12-05T10:00:00Z'), { SHARED: '1', BASE_DOMAIN: 'vatavan.com', SUPABASE_URL: 'https://db.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_x', RESEND_API_KEY: 're_x' } as never);
    expect(log.some((l) => /failed/.test(l))).toBe(false);
    const asha = emails.find((e) => e.to.includes('asha@x.in'))!, bala = emails.find((e) => e.to.includes('bala@x.in'))!;
    expect(asha.from).toMatch(/^Sharma </);
    expect(bala.from).toMatch(/^Iyer </);
    expect(asha.html).toContain('sharma.vatavan.com');
    expect(asha.html).not.toContain('iyer.vatavan.com');
    expect(bala.html).toContain('iyer.vatavan.com');
    // the family list and the work list are asked without a family; every family's own call names it
    expect(asked.filter((a) => a.fn === 'families_for_worker' || a.fn === 'families_with_work').every((a) => !a.family)).toBe(true);
    expect(asked.filter((a) => a.fn === 'welcome_due').map((a) => a.family).sort()).toEqual([A, Bid]);
    expect(asked.filter((a) => a.fn === 'welcome_sent').map((a) => a.family).sort()).toEqual([A, Bid]);
  });
});
