import { describe, expect, it } from 'vitest';
import { familyForHost, fillPage, publicConfig, siteFor, slotOf, type FamilyRow } from './shared';
import { S, withFamily } from './site';
import { familyHeader } from './keys';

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
    expect(Object.keys(c).sort()).toEqual(['apiUrl', 'appName', 'community', 'emailFrom', 'familyName', 'formerSiteUrls', 'otherSiteUrls', 'plan', 'privacyEmail', 'siteUrl', 'status']);
    expect(c.formerSiteUrls).toEqual(['https://sharmas.vatavan.com']);
  });
  it('spreads families over the hour', () => {
    const s = slotOf(rows[0].id);
    expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThan(60);
    expect(slotOf(rows[0].id)).toBe(s);
  });
});
