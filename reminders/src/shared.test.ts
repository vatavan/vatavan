import { describe, expect, it } from 'vitest';
import { familyForHost, fillPage, iconPath, publicConfig, siteFor, slotOf, type FamilyRow } from './shared';
import { S, withFamily } from './site';
import { familyHeader } from './keys';
import { payload } from './mail';

const rows: FamilyRow[] = [
  { id: '11111111-1111-1111-1111-111111111111', slug: 'sharma', name: 'Sharma', status: 'active', plan: 'family', community: 'hindi', old_slugs: ['sharmas'] },
  { id: '22222222-2222-2222-2222-222222222222', slug: 'iyer', name: 'Iyer <b>', status: 'active', plan: 'free', community: null, old_slugs: [] },
];
const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BASE_DOMAIN: 'vatavan.com' };

describe('shared Worker', () => {
  it('finds a family by its address, and old addresses as moved', () => {
    expect(familyForHost(rows, 'sharma.vatavan.com', 'vatavan.com').row?.id).toBe(rows[0].id);
    expect(familyForHost(rows, 'SHARMA.vatavan.com', 'vatavan.com').row?.id).toBe(rows[0].id);
    expect(familyForHost(rows, 'sharmas.vatavan.com', 'vatavan.com').moved?.slug).toBe('sharma');
    expect(familyForHost(rows, 'nobody.vatavan.com', 'vatavan.com')).toEqual({});
    expect(familyForHost(rows, 'sharma.vatavan.com.evil.example', 'vatavan.com')).toEqual({});
    expect(familyForHost(rows, 'a.sharma.vatavan.com', 'vatavan.com')).toEqual({});
  });
  it('runs each family in its own context: name, address and database header follow it', async () => {
    expect(familyHeader()).toEqual({});
    const seen = await Promise.all(rows.map((r) => withFamily(siteFor(r, env), async () => {
      await new Promise((ok) => setTimeout(ok, r.slug === 'sharma' ? 20 : 1));   // interleave the two
      return [S.FAMILY, S.SITE_URL, familyHeader()['x-fam-family']];
    })));
    expect(seen).toEqual([['Sharma', 'https://sharma.vatavan.com', rows[0].id], ['Iyer <b>', 'https://iyer.vatavan.com', rows[1].id]]);
    expect(familyHeader()).toEqual({});
  });
  it('fills the page with the family\'s public face only, escaped', () => {
    const html = fillPage('<title>%FAMILY%</title></head><body>%DOMAIN%</body>', rows[1], env, true);
    expect(html).toContain('<title>Iyer &lt;b&gt;</title>');
    expect(html).toContain('iyer.vatavan.com');
    expect(html).toContain('<script id="family-config" type="application/json">');
    expect(html).not.toContain('<b>"');
    const c = publicConfig(rows[0], env);
    expect(Object.keys(c).sort()).toEqual(['apiUrl', 'appName', 'community', 'emailFrom', 'familyName', 'formerSiteUrls', 'otherSiteUrls', 'plan', 'platformUrl', 'privacyEmail', 'siteUrl', 'status']);
    expect(c.formerSiteUrls).toEqual(['https://sharmas.vatavan.com']);
  });
  it('serves a family with its own domain there and at its Vatavan address (0073)', () => {
    const own: FamilyRow = { ...rows[1], id: '33333333-3333-3333-3333-333333333333', slug: 'raman', name: 'Raman', domain: 'ramanfamily.in',
      admin_name: 'Asha Raman', admin_short: 'Asha', admin_phone: '+91 98450 00000', email_from: 'family@ramanfamily.in', site_files: ['login/a.jpg', 'og-image.jpg'] };
    const all = [...rows, own];
    expect(familyForHost(all, 'ramanfamily.in', 'vatavan.com').row?.id).toBe(own.id);
    expect(familyForHost(all, 'www.ramanfamily.in', 'vatavan.com').row?.id).toBe(own.id);
    expect(familyForHost(all, 'api.ramanfamily.in', 'vatavan.com')).toEqual({ row: own, apiHost: true });
    expect(familyForHost(all, 'raman.vatavan.com', 'vatavan.com').row?.id).toBe(own.id);
    expect(familyForHost(all, 'evil.ramanfamily.in', 'vatavan.com')).toEqual({});
    expect(familyForHost(all, 'ramanfamily.in.evil.example', 'vatavan.com')).toEqual({});
    const s = siteFor(own, env);
    expect([s.siteUrl, s.apiUrl, s.otherSiteUrls, s.emailFrom]).toEqual(['https://ramanfamily.in', 'https://ramanfamily.in/api', ['https://raman.vatavan.com'], 'family@ramanfamily.in']);
    expect(s.admin).toEqual({ name: 'Asha Raman', shortName: 'Asha', phone: '+91 98450 00000' });
    withFamily(s, () => { expect(S.SITE_URLS).toContain('https://raman.vatavan.com'); expect(S.PLATFORM_URL).toBe('https://raman.vatavan.com'); expect(S.SLUG).toBe('raman'); });
    const c = publicConfig(own, env) as ReturnType<typeof publicConfig> & { admin?: unknown; files?: string[] };
    expect(c.admin).toEqual({ name: 'Asha Raman', shortName: 'Asha', phone: '+91 98450 00000', whatsapp: '+91 98450 00000' });
    expect(c.files).toEqual(['login/a.jpg', 'og-image.jpg']);
    const html = fillPage('<meta property="og:image" content="%SITE_URL%/icons/icon-512.png"></head>%DOMAIN% %ADMIN_NAME%', own, env, true);
    expect(html).toContain('content="https://ramanfamily.in/og-image.jpg"');
    expect(html).toContain('ramanfamily.in Asha Raman');
    // a family without these settings looks exactly as before
    const plain = siteFor(rows[0], env);
    expect([plain.siteUrl, plain.otherSiteUrls, plain.admin.name, plain.emailFrom]).toEqual(['https://sharma.vatavan.com', [], 'Family Admin', 'family@mail.vatavan.com']);
    expect(fillPage('<meta property="og:image" content="%SITE_URL%/icons/icon-512.png"></head>', rows[0], env, true)).toContain('/icons/icon-512.png');
  });
  it('sends replies where the family asked, on the shared sender (0075)', () => {
    const own: FamilyRow = { ...rows[1], id: '44444444-4444-4444-4444-444444444444', slug: 'iyer', name: 'Iyer', domain: 'iyerfamily.in', reply_to: 'family@iyerfamily.in' };
    const mail = { to: ['a@x.in'], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
    const p = withFamily(siteFor(own, env), () => payload({}, mail, 'welcome')) as ReturnType<typeof payload> & { reply_to?: string };
    expect(p.from).toBe('Iyer <family@mail.vatavan.com>');
    expect(p.reply_to).toBe('family@iyerfamily.in');
    const q = withFamily(siteFor(rows[0], env), () => payload({}, mail, 'welcome')) as ReturnType<typeof payload> & { reply_to?: string };
    expect(q.reply_to).toBeUndefined();
  });
  it('serves each family its own app icon: its choice, else its traditions (0076)', () => {
    const base: FamilyRow = { ...rows[0], community: 'tamil_iyer' };
    expect(iconPath('/icon-192.png', base, env)).toBe('/icons/gopuram/icon-192.png');
    expect(iconPath('/icons/favicon-32.png', { ...base, community: 'bengali' }, env)).toBe('/icons/alpana/favicon-32.png');
    expect(iconPath('/apple-touch-icon.png', { ...base, app_icon: 'lotus' }, env)).toBe('/icons/lotus/apple-touch-icon.png');
    expect(iconPath('/apple-touch-icon.png', { ...base, app_icon: '../x' }, env)).toBe('/icons/gopuram/apple-touch-icon.png');
    expect(iconPath('/icon-512.png', { ...base, community: null }, { ...env, SHARED_COMMUNITY: undefined })).toBe('/icons/banyan/icon-512.png');
    expect(iconPath('/index.html', base, env)).toBeUndefined();
  });
  it('spreads families over the hour', () => {
    const s = slotOf(rows[0].id);
    expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThan(60);
    expect(slotOf(rows[0].id)).toBe(s);
  });
});

describe('home-screen name', () => {
  it('fits in 30 letters: whole name, first word, initials, else cut', async () => {
    const { appName } = await import('./shared');
    expect(appName('Sathyamangalam')).toBe('Sathyamangalam');
    expect(appName('Kizhakkencherry Gramam')).toBe('Kizhakkencherry Gramam');
    expect(appName('Pulinayathu Madhom Family of Thrissur')).toBe('Pulinayathu');
    expect(appName('Abcdefghijklmnopqrstuvwxyzabcde Fghij')).toBe('AF');
    expect([...appName('Abcdefghijklmnopqrstuvwxyzabcdefghij')].length).toBe(30);
  });
});
