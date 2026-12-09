import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendEmailHook, verifyHook } from './hook';
import { forgetFamilies } from './shared';

const SECRET = 'v1,whsec_' + btoa('a-test-secret-of-some-length!!');
async function sign(body: string, id = 'msg_1', ts = String(Math.floor(Date.now() / 1000))) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('a-test-secret-of-some-length!!'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': 'v1,' + btoa(String.fromCharCode(...mac)) };
}
const fams = [{ id: '11111111-1111-1111-1111-111111111111', slug: 'sharma', name: 'Sharma', status: 'active', plan: 'family', community: 'hindi', old_slugs: [] }];
const env = { SHARED: '1', BASE_DOMAIN: 'vatavan.com', SUPABASE_URL: 'https://db.supabase.co', SUPABASE_SERVICE_KEY: 'sb_secret_x', RESEND_API_KEY: 're_x', SEND_EMAIL_HOOK_SECRET: SECRET };
afterEach(() => { vi.unstubAllGlobals(); forgetFamilies(); });

describe('sign-in emails for every family', () => {
  it('only accepts calls signed with the hook secret, recently', async () => {
    const body = '{"x":1}';
    const h = await sign(body);
    expect(await verifyHook(SECRET, h['webhook-id'], h['webhook-timestamp'], h['webhook-signature'], body)).toBe(true);
    expect(await verifyHook(SECRET, h['webhook-id'], h['webhook-timestamp'], h['webhook-signature'], body + ' ')).toBe(false);
    const old = await sign(body, 'msg_1', String(Math.floor(Date.now() / 1000) - 3600));
    expect(await verifyHook(SECRET, old['webhook-id'], old['webhook-timestamp'], old['webhook-signature'], body)).toBe(false);
    expect(await verifyHook('', h['webhook-id'], h['webhook-timestamp'], h['webhook-signature'], body)).toBe(false);
  });
  it('sends the sign-in link as the family whose site asked, back to that site', async () => {
    const sent: { from: string; to: string[]; subject: string; html: string }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
      const req = new Request(input as string, init);
      if (req.url.includes('api.resend.com')) { sent.push(await req.json() as never); return new Response('{"id":"x"}'); }
      return new Response(JSON.stringify(fams), { headers: { 'content-type': 'application/json' } });
    });
    const body = JSON.stringify({ user: { email: 'asha@x.in' }, email_data: { token: '482915', token_hash: 'abc123', redirect_to: 'https://sharma.vatavan.com/', email_action_type: 'magiclink' } });
    const r = await sendEmailHook(new Request('https://w/hooks/send-email', { method: 'POST', body, headers: await sign(body) }), env as never);
    expect(r.status).toBe(200);
    expect(sent[0].from).toMatch(/^Sharma </);
    expect(sent[0].to).toEqual(['asha@x.in']);
    expect(sent[0].html).toContain('https://sharma.vatavan.com/#/auth?token_hash=abc123&amp;type=email'.replace('&amp;', '&'));
    expect(sent[0].html).toContain('482915');            // the code to type when the link breaks
    expect(sent[0].text).toContain('482915');
  });
  it('a family on its own domain gets links to that domain, from its own sender (0073)', async () => {
    const own = [{ ...fams[0], domain: 'sharmafamily.in', email_from: 'family@sharmafamily.in', admin_name: 'Asha Sharma' }];
    const sent: { from: string; html: string }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
      const req = new Request(input as string, init);
      if (req.url.includes('api.resend.com')) { sent.push(await req.json() as never); return new Response('{"id":"x"}'); }
      return new Response(JSON.stringify(own), { headers: { 'content-type': 'application/json' } });
    });
    for (const redirect of ['https://sharmafamily.in/', 'https://sharma.vatavan.com/']) {
      const body = JSON.stringify({ user: { email: 'asha@x.in' }, email_data: { token_hash: 'abc', redirect_to: redirect, email_action_type: 'magiclink' } });
      expect((await sendEmailHook(new Request('https://w/hooks/send-email', { method: 'POST', body, headers: await sign(body) }), env as never)).status).toBe(200);
    }
    expect(sent[0].from).toBe('Sharma <family@sharmafamily.in>');
    expect(sent[0].html).toContain('https://sharmafamily.in/#/auth?token_hash=abc');
    expect(sent[1].html).toContain('https://sharma.vatavan.com/#/auth?token_hash=abc');   // asked from its Vatavan address: back there
  });
  it('refuses unsigned calls and unknown sites', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(fams), { headers: { 'content-type': 'application/json' } }));
    const body = JSON.stringify({ user: { email: 'a@x.in' }, email_data: { token_hash: 't', redirect_to: 'https://evil.example/' } });
    expect((await sendEmailHook(new Request('https://w/h', { method: 'POST', body }), env as never)).status).toBe(401);
    expect((await sendEmailHook(new Request('https://w/h', { method: 'POST', body, headers: await sign(body) }), env as never)).status).toBe(400);
  });
});
