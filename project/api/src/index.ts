// Pass-through to the vatavan Edge Function. Only the paths the site uses, only POST/OPTIONS, small bodies.
// The function itself checks origins, input and the admin password; this adds the visitor's address for rate limits.
import { handleOAuth, isProvider, type OAuthEnv } from './oauth';
import { publicJwk } from './broker.ts';
interface Limiter { limit(o: { key: string }): Promise<{ success: boolean }> }
// Cloudflare rate limits (wrangler.toml [[ratelimits]]), per visitor address and kept across all of Cloudflare's machines:
// FORM_LIMIT for sign-ups, addresses, "build our website", sign-in starts and admin; READ_LIMIT for everything else.
interface Env extends OAuthEnv { FUNCTION_URL?: string; FORM_LIMIT?: Limiter; READ_LIMIT?: Limiter }
const FORMS = new Set(['/signup', '/signup/code', '/signup/confirm', '/forget', '/admin/claim', '/admin/stats', '/admin/requeue', '/admin/community', '/closing/upload-urls', '/family/delete/code', '/family/delete', '/address', '/family/start', '/billing/subscribe', '/billing/cancel']);
async function tooMany(env: Env, req: Request, path: string): Promise<boolean> {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const form = FORMS.has(path) || path.endsWith('/start');
  const lim = form ? env.FORM_LIMIT : env.READ_LIMIT;
  if (!lim) return false;
  try { return !(await lim.limit({ key: (form ? 'f:' : 'r:') + ip })).success; } catch { return false; }
}
const slowDown = () => new Response(JSON.stringify({ error: 'Too many tries. Please wait a minute and try again.' }), { status: 429, headers: { ...SECURITY, 'content-type': 'application/json', 'retry-after': '60' } });
const FUNCTION_URL = 'https://hpabuhhqdguxyfjwoxik.supabase.co/functions/v1/vatavan';
// every answer: no sniffing, no referrer, never cached, never framed, HTTPS only
const SECURITY: Record<string, string> = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
  'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000; includeSubDomains', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
const ALLOWED = new Set(['https://vatavan.com', 'https://www.vatavan.com']);
// proves to the function that a call came through here (it refuses public calls without it); derived from the shared SIGNUP_KEY
async function helperKey(signupKey: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('vatavan-helper:' + signupKey));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const PATHS = new Set(['/view', '/signup', '/signup/code', '/signup/confirm', '/step', '/forget', '/admin/claim', '/admin/stats', '/admin/requeue', '/admin/community', '/closing/upload-urls', '/address', '/family/start', '/family/status', '/family/standing', '/billing/subscribe', '/billing/confirm', '/billing/cancel']);   // Razorpay's webhook goes to the function directly; /provision/next and /progress are not public: the build job calls the function directly

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // the shared sign-in's public key, read by each family site's build (src/broker.ts)
    if (url.pathname === '/oauth/broker-key' && req.method === 'GET') {
      if (!env.SIGNUP_KEY) return new Response('Not ready', { status: 503, headers: SECURITY });
      return new Response(JSON.stringify(await publicJwk(env.SIGNUP_KEY)), { headers: { ...SECURITY, 'content-type': 'application/json', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' } });
    }
    // Continue with Google / Microsoft / Yahoo (src/oauth.ts): page visits, not API calls
    const o = url.pathname.match(/^\/oauth\/([a-z]+)\/(start|callback)$/);
    if (o && req.method === 'GET' && isProvider(o[1])) {
      if (await tooMany(env, req, url.pathname)) return new Response('Too many tries. Please wait a minute, then go back and try again.', { status: 429, headers: { ...SECURITY, 'retry-after': '60' } });
      const res = await handleOAuth(req, env, o[1], o[2], env.FUNCTION_URL || FUNCTION_URL);
      const out = new Headers(res.headers);
      for (const [k, v] of Object.entries(SECURITY)) if (!out.has(k)) out.set(k, v);
      return new Response(null, { status: res.status, headers: out });
    }
    // a closed family's records (30 days): a page of their photographs and files, behind a long random link
    const dl = url.pathname.match(/^\/download\/([a-f0-9]{64})(?:\/(\d{1,5}))?$/);
    if (dl && req.method === 'GET') {
      if (await tooMany(env, req, '/download')) return slowDown();
      const headers = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': req.headers.get('cf-connecting-ip') || '' });
      if (env.SIGNUP_KEY) headers.set('x-vatavan-helper', await helperKey(env.SIGNUP_KEY));
      const res = await fetch((env.FUNCTION_URL || FUNCTION_URL) + '/download', { method: 'POST', headers,
        body: JSON.stringify({ token: dl[1], n: dl[2] === undefined ? null : Number(dl[2]), save: url.searchParams.get('save') === '1' }) });
      const out = new Headers();
      for (const h of ['content-type', 'content-disposition']) { const v = res.headers.get(h); if (v) out.set(h, v); }
      for (const [k, v] of Object.entries(SECURITY)) out.set(k, v);
      out.set('cache-control', 'private, no-store');
      // the page shows its own pictures and nothing else
      out.set('content-security-policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      return new Response(res.body, { status: res.status, headers: out });
    }
    if (!PATHS.has(url.pathname) || !['POST', 'OPTIONS'].includes(req.method)) return new Response('Not found', { status: 404, headers: SECURITY });
    // only the Vatavan site (or a server check with no Origin) may call this
    const origin = req.headers.get('origin');
    if (origin && !ALLOWED.has(origin)) return new Response('Not allowed', { status: 403, headers: SECURITY });
    if (req.method === 'POST' && await tooMany(env, req, url.pathname)) return slowDown();
    const body = req.method === 'POST' ? await req.text() : undefined;
    if (body && body.length > 4000) return new Response('Too large', { status: 413, headers: SECURITY });
    const headers = new Headers();
    for (const h of ['content-type', 'origin', 'access-control-request-method', 'access-control-request-headers', 'x-standing-key']) {
      const v = req.headers.get(h); if (v) headers.set(h, v);
    }
    headers.set('x-forwarded-for', req.headers.get('cf-connecting-ip') || '');
    if (env.SIGNUP_KEY) headers.set('x-vatavan-helper', await helperKey(env.SIGNUP_KEY));
    const res = await fetch((env.FUNCTION_URL || FUNCTION_URL) + url.pathname, { method: req.method, headers, body });
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(SECURITY)) out.set(k, v);
    return new Response(res.body, { status: res.status, headers: out });
  },
};
