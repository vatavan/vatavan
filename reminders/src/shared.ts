/**
 * The shared Worker (docs/SHARED-DB.md): one Worker serves every family's website, its API and its jobs.
 * A family's address is <slug>.<BASE_DOMAIN>. Everything a family's request or job does runs inside withFamily(),
 * so the database is asked about that family only (keys.ts familyHeader) and emails carry its name and look.
 */
import { serverHeaders } from './keys';
import type { FamilySite } from './site';

export interface FamilyRow { id: string; slug: string; name: string | null; status: string; plan: string; community: string | null; old_slugs: string[] | null }
export interface SharedEnv {
  SHARED?: string;
  /** e.g. vatavan.com: families live at <slug>.vatavan.com */
  BASE_DOMAIN?: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  /** shared sending address, e.g. family@mail.vatavan.com (the From name is the family's) */
  SHARED_EMAIL_FROM?: string;
  SHARED_PRIVACY_EMAIL?: string;
  /** default traditions when a family hasn't chosen */
  SHARED_COMMUNITY?: string;
}

export const isShared = (env: { SHARED?: string }) => env.SHARED === '1';

let cache: { at: number; rows: FamilyRow[] } | null = null;
/** Every family (cached for a minute; asked without any family header). */
export async function families(env: SharedEnv, fetcher: typeof fetch = fetch): Promise<FamilyRow[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.rows;
  const r = await fetcher(`${env.SUPABASE_URL}/rest/v1/rpc/families_for_worker`, { method: 'POST', headers: serverHeaders(env.SUPABASE_SERVICE_KEY, true), body: '{}' });
  if (!r.ok) throw new Error(`families_for_worker: ${r.status}`);
  cache = { at: Date.now(), rows: await r.json() as FamilyRow[] };
  return cache.rows;
}
export const forgetFamilies = () => { cache = null; };

/** Which family an address belongs to: { row } for its own address, { moved } for an address it used to have. */
export function familyForHost(rows: FamilyRow[], host: string, base: string): { row?: FamilyRow; moved?: FamilyRow } {
  const h = host.toLowerCase();
  if (!h.endsWith('.' + base)) return {};
  const slug = h.slice(0, -(base.length + 1));
  if (!/^[a-z0-9-]+$/.test(slug)) return {};
  const row = rows.find((r) => r.slug === slug);
  if (row) return { row };
  const moved = rows.find((r) => (r.old_slugs || []).includes(slug));
  return moved ? { moved } : {};
}

/** The settings emails and checks use for one family. */
export function siteFor(row: FamilyRow, env: SharedEnv): FamilySite {
  const base = env.BASE_DOMAIN || 'vatavan.com';
  const siteUrl = `https://${row.slug}.${base}`;
  const name = row.name || row.slug;
  return {
    id: row.id, slug: row.slug, familyName: name, siteUrl, apiUrl: `${siteUrl}/api`, otherSiteUrls: [],
    emailFrom: env.SHARED_EMAIL_FROM || `family@mail.${base}`, privacyEmail: env.SHARED_PRIVACY_EMAIL || `privacy@${base}`,
    community: row.community || env.SHARED_COMMUNITY || 'english',
    admin: { name: 'Family Admin', shortName: 'Family Admin', phone: '' },
  };
}

/** A small, stable spread of families over the 60 minutes after the daily hour (so 1,000 families aren't one run). */
export function slotOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 60;
}

/** Values the website reads at load (web/src/lib/site.ts): only the family's public face, never people. */
export function publicConfig(row: FamilyRow, env: SharedEnv) {
  const s = siteFor(row, env);
  return {
    familyName: s.familyName, appName: s.familyName.length <= 14 ? s.familyName : s.familyName.slice(0, 14),
    siteUrl: s.siteUrl, apiUrl: s.apiUrl, otherSiteUrls: [], formerSiteUrls: (row.old_slugs || []).map((o) => `https://${o}.${env.BASE_DOMAIN || 'vatavan.com'}`),
    emailFrom: s.emailFrom, privacyEmail: s.privacyEmail, community: s.community, plan: row.plan, status: row.status,
  };
}

/** Put the family's public face into a text file from the build (index.html, the app manifest, privacy page…). */
export function fillPage(text: string, row: FamilyRow, env: SharedEnv, isHtml: boolean): string {
  const c = publicConfig(row, env);
  const base = env.BASE_DOMAIN || 'vatavan.com';
  const map: Record<string, string> = {
    '%FAMILY%': c.familyName, '%APP_NAME%': c.appName, '%DOMAIN%': `${row.slug}.${base}`, '%SITE_URL%': c.siteUrl,
    '%API_URL%': c.apiUrl, '%PRIVACY_EMAIL%': c.privacyEmail, '%ADMIN_NAME%': 'the Family Admin',
  };
  const esc = (v: string) => (isHtml ? v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : v);
  let out = text.replace(/%(FAMILY|APP_NAME|DOMAIN|SITE_URL|API_URL|PRIVACY_EMAIL|ADMIN_NAME)%/g, (k) => esc(map[k]));
  if (isHtml && out.includes('</head>')) {
    // read by web/src/lib/site.ts; type application/json never runs, so the page's CSP is unchanged
    const json = JSON.stringify(c).replace(/</g, '\\u003c');
    out = out.replace('</head>', `<script id="family-config" type="application/json">${json}</script></head>`);
  }
  return out;
}
