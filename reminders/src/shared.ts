/**
 * The shared Worker (docs/SHARED-DB.md): one Worker serves every family's website, its API and its jobs.
 * A family's address is <slug>.<BASE_DOMAIN>. Everything a family's request or job does runs inside withFamily(),
 * so the database is asked about that family only (keys.ts familyHeader) and emails carry its name and look.
 */
import { serverHeaders } from './keys';
import type { FamilySite } from './site';
import { ICON_FILES, appIconFor } from '../../web/src/lib/appicon';

export interface FamilyRow {
  id: string; slug: string; name: string | null; status: string; plan: string; community: string | null; old_slugs: string[] | null;
  /** 0073, set only by Vatavan: the family's own address (served alongside <slug>.<base>), sender, admin and public files */
  domain?: string | null; email_from?: string | null; admin_name?: string | null; admin_short?: string | null; admin_phone?: string | null; reply_to?: string | null;
  /** the family's app icon style (0076), else its traditions' */
  app_icon?: string | null;
  site_files?: string[] | null;
}
/** the public files a family may have its own copy of (0073 families_site_files_ok) */
export const FAMILY_FILES = ['login/a.jpg', 'login/b.jpg', 'og-image.jpg'] as const;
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

/**
 * Which family an address belongs to: { row } for its own address, { moved } for an address it used to have.
 * A family with its own domain is also found at that domain, at www. of it, and at api. of it (apiHost: the address
 * the family's own Worker used before it joined the shared platform; requests there are API calls, at the root).
 */
export function familyForHost(rows: FamilyRow[], host: string, base: string): { row?: FamilyRow; moved?: FamilyRow; apiHost?: boolean } {
  const h = host.toLowerCase().replace(/\.$/, '');
  const own = rows.find((r) => r.domain && (h === r.domain || h === `www.${r.domain}`));
  if (own) return { row: own };
  const api = rows.find((r) => r.domain && h === `api.${r.domain}`);
  if (api) return { row: api, apiHost: true };
  if (!h.endsWith('.' + base)) return {};
  const slug = h.slice(0, -(base.length + 1));
  if (!/^[a-z0-9-]+$/.test(slug)) return {};
  const row = rows.find((r) => r.slug === slug);
  if (row) return { row };
  const moved = rows.find((r) => (r.old_slugs || []).includes(slug));
  return moved ? { moved } : {};
}

/** The family's app icon file for one of the standard icon addresses, or undefined for any other path. */
export function iconPath(pathname: string, row: FamilyRow, env: SharedEnv): string | undefined {
  const file = ICON_FILES[pathname];
  return file ? `/icons/${appIconFor(row.community || env.SHARED_COMMUNITY, row.app_icon)}/${file}` : undefined;
}

/** The home-screen name (≤30 letters, owner 12 Dec 2026; a phone may still shorten it under the icon): the whole
 *  name, else its first word, else its initials, else the name cut with an ellipsis. */
export function appName(name: string): string {
  const n = String(name || '').trim().replace(/\s+/g, ' ') || 'Family';
  if ([...n].length <= 30) return n;
  const words = n.split(' ');
  if ([...words[0]].length <= 30 && [...words[0]].length >= 3) return words[0];
  if (words.length >= 2 && words.length <= 5) return words.map((w) => [...w][0].toUpperCase()).join('');
  return [...n].slice(0, 29).join('').trimEnd() + '…';
}

/** The family's main address: its own domain when it has one, else <slug>.<base>. */
export const mainSite = (row: FamilyRow, base: string) => (row.domain ? `https://${row.domain}` : `https://${row.slug}.${base}`);

/** The settings emails and checks use for one family. */
export function siteFor(row: FamilyRow, env: SharedEnv): FamilySite {
  const base = env.BASE_DOMAIN || 'vatavan.com';
  const siteUrl = mainSite(row, base);
  const name = row.name || row.slug;
  // a family with its own domain keeps <slug>.<base> as a second way in (sign-in and the API accept both)
  const otherSiteUrls = row.domain ? [`https://${row.slug}.${base}`] : [];
  const adminName = row.admin_name || 'Family Admin';
  return {
    id: row.id, slug: row.slug, familyName: name, siteUrl, apiUrl: `${siteUrl}/api`, otherSiteUrls,
    emailFrom: row.email_from || env.SHARED_EMAIL_FROM || `family@mail.${base}`, privacyEmail: env.SHARED_PRIVACY_EMAIL || `privacy@${base}`,
    ...(row.reply_to ? { replyTo: row.reply_to } : {}),
    community: row.community || env.SHARED_COMMUNITY || 'english', plan: row.plan,
    admin: { name: adminName, shortName: row.admin_short || adminName, phone: row.admin_phone || '' },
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
    familyName: s.familyName, appName: appName(s.familyName),
    siteUrl: s.siteUrl, apiUrl: s.apiUrl, otherSiteUrls: s.otherSiteUrls, platformUrl: `https://${env.BASE_DOMAIN || 'vatavan.com'}`, formerSiteUrls: (row.old_slugs || []).map((o) => `https://${o}.${env.BASE_DOMAIN || 'vatavan.com'}`),
    emailFrom: s.emailFrom, privacyEmail: s.privacyEmail, community: s.community, plan: row.plan, status: row.status,
    // only when Vatavan set them (0073): the family's own admin as help and the sign-in page name them, and its own files
    ...(row.admin_name ? { admin: { name: s.admin.name, shortName: s.admin.shortName, phone: s.admin.phone, whatsapp: s.admin.phone } } : {}),
    ...(row.site_files?.length ? { files: row.site_files.filter((f) => (FAMILY_FILES as readonly string[]).includes(f)) } : {}),
  };
}

/** Put the family's public face into a text file from the build (index.html, the app manifest, privacy page…). */
export function fillPage(text: string, row: FamilyRow, env: SharedEnv, isHtml: boolean): string {
  const c = publicConfig(row, env);
  const map: Record<string, string> = {
    '%FAMILY%': c.familyName, '%APP_NAME%': c.appName, '%DOMAIN%': new URL(c.siteUrl).host, '%SITE_URL%': c.siteUrl,
    '%API_URL%': c.apiUrl, '%PRIVACY_EMAIL%': c.privacyEmail, '%ADMIN_NAME%': row.admin_name || 'the Family Admin',
  };
  const esc = (v: string) => (isHtml ? v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : v);
  let out = text.replace(/%(FAMILY|APP_NAME|DOMAIN|SITE_URL|API_URL|PRIVACY_EMAIL|ADMIN_NAME)%/g, (k) => esc(map[k]));
  // the family's own link-preview picture (0073), when Vatavan put one in its folder
  if (isHtml && (c as { files?: string[] }).files?.includes('og-image.jpg')) {
    out = out.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${esc(c.siteUrl)}/og-image.jpg$2`);
  }
  if (isHtml && out.includes('</head>')) {
    // read by web/src/lib/site.ts; type application/json never runs, so the page's CSP is unchanged
    const json = JSON.stringify(c).replace(/</g, '\\u003c');
    out = out.replace('</head>', `<script id="family-config" type="application/json">${json}</script></head>`);
  }
  return out;
}
