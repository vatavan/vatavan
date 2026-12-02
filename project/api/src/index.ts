// Pass-through to the vatavan Edge Function. Only the paths the site uses, only POST/OPTIONS, small bodies.
// The function itself checks origins, input and the admin password; this adds the visitor's address for rate limits.
interface Env { FUNCTION_URL?: string }
const FUNCTION_URL = 'https://hpabuhhqdguxyfjwoxik.supabase.co/functions/v1/vatavan';
// every answer: no sniffing, no referrer, never cached, never framed, HTTPS only
const SECURITY: Record<string, string> = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
  'x-frame-options': 'DENY', 'strict-transport-security': 'max-age=31536000; includeSubDomains', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
const ALLOWED = new Set(['https://vatavan.com', 'https://www.vatavan.com', 'http://localhost:4179', 'http://localhost:5173']);
const PATHS = new Set(['/view', '/signup', '/step', '/forget', '/admin/claim', '/admin/stats', '/address', '/family/start', '/family/status']);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!PATHS.has(url.pathname) || !['POST', 'OPTIONS'].includes(req.method)) return new Response('Not found', { status: 404, headers: SECURITY });
    // only the Vatavan site (or a server check with no Origin) may call this
    const origin = req.headers.get('origin');
    if (origin && !ALLOWED.has(origin)) return new Response('Not allowed', { status: 403, headers: SECURITY });
    const body = req.method === 'POST' ? await req.text() : undefined;
    if (body && body.length > 4000) return new Response('Too large', { status: 413 });
    const headers = new Headers();
    for (const h of ['content-type', 'origin', 'access-control-request-method', 'access-control-request-headers']) {
      const v = req.headers.get(h); if (v) headers.set(h, v);
    }
    headers.set('x-forwarded-for', req.headers.get('cf-connecting-ip') || '');
    const res = await fetch((env.FUNCTION_URL || FUNCTION_URL) + url.pathname, { method: req.method, headers, body });
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(SECURITY)) out.set(k, v);
    return new Response(res.body, { status: res.status, headers: out });
  },
};
