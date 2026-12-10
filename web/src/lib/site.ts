/**
 * The family's own settings, from site.config.json at the top of the project.
 * Change them there (see docs/SETUP.md); nothing in this file needs editing.
 */
import file from '../../../site.config.json';

/**
 * One build for every family (shared Worker, docs/SHARED-DB.md): the Worker puts this family's public face into the
 * page as <script id="family-config" type="application/json">. Only names and addresses: never people.
 */
type Injected = Partial<{ familyName: string; appName: string; siteUrl: string; apiUrl: string; otherSiteUrls: string[]; formerSiteUrls: string[]; platformUrl: string;
  emailFrom: string; privacyEmail: string; community: string; plan: string; status: string;
  /** only when Vatavan set the family's own admin (0073); otherwise shared sites say "the Family Admin" */
  admin: { name: string; shortName: string; phone: string; whatsapp: string } }>;
function injected(): Injected {
  try {
    const doc = (globalThis as { document?: { getElementById(id: string): { textContent: string | null } | null } }).document;
    const el = doc ? doc.getElementById('family-config') : null;
    return el?.textContent ? JSON.parse(el.textContent) as Injected : {};
  } catch { return {}; }
}
const inj = injected();
/** true when this page was served by the shared Worker (one database for every family) */
export const SHARED: boolean = !!inj.siteUrl;
/** Family and Lifetime add letters, events, writing help and voice, tree downloads and themes (0067); self-hosted sites have them all */
export const PAID: boolean = !SHARED || inj.plan === 'family' || inj.plan === 'lifetime';
/** this family's plan on the shared platform; null on a family's own copy (every feature, no plan) */
export const LIFETIME: boolean = !SHARED || inj.plan === 'lifetime';   // own web address, 25 GB, print-shop file
export const PLAN: 'free' | 'family' | 'lifetime' | null = !SHARED ? null : inj.plan === 'family' || inj.plan === 'lifetime' ? inj.plan : 'free';
const cfg = { ...file, ...inj, admin: SHARED ? inj.admin ?? { name: 'the Family Admin', shortName: 'Family Admin', phone: '', whatsapp: '' } : file.admin };

const strip = (u: string) => u.replace(/\/+$/, '');

export const FAMILY: string = cfg.familyName;
/** short name under the home-screen icon */
export const APP_NAME: string = cfg.appName;
export const STORY_HINT: string = cfg.familyStoryHint;
export const SITE_URL: string = strip(cfg.siteUrl);
/** the bare domain, e.g. "ourfamily.example" */
export const DOMAIN: string = new URL(SITE_URL).host;
export const API_URL: string = strip(cfg.apiUrl);
/** the platform every family's own address hangs off, e.g. "vatavan.com". A family on its own domain (pbvrfamily.com)
 *  is still <slug>.<platform>, so its other address tells us; the Worker also sends it (platformUrl). */
export const PLATFORM_DOMAIN: string = platformDomain(inj.platformUrl, SHARED ? cfg.otherSiteUrls : [], DOMAIN);
export function platformDomain(platformUrl: string | undefined, others: string[], domain: string): string {
  if (platformUrl) { try { return new URL(platformUrl).host; } catch { /* fall through */ } }
  for (const u of others) { try { const h = new URL(u).host.split('.'); if (h.length > 2) return h.slice(1).join('.'); } catch { /* skip */ } }
  const parts = domain.split('.');
  return parts.length > 2 ? parts.slice(1).join('.') : domain;
}
/** every address the site may be opened at: main, www. and any extra (e.g. the pages.dev address) */
export const SITE_URLS: string[] = [SITE_URL, `https://www.${DOMAIN}`, ...cfg.otherSiteUrls.map(strip)];
/** addresses this family's site had before (Vatavan changed it): visitors there are sent to SITE_URL */
export const FORMER_HOSTS: string[] = ((cfg as { formerSiteUrls?: string[] }).formerSiteUrls ?? []).map((u) => new URL(u).host);
export const EMAIL_FROM: string = cfg.emailFrom;
export const PRIVACY_EMAIL: string = cfg.privacyEmail;
export const ADMIN = {
  name: cfg.admin.name,
  short: cfg.admin.shortName,
  phone: cfg.admin.phone,
  /** digits only, for wa.me links */
  wa: (cfg.admin.whatsapp || cfg.admin.phone).replace(/\D/g, ''),
  tel: cfg.admin.phone.replace(/[^\d+]/g, ''),
};
export const PUBLISHABLE_KEY: string = cfg.supabasePublishableKey;
export const GOOGLE_ID: string = cfg.googleClientId;
export const VAPID_KEY: string = cfg.vapidPublicKey;
export const COMMUNITY: string = cfg.community;
/** false on the free no-domain setup: sign-in is by Google only (email links need your own domain) */
export const EMAIL_SIGNIN: boolean = (cfg as { emailSignIn?: boolean }).emailSignIn !== false;
