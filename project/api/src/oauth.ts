/**
 * "Continue with Google / Microsoft / Yahoo" for signing up on vatavan.com. The code flow runs here on
 * api.vatavan.com (supabase.co is blocked by some Indian providers, and the site loads no third-party scripts):
 *   GET /oauth/<p>/start?consent=1&family=…&community=…  → the provider's sign-in page (state + nonce in a signed cookie)
 *   GET /oauth/<p>/callback                              → code → ID token with our app secret; issuer, audience, nonce,
 *       expiry and a verified email are checked; then the sign-up function is asked (server key) for this email's
 *       sign-up, and the browser goes back to https://vatavan.com/#signedin/<token>/<name>.
 * Microsoft: personal accounts only (their email is verified); work/school accounts are refused.
 * Nothing about the person is kept here; the cookie lives 10 minutes and is cleared on return.
 */
import { signAssertion, familySite, familyHelper, SLUG } from './broker.ts';
export interface OAuthEnv {
  FUNCTION_URL?: string;
  STATE_KEY?: string; SIGNUP_KEY?: string;
  GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string;
  MS_CLIENT_ID?: string; MS_CLIENT_SECRET?: string;
  YAHOO_CLIENT_ID?: string; YAHOO_CLIENT_SECRET?: string;
}
export const SITE = 'https://vatavan.com';
const API = 'https://api.vatavan.com';
const MSA_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';   // Microsoft's tenant for personal accounts
const YAHOO_DOMAINS = /@(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com|myyahoo\.com)$/i;

export type P = 'google' | 'microsoft' | 'yahoo';
const PROVIDERS: Record<P, { authorize: string; token: string; issuer: (iss: string) => boolean; id: (e: OAuthEnv) => string | undefined;
  secret: (e: OAuthEnv) => string | undefined; extra?: Record<string, string>; auth: 'body' | 'basic' }> = {
  google: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    issuer: (iss) => iss === 'https://accounts.google.com' || iss === 'accounts.google.com',
    id: (e) => e.GOOGLE_CLIENT_ID, secret: (e) => e.GOOGLE_CLIENT_SECRET, extra: { prompt: 'select_account' }, auth: 'body' },
  microsoft: { authorize: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
    issuer: (iss) => iss === `https://login.microsoftonline.com/${MSA_TENANT}/v2.0`,
    id: (e) => e.MS_CLIENT_ID, secret: (e) => e.MS_CLIENT_SECRET, extra: { prompt: 'select_account', response_mode: 'query' }, auth: 'body' },
  yahoo: { authorize: 'https://api.login.yahoo.com/oauth2/request_auth', token: 'https://api.login.yahoo.com/oauth2/get_token',
    issuer: (iss) => iss === 'https://api.login.yahoo.com', id: (e) => e.YAHOO_CLIENT_ID, secret: (e) => e.YAHOO_CLIENT_SECRET, auth: 'basic' },
};
export const isProvider = (p: string): p is P => p in PROVIDERS;

