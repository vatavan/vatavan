import { describe, expect, it } from 'vitest';
import { gedDate, gedcomFileName, toGedcom, type GedcomInput } from './gedcom';
import type { Person, ProfileField } from './types';

const person = (id: string, given: string, o: Partial<Person> = {}): Person => ({
  id, given_name: given, surname: 'Iyer', birth_surname: '', gender: 'm', birth_year: 1950, is_living: true,
  death_date: null, death_place: null, sort_key: null, ...o,
});
const field = (person_id: string, f: ProfileField['field'], value: string): ProfileField => ({ person_id, field: f, value, visibility: 'family' });

const base = (): GedcomInput => ({
  persons: [
    person('G', 'Venkiteswaran', { is_living: false, birth_year: 1900, death_date: '19700300', death_place: 'Palakkad' }),
    person('V', 'Valli', { gender: 'f', is_living: false, birth_year: 1905, birth_surname: 'Subramanian' }),
    person('A', 'Asha', { gender: 'f', birth_year: 1980 }),
    person('C', 'Chandran', { birth_year: 1978 }),
    person('K', 'Kavi', { birth_year: 2015 }),
    person('Y', 'Yamuna', { gender: 'f', birth_year: 1976 }),
  ],
  links: [
    { child_id: 'A', parent_id: 'G', kind: 'birth' }, { child_id: 'A', parent_id: 'V', kind: 'birth' },
    { child_id: 'K', parent_id: 'A', kind: 'birth' }, { child_id: 'K', parent_id: 'C', kind: 'birth' },
    { child_id: 'Y', parent_id: 'V', kind: 'birth' },
  ],
  partners: [
    { person_a: 'G', person_b: 'V', kind: 'married', is_current: true, start_date: '19250510', place: 'Kalpathi' },
    { person_a: 'A', person_b: 'C', kind: 'married', is_current: true, start_date: '20050212', place: 'Chennai' },
  ],
  fields: [
    field('G', 'gothram', 'Kashyapa'), field('G', 'about', 'Ran the village school.\nLoved carnatic music @ home.'),
    field('G', 'upanayanam', '19080400'),
    field('A', 'phone', '+91 99999 99999'), field('A', 'email', 'asha@example.com'), field('A', 'address', '1 Main Road'),
    field('A', 'horoscope', 'Rasi: Mesham'), field('A', 'birth_date', '19800615'), field('A', 'city', 'Bengaluru'),
    field('A', 'janma_nakshatram', 'Aani|Rohini'),
  ],
  leftOut: new Set(['Y']), livingDetails: false, canShowCouple: () => true, by: 'Asha', today: new Date(2026, 11, 2),
});

const lines = (s: string) => s.trim().split('\n');

describe('gedDate', () => {
  it('turns tree dates into GEDCOM dates, leaving out unknown parts', () => {
    expect(gedDate('19830312')).toBe('12 MAR 1983');
    expect(gedDate('19830300')).toBe('MAR 1983');
    expect(gedDate('19830000')).toBe('1983');
    expect(gedDate('00000000')).toBeNull();
    expect(gedDate('1983')).toBeNull();
    expect(gedDate(null)).toBeNull();
  });
});

describe('toGedcom', () => {
  it('writes a valid lineage-linked 5.5.1 file with matching pointers', () => {
    const g = toGedcom(base());
    expect(g.startsWith('0 HEAD\n')).toBe(true);
    expect(g.trimEnd().endsWith('0 TRLR')).toBe(true);
    expect(g).toContain('2 VERS 5.5.1');
    expect(g).toContain('1 CHAR UTF-8');
    const defined = new Set(lines(g).map((l) => l.match(/^0 (@[A-Z0-9]+@) /)?.[1]).filter(Boolean));
    const used = lines(g).map((l) => l.match(/^\d \w+ (@[A-Z0-9]+@)$/)?.[1]).filter(Boolean);
    for (const u of used) expect(defined.has(u)).toBe(true);
    expect(lines(g).every((l) => l.length <= 255 && /^\d+ /.test(l))).toBe(true);
  });

  it('never writes contact details, horoscope notes or photos', () => {
    const g = toGedcom({ ...base(), livingDetails: true });
    for (const s of ['99999', 'asha@example.com', '1 Main Road', 'Mesham']) expect(g).not.toContain(s);
  });

  it('shows someone who said no to family books only as Private, keeping the tree shape', () => {
    const g = toGedcom(base());
    expect(g).not.toContain('Yamuna');
    expect(g).toContain('1 NAME Private //');
    const yIndex = lines(g).findIndex((l) => l === '1 NAME Private //');
    expect(lines(g).slice(yIndex, yIndex + 3).some((l) => l.startsWith('1 FAMC'))).toBe(true);
  });

  it('gives living people only their name and sex unless living details are chosen', () => {
    const off = toGedcom(base());
    expect(off).toContain('Asha /Iyer/');
    expect(off).not.toContain('15 JUN 1980');
    expect(off).not.toContain('Bengaluru');
    expect(off).not.toContain('Rohini');
    expect(off).not.toContain('12 FEB 2005');
    const on = toGedcom({ ...base(), livingDetails: true });
    expect(on).toContain('2 DATE 15 JUN 1980');
    expect(on).toContain('Bengaluru');
    expect(on).toContain('1 FACT Rohini (Aani)');
    expect(on).toContain('2 DATE 12 FEB 2005');
  });

  it('keeps a living couple’s wedding date out where the calendar would hide it', () => {
    const g = toGedcom({ ...base(), livingDetails: true, canShowCouple: (id) => id !== 'C' });
    expect(g).not.toContain('12 FEB 2005');
    expect(g).toContain('1 MARR Y');
  });

  it('writes ancestors in full: dates, places, traditions, ceremonies and their story', () => {
    const g = toGedcom(base());
    expect(g).toContain('2 DATE MAR 1970');
    expect(g).toContain('2 PLAC Palakkad');
    expect(g).toContain('1 FACT Kashyapa\n2 TYPE Gothram');
    expect(g).toContain('1 EVEN\n2 TYPE Upanayanam\n2 DATE APR 1908');
    expect(g).toContain('2 DATE 10 MAY 1925\n2 PLAC Kalpathi');
    expect(g).toContain('1 NOTE Ran the village school.\n2 CONT Loved carnatic music @@ home.');
    expect(g).toContain('1 NAME Valli /Subramanian/\n2 TYPE birth');
  });

  it('links children to their parents, including a child of one recorded parent', () => {
    const g = toGedcom(base());
    const fams = g.split('\n0 ').filter((b) => b.match(/^@F\d+@ FAM/));
    expect(fams).toHaveLength(3);   // Venkiteswaran & Valli, Asha & Chandran, Valli alone (Yamuna)
    expect(fams.some((f) => f.includes('1 WIFE @I2@') && !f.includes('HUSB') && f.includes('1 CHIL @I6@'))).toBe(true);
  });

  it('splits long text into CONC lines', () => {
    const long = 'x'.repeat(450);
    const g = toGedcom({ ...base(), fields: [field('G', 'about', long)] });
    expect(g).toMatch(/1 NOTE x{200}\n2 CONC x{200}\n2 CONC x{50}\n/);
  });

  it('names the file by date', () => {
    expect(gedcomFileName(new Date(2026, 11, 2))).toMatch(/^[a-z0-9-]+-2026-12-02\.ged$/);
  });
});
