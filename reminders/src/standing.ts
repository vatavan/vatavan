// Hosted family sites (Vatavan): how the family's plan stands, for the admin's "Choose a plan" banner and for pausing.
// Asks api.vatavan.com server to server with this site's own key (STANDING_KEY, made by the build from the shared
// SIGNUP_KEY), so nobody else can ask about this family. Answers only trial / active / grace / paused, dates and the
// plan's size (small / medium / large / clan), never money or names.
// GET /standing (the banner) is for this site's signed-in admins only: the browser sends its session and the
// database's own is_admin() decides.
import { S } from './site';
import { PROXY_HEADER, proxyToken, serverHeaders, familyHeader } from './keys';

export interface StandingEnv { AUTH_BROKER?: string; STANDING_KEY?: string; SUPABASE_URL?: string; SUPABASE_SERVICE_KEY?: string }
export type State = 'trial' | 'active' | 'grace' | 'paused';
export interface Standing { state: State | null; trial_ends_at: string | null; grace_ends_at: string | null; size: string | null; hold: boolean }
export const slugOf = (siteUrl: string) => new URL(siteUrl).hostname.split('.')[0];
const cors = (origin: string | null): Record<string, string> =>
  ({ 'Access-Control-Allow-Origin': origin && S.SITE_URLS.includes(origin) ? origin : S.SITE_URL, 'Access-Control-Allow-Headers': 'authorization', Vary: 'Origin',
    'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const NONE: Standing = { state: null, trial_ends_at: null, grace_ends_at: null, size: null, hold: false };

export function clean(j: Record<string, unknown>): Standing {
  return {
    state: ['trial', 'active', 'grace', 'paused'].includes(String(j.state)) ? (j.state as State) : null,
    trial_ends_at: typeof j.trial_ends_at === 'string' ? j.trial_ends_at : null,
    grace_ends_at: typeof j.grace_ends_at === 'string' ? j.grace_ends_at : null,
    size: ['small', 'medium', 'large', 'clan'].includes(String(j.size)) ? (j.size as string) : null,
    hold: j.hold === true,
  };
}

// asked at most every 10 minutes per running copy of the Worker
let cache: { at: number; v: Standing } | null = null;
export function forgetStanding() { cache = null; }

/** The family's plan, server to server. Self-hosted families (no AUTH_BROKER) have no plan: state null. */
export async function getStanding(env: StandingEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<Standing> {
  if (!env.AUTH_BROKER || !env.STANDING_KEY) return NONE;
  if (cache && now - cache.at < 10 * 60_000) return cache.v;
  try {
    const r = await fetcher(`${env.AUTH_BROKER.replace(/\/$/, '')}/family/standing`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-standing-key': env.STANDING_KEY },
      body: JSON.stringify({ slug: slugOf(S.SITE_URL) }), signal: AbortSignal.timeout(5000) });
    const v = clean((await r.json()) as Record<string, unknown>);
    cache = { at: now, v };
    return v;
  } catch { return cache?.v || NONE; }   // can't reach Vatavan: keep the last answer, never pause on a network error
}

/** Paused for real: the plan lapsed past its 7 days' grace, and payments are open (hold = false). */
export const isPaused = (s: Standing) => s.state === 'paused' && !s.hold;

/** Is the bearer of this session an admin of this site? Asked of the database itself. */
export async function isAdminToken(env: StandingEnv, bearer: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!bearer || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return false;
  try {
    const r = await fetcher(new URL('/rest/v1/rpc/is_admin', env.SUPABASE_URL).toString(), { method: 'POST',
      headers: { apikey: serverHeaders(env.SUPABASE_SERVICE_KEY).apikey, authorization: `Bearer ${bearer}`, 'content-type': 'application/json',
        [PROXY_HEADER]: await proxyToken(env.SUPABASE_SERVICE_KEY), ...familyHeader() },
      body: '{}', signal: AbortSignal.timeout(5000) });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}

export async function standing(req: Request, env: StandingEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...cors(origin), 'Access-Control-Allow-Methods': 'GET' } });
  // self-hosted families have no Vatavan plan: nothing to show
  if (!env.AUTH_BROKER) return new Response(JSON.stringify(NONE), { headers: cors(origin) });
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!(await isAdminToken(env, bearer, fetcher))) return new Response(JSON.stringify(NONE), { status: 401, headers: cors(origin) });
  return new Response(JSON.stringify(await getStanding(env, fetcher)), { headers: cors(origin) });
}

/** What the data pass-through answers while the site is paused: the app shows a calm "paused" page. */
export function pausedResponse(origin: string | null): Response {
  return new Response(JSON.stringify({ code: 'VATAVAN_PAUSED', message: 'VATAVAN_PAUSED' }), { status: 402, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    ...(origin && S.SITE_URLS.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}) } });
}