const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const rand = () => b64u(crypto.getRandomValues(new Uint8Array(24)));
// the cookie's signing key: STATE_KEY if set, else derived from SIGNUP_KEY (one secret to manage)
const key = (env: OAuthEnv) => crypto.subtle.importKey('raw', enc.encode('vatavan-oauth-state:' + (env.STATE_KEY || env.SIGNUP_KEY || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function seal(env: OAuthEnv, data: object) {
  const body = b64u(enc.encode(JSON.stringify(data)));
  return `${body}.${b64u(await crypto.subtle.sign('HMAC', await key(env), enc.encode(body)))}`;
}
async function unseal<T>(env: OAuthEnv, v?: string): Promise<T | null> {
  const [body, sig] = (v || '').split('.');
  if (!body || !sig) return null;
  return (await crypto.subtle.verify('HMAC', await key(env), unb64u(sig), enc.encode(body))) ? JSON.parse(new TextDecoder().decode(unb64u(body))) as T : null;
}
const cookie = (req: Request, name: string) => (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(name + '='))?.slice(name.length + 1);
export const claims = (idToken: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(unb64u(idToken.split('.')[1] || '')));

/** The verified email (and a display name) in an ID token from the token endpoint, or why it isn't acceptable. */
export function verified(p: P, c: Record<string, unknown>, clientId: string, nonce: string, now = Date.now() / 1000): { email: string; name: string } | { error: string } {
  if (!PROVIDERS[p].issuer(String(c.iss))) return { error: p === 'microsoft' ? 'work_account' : 'bad_issuer' };
  if (!(Array.isArray(c.aud) ? c.aud : [c.aud]).includes(clientId)) return { error: 'bad_audience' };
  if (typeof c.exp !== 'number' || c.exp < now - 60) return { error: 'expired' };
  if (c.nonce !== nonce) return { error: 'bad_nonce' };
  const email = String(c.email || (p === 'microsoft' ? c.preferred_username || '' : '')).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'no_email' };
  if (p === 'microsoft' && c.tid !== MSA_TENANT) return { error: 'work_account' };
  if (p === 'google' && c.email_verified !== true) return { error: 'unverified' };
  if (p === 'yahoo' && c.email_verified !== true && !(c.email_verified === undefined && YAHOO_DOMAINS.test(email))) return { error: 'unverified' };
  const name = String(c.name || [c.given_name, c.family_name].filter(Boolean).join(' ') || email.split('@')[0]).trim().slice(0, 120);
  return { email, name };
}

const back = (hash: string, extra: Record<string, string> = {}) =>
  new Response(null, { status: 302, headers: { location: `${SITE}/#${hash}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...extra } });
const fail = (code: string, p: P) => back(`signup?e=${code}`, { 'set-cookie': `vv_oauth_${p}=; Path=/oauth/${p}; Max-Age=0; Secure; HttpOnly; SameSite=Lax` });
const text = (v: string | null, max: number) => (v || '').trim().replace(/[\u0000-\u001f]/g, ' ').slice(0, max);

export async function handleOAuth(req: Request, env: OAuthEnv, p: P, action: string, fnUrl: string): Promise<Response> {
  const cfg = PROVIDERS[p], clientId = cfg.id(env), secret = cfg.secret(env);
  if (!clientId || !secret || !env.SIGNUP_KEY) return back('signup?e=not_ready');
  const url = new URL(req.url), cname = `vv_oauth_${p}`, redirectUri = `${API}/oauth/${p}/callback`;

  // a hosted family site's sign-in (src/broker.ts): ?site=<slug>&st=<its own request id>; errors go back to that site
  const site = url.searchParams.get('site') || '', siteSt = url.searchParams.get('st') || '';
  if (action === 'start' && site) {
    if (!SLUG.test(site) || !/^[A-Za-z0-9_-]{16,64}$/.test(siteSt)) return new Response('Not found', { status: 404 });
    const state = rand(), nonce = rand();
    const auth = new URL(cfg.authorize);
    for (const [k, v] of Object.entries({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: 'openid email profile', state, nonce, ...cfg.extra })) auth.searchParams.set(k, v);
    // shared sites (one Worker for every family) take the note at <slug>.<domain>/api; older hosted sites at <slug>-api.<domain>
    const shared = url.searchParams.get('shape') === 'api';
    const sealed = await seal(env, { state, nonce, site, st: siteSt, shared, exp: Date.now() + 10 * 60_000 });
    return new Response(null, { status: 302, headers: { location: auth.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      'set-cookie': `${cname}=${sealed}; Path=/oauth/${p}; Max-Age=600; Secure; HttpOnly; SameSite=Lax` } });
  }

  if (action === 'start') {
    if (url.searchParams.get('consent') !== '1') return back('signup?e=consent');
    const state = rand(), nonce = rand();
    const auth = new URL(cfg.authorize);
    for (const [k, v] of Object.entries({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: 'openid email profile', state, nonce, ...cfg.extra })) auth.searchParams.set(k, v);
    const sealed = await seal(env, { state, nonce, family: text(url.searchParams.get('family'), 120), community: text(url.searchParams.get('community'), 40), exp: Date.now() + 10 * 60_000 });
    return new Response(null, { status: 302, headers: { location: auth.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      'set-cookie': `${cname}=${sealed}; Path=/oauth/${p}; Max-Age=600; Secure; HttpOnly; SameSite=Lax` } });
  }

  // callback
  const st = await unseal<{ state: string; nonce: string; family?: string; community?: string; site?: string; st?: string; shared?: boolean; exp: number }>(env, cookie(req, cname));
  const clear = `${cname}=; Path=/oauth/${p}; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
  // a family site's sign-in that failed: back to that site's sign-in page with the reason it understands
  const siteFail = (slug: string, code: string) => new Response(null, { status: 302, headers: { location: `${familySite(slug)}/?error=access_denied&error_code=${encodeURIComponent(code)}`,
    'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'set-cookie': clear } });
  if (st?.site && SLUG.test(st.site)) {
    if (url.searchParams.get('error')) return siteFail(st.site, 'provider_cancelled');
    if (st.exp < Date.now() || st.state !== url.searchParams.get('state')) return siteFail(st.site, 'provider_expired');
  }
  if (url.searchParams.get('error')) return fail(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'provider', p);
  if (!st || st.exp < Date.now() || st.state !== url.searchParams.get('state')) return fail('expired', p);
  const code = url.searchParams.get('code');
  if (!code) return fail('provider', p);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId });
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (cfg.auth === 'basic') headers.authorization = `Basic ${btoa(`${clientId}:${secret}`)}`; else body.set('client_secret', secret);
  const tr = await fetch(cfg.token, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const tok = tr ? await tr.json().catch(() => ({})) as { id_token?: string } : {};
  if (!tok.id_token) return fail('provider', p);
  const v = verified(p, claims(tok.id_token), clientId, st.nonce);
  if (st.site) {
    if ('error' in v) return siteFail(st.site, v.error === 'work_account' ? 'provider_work_account' : 'provider_failed');
    // hand the family's own helper a 2-minute signed note; it signs the person in on its own database
    const note = await signAssertion(env.SIGNUP_KEY!, { aud: familySite(st.site), email: v.email, p, st: st.st || '' });
    return new Response(null, { status: 302, headers: { location: `${st.shared ? `${familySite(st.site)}/api` : familyHelper(st.site)}/oauth/broker/callback?a=${encodeURIComponent(note)}`,
      'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'set-cookie': clear } });
  }
  if ('error' in v) return fail(v.error, p);
  const r = await fetch(fnUrl + '/signup/verified', { method: 'POST', headers: { 'content-type': 'application/json', 'x-signup-key': env.SIGNUP_KEY },
    body: JSON.stringify({ name: v.name, email: v.email, family_name: st.family, community: st.community, provider: p }) }).catch(() => null);
  const out = r && r.ok ? await r.json().catch(() => ({})) as { token?: string } : {};
  if (!out.token) return fail('server', p);
  return back(`signedin/${out.token}/${b64u(enc.encode(v.name))}`, { 'set-cookie': `${cname}=; Path=/oauth/${p}; Max-Age=0; Secure; HttpOnly; SameSite=Lax` });
}
