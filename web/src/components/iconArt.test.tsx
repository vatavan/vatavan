// The app icons (lib/appicon.ts): `npm run icon-art` draws every style's PNGs into web/public/icons/<style>/ from
// components/AppIconArt.tsx, and the banyan also over the standard names in web/public/ (a site's fallback before a
// style is chosen; it carries no family's name). The shared Worker picks a family's style per request; a one-family
// site's build copies its style over the standard names (vite.config.ts).
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppIconArt } from './AppIconArt';
import { APP_ICONS, ICON_FILES, appIconFor, iconsFor, traditionIcon } from '../lib/appicon';
import { MOTIF } from '../lib/motif';
import { PACK_LIST } from '../lib/community';

const pub = new URL('../../public/', import.meta.url);
const draw = !!process.env.ICON_ART;
// name, size, how much of the square the disc fills (maskable icons keep to the middle 80%)
const SIZES: [string, number, number][] = [['icon-192.png', 192, 0.86], ['icon-512.png', 512, 0.86], ['icon-maskable-512.png', 512, 0.66], ['apple-touch-icon.png', 180, 0.8], ['favicon-32.png', 32, 0.98], ['favicon-64.png', 64, 0.94]];
// where the fallback (banyan) goes under the standard names
const ROOT: Record<string, string> = { 'icon-192.png': 'icon-192.png', 'icon-512.png': 'icon-512.png', 'icon-maskable-512.png': 'icon-maskable-512.png', 'apple-touch-icon.png': 'apple-touch-icon.png', 'favicon-32.png': 'icons/favicon-32.png', 'favicon-64.png': 'icons/favicon-64.png' };

describe('app icons', () => {
  it('each tradition has an icon of its own, and South Indian families keep the gopuram', () => {
    for (const p of PACK_LIST) expect(APP_ICONS).toContain(traditionIcon(p.id));
    const south = Object.entries(MOTIF).filter(([, m]) => m === 'kolam').map(([k]) => k).sort();
    expect(south.map(traditionIcon)).toEqual(south.map(() => 'gopuram'));
    expect([traditionIcon('bengali'), traditionIcon('urdu'), traditionIcon('goan_catholic'), traditionIcon('hindi'), traditionIcon('english'), traditionIcon(null)])
      .toEqual(['alpana', 'jali', 'vine', 'rangoli', 'banyan', 'banyan']);
  });
  it('a family’s own choice wins; anything else falls back to its traditions', () => {
    expect(appIconFor('tamil', 'lotus')).toBe('lotus');
    expect(appIconFor('tamil', 'nonsense')).toBe('gopuram');
    expect(appIconFor('hindi', null)).toBe('rangoli');
  });
  it('lists every style once, the tradition’s own first', () => {
    for (const c of ['tamil_iyer', 'bengali', 'english', 'urdu']) {
      const l = iconsFor(c);
      expect(l[0]).toBe(traditionIcon(c));
      expect([...l].sort()).toEqual([...APP_ICONS].sort());
    }
  });
  it('the settings check knows the same styles', async () => {
    const { APP_ICONS: CHECKED } = await import('../../../scripts/lib/config.mjs');
    expect(CHECKED).toEqual([...APP_ICONS]);
  });
  it('never puts words in an icon', () => {
    for (const s of APP_ICONS) expect(renderToStaticMarkup(<AppIconArt style={s} />)).not.toMatch(/<text/);
  });
  it('the standard icon addresses all have a file in every style', () => {
    expect(new Set(Object.values(ICON_FILES))).toEqual(new Set(SIZES.map(([n]) => n).filter((n) => !n.startsWith('favicon')).concat(['favicon-32.png', 'favicon-64.png'])));
  });
  for (const style of APP_ICONS) {
    it(`${style}: every size exists`, async () => {
      const dir = new URL(`icons/${style}/`, pub);
      for (const [name, size, fill] of SIZES) {
        const file = new URL(name, dir);
        if (draw) {
          mkdirSync(dir, { recursive: true });
          const { Resvg } = await import('@resvg/resvg-js');
          writeFileSync(file, new Resvg(renderToStaticMarkup(<AppIconArt style={style} fill={fill} />), { fitTo: { mode: 'width', value: size } }).render().asPng());
          if (style === 'banyan') writeFileSync(new URL(ROOT[name], pub), readFileSync(file));
        }
        expect(existsSync(file), `web/public/icons/${style}/${name} is missing: run npm run icon-art`).toBe(true);
      }
    });
  }
});
