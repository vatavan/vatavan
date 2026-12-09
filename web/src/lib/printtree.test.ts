import { describe, expect, it } from 'vitest';
import { buildFamily } from './family';
import { chartPeople, layoutTree, printShopSvg, sheet, suggestPaper, wrapName } from './printtree';
import type { Person } from './types';

const p = (id: string, o: Partial<Person> = {}): Person => ({
  id, given_name: id, surname: '', birth_surname: '', gender: 'm', birth_year: 1950, is_living: true, death_date: null, death_place: null, sort_key: null, ...o,
});
// G + GM → A, B, X ; A → A1, A2 ; X → X1 ; A1 → A11
const persons = ['G', 'A', 'B', 'X', 'A1', 'A2', 'X1', 'A11'].map((id, i) => p(id, { birth_year: 1900 + i * 10 })).concat(p('GM', { gender: 'f' }));
const links = [['A', 'G'], ['B', 'G'], ['X', 'G'], ['A', 'GM'], ['A1', 'A'], ['A2', 'A'], ['X1', 'X'], ['A11', 'A1']].map(([c, par]) => ({ child_id: c, parent_id: par, kind: 'birth' }));
const fam = buildFamily(persons, links, [{ person_a: 'G', person_b: 'GM', kind: 'married', is_current: true, start_date: null, place: null }]);
const label = (id: string) => [{ text: id, bold: true }, { text: '1900–' }];

describe('printable tree layout', () => {
  it('lists the line top down, to the chosen depth', () => {
    expect(chartPeople(fam, 'G', 9).map((x) => x.id)).toEqual(['G', 'A', 'A1', 'A11', 'A2', 'B', 'X', 'X1']);
    expect(chartPeople(fam, 'G', 2).map((x) => x.id)).toEqual(['G', 'A', 'B', 'X']);
    expect(chartPeople(fam, 'A', 9).map((x) => x.id)).toEqual(['A', 'A1', 'A11', 'A2']);
  });

  it('stacks people in columns by generation without overlap, each parent level with the middle of their children', () => {
    const l = layoutTree(fam, 'G', 9, label);
    expect(l.people).toBe(8);
    const at = (id: string) => l.nodes.find((n) => n.id === id)!;
    const mid = (id: string) => at(id).y + at(id).h / 2;
    expect(mid('A')).toBe((mid('A1') + mid('A2')) / 2);
    expect(mid('G')).toBe((mid('A') + mid('X')) / 2);
    expect(at('A').x).toBeGreaterThan(at('G').x);
    for (const d of [1, 2, 3, 4]) {
      const col = l.nodes.filter((n) => n.depth === d).sort((a, b) => a.y - b.y);
      for (let i = 1; i < col.length; i++) expect(col[i].y).toBeGreaterThanOrEqual(col[i - 1].y + col[i - 1].h);
    }
    expect(l.edges).toHaveLength(7);
    expect(Math.max(...l.nodes.map((n) => n.x + n.w))).toBeLessThanOrEqual(l.width);
    expect(Math.max(...l.nodes.map((n) => n.y + n.h))).toBeLessThanOrEqual(l.height);
  });

  it('wraps long names onto two lines', () => {
    expect(wrapName('Valli')).toEqual(['Valli']);
    expect(wrapName('Venkiteswaran Subramania Iyer')).toEqual(['Venkiteswaran', 'Subramania Iyer']);
    // a single word longer than a line continues with a hyphen instead of being cut short
    expect(wrapName('Sriranganathaswamynathan Iyer')).toEqual(['Sriranganathaswamynat-', 'han Iyer']);
    expect(wrapName('Sriranganathaswamynathan Iyer').join('').replace('-', '')).toBe('Sriranganathaswamynathan Iyer');
  });

  it('suggests paper big enough for readable names, turning it to fit the chart', () => {
    expect(suggestPaper(800, 400)).toBe('A4');
    expect(suggestPaper(1100, 2400)).toBe('A2');
    expect(suggestPaper(1100, 9000)).toBeNull();
    expect(sheet('A3', 1000, 3000)).toEqual({ w: 297, h: 420, portrait: true });
    expect(sheet('A3', 3000, 1000)).toEqual({ w: 420, h: 297, portrait: false });
  });
});

describe('print-shop file (Lifetime)', () => {
  const lay = layoutTree(fam, 'G', 9, label);
  const svg = printShopSvg(lay, { family: 'The <Made-up> Family', title: 'The family tree', paper: 'A1', footer: 'Private to the family' });
  it('is the paper size in millimetres plus 3 mm bleed, with every person', () => {
    const portrait = lay.height > lay.width;
    expect(svg).toContain(`width="${portrait ? 600 : 847}mm"`);
    expect(svg).toContain(`height="${portrait ? 847 : 600}mm"`);
    for (const id of ['G', 'A11', 'X1']) expect(svg).toContain(`>${id}</text>`);
  });
  it('escapes names and goes up to A0', () => {
    expect(svg).toContain('The &lt;Made-up&gt; Family');
    expect(svg).not.toContain('<Made-up>');
    expect(printShopSvg(lay, { family: 'F', title: 't', paper: 'A0', footer: '' })).toMatch(/(1195|847)mm/);
  });
});
