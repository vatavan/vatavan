// Hosted family sites (Vatavan): how the family's plan stands, for the admin's "Choose a plan" banner.
// Asks api.vatavan.com server to server; answers only trial / active / grace / paused, dates and the plan's size (small / medium / large / clan), never money or names.
import { SITE_URL, SITE_URLS } from './site';

export interface StandingEnv { AUTH_BROKER?: string }
export const slugOf = (siteUrl: string) => new URL(siteUrl).hostname.split('.')[0];
const cors = (origin: string | null): Record<string, string> =>
  ({ 'Access-Control-Allow-Origin': origin && SITE_URLS.includes(origin) ? origin : SITE_URL, Vary: 'Origin', 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });

export async function standing(req: Request, env: StandingEnv, fetcher: typeof fetch = fetch): Promise<Response> {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...cors(origin), 'Access-Control-Allow-Methods': 'GET' } });
  // self-hosted families have no Vatavan plan: nothing to show
  if (!env.AUTH_BROKER) return new Response(JSON.stringify({ state: null }), { headers: cors(origin) });
  try {
    const r = await fetcher(`${env.AUTH_BROKER.replace(/\/$/, '')}/family/standing`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ slug: slugOf(SITE_URL) }), signal: AbortSignal.timeout(5000) });
    const j = (await r.json()) as { state?: string | null; trial_ends_at?: string; grace_ends_at?: string; size?: string };
    const out = { state: ['trial', 'active', 'grace', 'paused'].includes(String(j.state)) ? j.state : null, trial_ends_at: j.trial_ends_at ?? null, grace_ends_at: j.grace_ends_at ?? null,
      size: ['small', 'medium', 'large', 'clan'].includes(String(j.size)) ? j.size : null };
    return new Response(JSON.stringify(out), { headers: cors(origin) });
  } catch { return new Response(JSON.stringify({ state: null }), { headers: cors(origin) }); }
}
