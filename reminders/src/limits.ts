/**
 * Rate limits on our API address (security review M2, L3).
 *
 *  - Every request passed to Supabase counts against the signed-in person (or the IP address when signed out):
 *    at most 300 a minute per Cloudflare location. The site itself uses a few dozen when a page opens, so only
 *    a script copying data hits it. Photo downloads through already-signed links don't count.
 *  - Asking for a sign-in email (/auth/v1/otp and friends) allows 5 a minute per IP address. Supabase's own
 *    per-IP limits can't tell relatives apart (every request reaches it from this Worker), so this is the one
 *    that stops someone flooding strangers' inboxes with sign-in emails; Supabase's 30 an hour cap stays behind it.
 *  - Pages behind PREVIEW_KEY (status, previews) allow 10 tries a minute per IP, so the key can't be guessed.
 *  - Shared platform: all of one family's requests together allow 3,000 a minute (FAMILY_LIMIT), so one very busy
 *    family can't slow the others down.
 *  - Exact count (COUNTER, a Durable Object per key; 5 Dec 2026 load test): Cloudflare's rate-limit binding counts
 *    per machine, so a script spreading requests over many connections slipped past it. Each Worker copy now adds
 *    its own count to one shared counter every few requests (`exactOk`), and a key past its limit is stopped.
 *  - When someone is stopped, the health check emails the admin ("someone read unusually fast").
 */
export interface CounterNs { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string): Promise<Response> } }
export interface LimitEnv { API_LIMIT?: RateLimit; KEY_LIMIT?: RateLimit; MAIL_LIMIT?: RateLimit; FAMILY_LIMIT?: RateLimit; COUNTER?: CounterNs }

/** How often a Worker copy reports to the shared counter (every STEP requests per key). */
export const STEP = 5;
const local = new Map<string, { win: number; n: number; sent: number; stopped: boolean }>();
/** For tests. */
export const forgetCounts = () => local.clear();

/**
 * The exact, cross-machine count for one key in this minute. Counts locally and, every STEP requests, adds them to the
 * key's Durable Object, which answers the minute's total. Past the limit, this copy stops the key until the minute
 * ends; other copies find out at their next report. Fails open if the counter can't be reached.
 */
export async function exactOk(env: LimitEnv, key: string, limit: number, now = Date.now()): Promise<boolean> {
  if (!env.COUNTER) return true;
  const win = Math.floor(now / 60_000);
  let e = local.get(key);
  if (!e || e.win !== win) {
    if (local.size > 5000) for (const [k, v] of local) if (v.win !== win) local.delete(k);
    e = { win, n: 0, sent: 0, stopped: false };
    local.set(key, e);
  }
  if (e.stopped) return false;
  e.n++;
  if (e.n - e.sent < STEP) return true;
  const add = e.n - e.sent;
  e.sent = e.n;
  try {
    const ns = env.COUNTER;
    const r = await ns.get(ns.idFromName(key)).fetch(`https://counter/add?w=${win}&n=${add}`);
    const total = Number(await r.text());
    if (total > limit) { e.stopped = true; return false; }
  } catch { /* fail open: the binding above still limits per machine */ }
  return true;
}

/** The Durable Object behind COUNTER: one per key, a count for the current minute, kept in memory only. */
export class RateCounter {
  win = 0;
  n = 0;
  constructor(_state?: unknown, _env?: unknown) {}
  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    const w = Number(u.searchParams.get('w')) || 0, add = Math.max(0, Math.min(1000, Number(u.searchParams.get('n')) || 0));
    if (w > this.win) { this.win = w; this.n = 0; }
    if (w === this.win) this.n += add;
    return new Response(String(this.n));
  }
}

/** The signed-in user's id from the token, or null (no token, or the public key). Not verified: Supabase does that. */
export function tokenSub(auth: string | null): string | null {
  const t = (auth || '').replace(/^Bearer\s+/i, '');
  const parts = t.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.sub === 'string' && /^[0-9a-f-]{36}$/i.test(json.sub) ? json.sub : null;
  } catch { return null; }
}

/** Photo files fetched through a signed link: they carry their own short-lived token. */
export const freePath = (method: string, path: string) => method === 'GET' && path.startsWith('/storage/v1/object/sign/');

export function limitKey(req: Request): string {
  const sub = tokenSub(req.headers.get('authorization'));
  return sub ? `u:${sub}` : `ip:${req.headers.get('cf-connecting-ip') || 'unknown'}`;
}

export function tooMany(origin: string | null): Response {
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'Retry-After': '60', 'Cache-Control': 'no-store' };
  if (origin) { h['Access-Control-Allow-Origin'] = origin; h.Vary = 'Origin'; }
  return new Response(JSON.stringify({ message: 'That was a lot of requests in a short time. Please wait a minute and try again.' }), { status: 429, headers: h });
}

/** Returns the key that was stopped, or null if the request may go ahead. Fails open if the binding is missing. */
/** Requests that make Supabase send an email. */
export const mailPath = (method: string, path: string) => method === 'POST' && /^\/auth\/v1\/(otp|signup|recover|magiclink|resend)$/.test(path);

export async function checkApi(req: Request, env: LimitEnv, familyId?: string | null): Promise<string | null> {
  const path = new URL(req.url).pathname;
  if (env.MAIL_LIMIT && mailPath(req.method, path)) {
    const key = `mail:${req.headers.get('cf-connecting-ip') || 'unknown'}`;
    const { success } = await env.MAIL_LIMIT.limit({ key });
    if (!success) return key;
  }
  if (!env.API_LIMIT || req.method === 'OPTIONS' || freePath(req.method, path)) return null;
  const key = limitKey(req);
  const { success } = await env.API_LIMIT.limit({ key });
  if (!success) return key;
  if (!(await exactOk(env, key, 300))) return key;
  if (familyId) {
    const fk = `fam:${familyId}`;
    if (env.FAMILY_LIMIT && !(await env.FAMILY_LIMIT.limit({ key: fk })).success) return fk;
    if (!(await exactOk(env, fk, 3000))) return fk;
  }
  return null;
}

export async function checkKeyTries(req: Request, env: LimitEnv): Promise<boolean> {
  if (!env.KEY_LIMIT) return true;
  const { success } = await env.KEY_LIMIT.limit({ key: `ip:${req.headers.get('cf-connecting-ip') || 'unknown'}` });
  return success;
}
