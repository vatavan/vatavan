/**
 * The family's own settings. A family's own Worker (self-host, or the old one-site-per-family hosting) reads them
 * from site.config.json. The shared Worker (one database for every family, docs/SHARED-DB.md) serves many families
 * from one isolate, so it runs each request and each family's jobs inside withFamily(), and everything here is read
 * at the moment of use through S: never copy a value into a module-level constant.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import cfg from '../../site.config.json' with { type: 'json' };

const strip = (u: string) => u.replace(/\/+$/, '');

export interface FamilySite {
  /** the family's id in the shared database (absent for a one-family site) */
  id?: string;
  slug?: string;
  familyName: string;
  siteUrl: string;
  apiUrl: string;
  otherSiteUrls: string[];
  emailFrom: string;
  /** where replies go (shared families with their own inbox); empty = no Reply-To */
  replyTo?: string;
  privacyEmail: string;
  community: string;
  /** shared families: free | family | lifetime (one-family sites have every feature) */
  plan?: string;
  admin: { name: string; shortName: string; phone: string; whatsapp?: string };
}

const FILE: FamilySite = {
  familyName: cfg.familyName, siteUrl: strip(cfg.siteUrl), apiUrl: strip(cfg.apiUrl), otherSiteUrls: cfg.otherSiteUrls.map(strip),
  emailFrom: cfg.emailFrom, privacyEmail: cfg.privacyEmail, community: cfg.community, admin: cfg.admin,
};

const store = new AsyncLocalStorage<FamilySite>();
/** Run fn as this family: every S value, the database header and the email look follow it. */
export const withFamily = <T>(f: FamilySite, fn: () => T): T => store.run(f, fn);
/** The family in hand (shared Worker), or null for a one-family site. */
export const currentFamily = (): FamilySite | null => store.getStore() ?? null;
const c = (): FamilySite => store.getStore() ?? FILE;

export const S = {
  get ID(): string | undefined { return c().id; },
  /** the family's address name on the shared platform (absent for a one-family site) */
  get SLUG(): string | undefined { return c().slug; },
  /** a shared family with its own domain also answers at <slug>.<base>: that address (else undefined) */
  get PLATFORM_URL(): string | undefined { const x = c(); return x.id && x.otherSiteUrls.length ? x.otherSiteUrls[0] : undefined; },
  get FAMILY(): string { return c().familyName; },
  get SITE_URL(): string { return c().siteUrl; },
  get DOMAIN(): string { return new URL(c().siteUrl).host; },
  get API_URL(): string { return c().apiUrl; },
  get API_HOST(): string { return new URL(c().apiUrl).host; },
  get SITE_URLS(): string[] { const s = c(); return [s.siteUrl, `https://www.${new URL(s.siteUrl).host}`, ...s.otherSiteUrls]; },
  get EMAIL_FROM(): string { return c().emailFrom; },
  get REPLY_TO(): string | undefined { return c().replyTo || undefined; },
  get PRIVACY_EMAIL(): string { return c().privacyEmail; },
  get COMMUNITY(): string { return c().community; },
  /** the Family or Lifetime plan, or a one-family site: days by each one's own calendar in the reminders */
  get PAID(): boolean { const x = c(); return !x.id || x.plan === 'family' || x.plan === 'lifetime'; },
  get ADMIN() {
    const a = c().admin;
    return {
      short: a.shortName, full: a.name, phone: a.phone, tel: a.phone.replace(/[^\d+]/g, ''),
      wa: (a.whatsapp || a.phone).replace(/\D/g, ''),
      /** "Asha (Asha Raman)", or just the name when both are the same */
      who: a.shortName === a.name ? a.name : `${a.shortName} (${a.name})`,
    };
  },
};
