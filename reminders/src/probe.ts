/**
 * Cross-family probe alarm (Dec 2026 security plan). The family wall in the database already returns nothing from
 * another family, so these requests fail; this only notices someone trying. Signals:
 *  - a browser request that brings its own family header (the Worker always sets that itself),
 *  - a request for an address the pass-through never serves (closed auth/admin/storage paths),
 *  - a photo the database said this person may not use.
 * Three of these from the same login or IP within 10 minutes → `ops_record('probing')` → the 10-minute health check
 * emails the operator. Recorded: the kind of attempt, the family's address, and a short login id or the country,
 * never names, emails or what was asked for in full.
 */
import { allowed } from './proxy';
import { FAMILY_HEADER } from './keys';
import { limitKey } from './limits';

export const PROBE_THRESHOLD = 3;
export const PROBE_WINDOW_S = 600;

export function probeSignal(req: Request, apiPath: boolean): string | null {
  if (req.method === 'OPTIONS') return null;
  if (req.headers.has(FAMILY_HEADER)) return 'sent its own family header';
  const u = new URL(req.url);
  if (apiPath && /^\/(rest|auth|storage)\/v1\//.test(u.pathname) && !allowed(req.method, u.pathname, u.searchParams)) return 'asked for a closed address';
  return null;
}

/** who, without naming them: a short login id or the visitor's country */
export function probeWho(req: Request): string {
  const k = limitKey(req);
  return k.startsWith('u:') ? `login ${k.slice(2, 10)}…` : `a signed-out visitor (${req.headers.get('cf-ipcountry') || '?'})`;
}

type Recorder = (job: string, ok: boolean, detail: string) => Promise<unknown>;

/** count attempts per login/IP in the edge cache; record once when the third arrives within the window */
export async function noteProbe(req: Request, what: string, site: string, record: Recorder, cache?: Cache): Promise<boolean> {
  const c = cache || (caches as unknown as { default: Cache }).default;
  const k = new Request('https://probe.family.internal/' + encodeURIComponent(limitKey(req)));
  const hit = await c.match(k);
  const n = (hit ? Number(await hit.text()) || 0 : 0) + 1;
  await c.put(k, new Response(String(n), { headers: { 'Cache-Control': `max-age=${PROBE_WINDOW_S}` } }));
  console.log('probe', what, n);
  if (n !== PROBE_THRESHOLD) return false;
  await record('probing', false, `${probeWho(req)} ${what} (${n} tries in 10 minutes) on ${site}`.slice(0, 300)).catch(() => {});
  return true;
}
