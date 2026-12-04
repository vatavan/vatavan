import { FAMILY } from './site';
/** the family's name as a file name: sharma-parivar */
const fileSlug = () => FAMILY.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'family-tree';
import type { FieldName, ParentLink, Partnership, Person, ProfileField } from './types';

/**
 * GEDCOM 5.5.1 family-tree file, made in the browser from what the viewer can already see (snapshot rows are
 * filtered by row-level security first). Rules on top of that:
 * - never contact details (phone, email, address), horoscope notes or photos;
 * - a living person who said no to "family books and backups" appears only as "Private", keeping the tree's shape;
 * - with `livingDetails` off (the default), living people carry only their name and sex;
 * - a living couple's wedding date only where the calendar would show it (`canShowCouple`).
 */
export interface GedcomInput {
  persons: Person[]; links: ParentLink[]; partners: Partnership[]; fields: ProfileField[];
  leftOut: Set<string>; livingDetails: boolean; canShowCouple: (id: string) => boolean;
  by: string; today?: Date;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "19830312" → "12 MAR 1983"; unknown parts (00) are left out; nothing usable → null */
export function gedDate(s: string | null | undefined): string | null {
  if (!s || !/^\d{8}$/.test(s)) return null;
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
  if (!y) return null;
  if (!m || m > 12) return String(y);
  return d ? `${d} ${MONTHS[m - 1]} ${y}` : `${MONTHS[m - 1]} ${y}`;
}

/** a value safe for one GEDCOM line: @ doubled, control characters gone */
const clean = (v: string) => v.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/@/g, '@@').trim();

/** a value at `level` with tag, split into CONT (new lines) and CONC (long lines) under it */
function put(out: string[], level: number, tag: string, value: string) {
  const lines = clean(value).split(/\r?\n/);
  lines.forEach((line, i) => {
    const chunks = line.match(/[\s\S]{1,200}/g) || [''];
    chunks.forEach((c, j) => {
      if (i === 0 && j === 0) out.push(`${level} ${tag}${c ? ' ' + c : ''}`);
      else out.push(`${level + 1} ${j === 0 ? 'CONT' : 'CONC'}${c ? ' ' + c : ''}`);
    });
  });
}

const FACTS: [FieldName, string][] = [
  ['gothram', 'Gothram'], ['sutram', 'Sutram'], ['vedam', 'Vedam'], ['kuladeivam', 'Kuladeivam'], ['native_place', 'Native place'],
];
const EVENTS: [FieldName, string][] = [
  ['upanayanam', 'Upanayanam'], ['sashtiabdapoorthi', 'Shashtiabdapoorthi'], ['bhimaratha_shanti', 'Bhimaratha Shanti'], ['sathabhishekam', 'Sathabhishekam'],
];

export function toGedcom(input: GedcomInput): string {
  const { persons, links, partners, fields, leftOut, livingDetails, canShowCouple, by } = input;
  const today = input.today || new Date();
  const ids = new Map(persons.map((p, i) => [p.id, `@I${i + 1}@`]));
  const fieldsOf = new Map<string, Partial<Record<FieldName, string>>>();
  for (const f of fields) {
    const m = fieldsOf.get(f.person_id) || {};
    m[f.field] = f.value; fieldsOf.set(f.person_id, m);
  }
  const hidden = (p: Person) => p.is_living && leftOut.has(p.id);
  const detailed = (p: Person) => !hidden(p) && (!p.is_living || livingDetails);
  const byId = new Map(persons.map((p) => [p.id, p]));

  // families: every recorded couple, then children whose parents aren't a recorded couple
  type Fam = { id: string; husb?: string; wife?: string; kids: string[]; part?: Partnership };
  const fams: Fam[] = [];
  const famOfPair = new Map<string, Fam>();
  const pairKey = (a: string[]) => [...a].sort().join('|');
  for (const pt of partners) {
    if (!ids.has(pt.person_a) || !ids.has(pt.person_b)) continue;
    const key = pairKey([pt.person_a, pt.person_b]);
    if (famOfPair.has(key)) continue;
    const a = byId.get(pt.person_a)!, b = byId.get(pt.person_b)!;
    const [husb, wife] = a.gender === 'f' && b.gender !== 'f' ? [b.id, a.id] : [a.id, b.id];
    const fam: Fam = { id: `@F${fams.length + 1}@`, husb, wife, kids: [], part: pt };
    fams.push(fam); famOfPair.set(key, fam);
  }
  const parentsOf = new Map<string, string[]>();
  for (const l of links) {
    if (!ids.has(l.child_id) || !ids.has(l.parent_id)) continue;
    const a = parentsOf.get(l.child_id) || []; if (!a.includes(l.parent_id)) a.push(l.parent_id); parentsOf.set(l.child_id, a);
  }
  const birthOrder = (x: string) => byId.get(x)?.sort_key || String(byId.get(x)?.birth_year || 9999);
  for (const child of [...parentsOf.keys()].sort((a, b) => birthOrder(a).localeCompare(birthOrder(b)))) {
    const ps = parentsOf.get(child)!.slice(0, 2);
    const key = pairKey(ps);
    let fam = famOfPair.get(key);
    if (!fam) {
      const [a, b] = ps.map((x) => byId.get(x)!);
      let husb: string | undefined, wife: string | undefined;
      if (!b) { if (a.gender === 'f') wife = a.id; else husb = a.id; }
      else [husb, wife] = a.gender === 'f' && b.gender !== 'f' ? [b.id, a.id] : [a.id, b.id];
      fam = { id: `@F${fams.length + 1}@`, husb, wife, kids: [] };
      fams.push(fam); famOfPair.set(key, fam);
    }
    fam.kids.push(child);
  }

  const out: string[] = [];
  const d = today;
  out.push('0 HEAD', '1 SOUR VATAVAN', `2 NAME ${FAMILY} family website`, '1 DEST ANY',
    `1 DATE ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, '1 SUBM @SUB1@', `1 FILE ${fileSlug()}.ged`,
    '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8');
  put(out, 1, 'NOTE', `Private to the ${FAMILY} family. Please don’t publish it online or upload it to public family-tree sites without asking the living people in it.`);
  out.push('0 @SUB1@ SUBM');
  put(out, 1, 'NAME', by || 'A family member');

  for (const p of persons) {
    out.push(`0 ${ids.get(p.id)} INDI`);
    if (hidden(p)) {
      out.push('1 NAME Private //');
    } else {
      const surname = (p.surname || '').replace(/\//g, ' ').trim();
      put(out, 1, 'NAME', `${(p.given_name || '').replace(/\//g, ' ').trim()} /${surname}/`);
      if (p.given_name) put(out, 2, 'GIVN', p.given_name);
      if (surname) put(out, 2, 'SURN', surname);
      const f = fieldsOf.get(p.id) || {};
      if (detailed(p) && f.known_as) put(out, 2, 'NICK', f.known_as);
      if (p.birth_surname && p.birth_surname !== p.surname) {
        put(out, 1, 'NAME', `${p.given_name || ''} /${p.birth_surname.replace(/\//g, ' ')}/`);
        out.push('2 TYPE birth');
      }
      out.push(`1 SEX ${p.gender === 'm' ? 'M' : p.gender === 'f' ? 'F' : 'U'}`);
      if (detailed(p)) {
        const bdate = gedDate(f.birth_date) || (p.birth_year ? String(p.birth_year) : null);
        if (bdate || f.birth_place) {
          out.push('1 BIRT');
          if (bdate) out.push(`2 DATE ${bdate}`);
          if (f.birth_place) put(out, 2, 'PLAC', f.birth_place);
        }
        if (f.work) put(out, 1, 'OCCU', f.work);
        if (f.city && p.is_living) { out.push('1 RESI'); put(out, 2, 'PLAC', f.city); }
        for (const [k, label] of FACTS) if (f[k]) { put(out, 1, 'FACT', f[k]!); out.push(`2 TYPE ${label}`); }
        if (f.janma_nakshatram) { const [m, s] = f.janma_nakshatram.split('|'); put(out, 1, 'FACT', [s, m && `(${m})`].filter(Boolean).join(' ')); out.push('2 TYPE Janma nakshatram'); }
        if (f.shraddha_tithi) { const [m, t] = f.shraddha_tithi.split('|'); put(out, 1, 'FACT', [t, m && `(${m})`].filter(Boolean).join(' ')); out.push('2 TYPE Shraddham tithi'); }
        for (const [k, label] of EVENTS) {
          const when = gedDate(f[k]);
          if (when) { out.push('1 EVEN', `2 TYPE ${label}`, `2 DATE ${when}`); }
        }
        if (f.about) put(out, 1, 'NOTE', f.about);
      }
      if (!p.is_living) {
        const dd = gedDate(p.death_date);
        if (dd || p.death_place) {
          out.push('1 DEAT');
          if (dd) out.push(`2 DATE ${dd}`);
          if (p.death_place) put(out, 2, 'PLAC', p.death_place);
        } else out.push('1 DEAT Y');
      }
    }
    for (const fam of fams) if (fam.husb === p.id || fam.wife === p.id) out.push(`1 FAMS ${fam.id}`);
    for (const fam of fams) if (fam.kids.includes(p.id)) out.push(`1 FAMC ${fam.id}`);
  }

  for (const fam of fams) {
    out.push(`0 ${fam.id} FAM`);
    if (fam.husb) out.push(`1 HUSB ${ids.get(fam.husb)}`);
    if (fam.wife) out.push(`1 WIFE ${ids.get(fam.wife)}`);
    const pt = fam.part;
    if (pt && (pt.kind === 'married' || pt.kind === 'engaged')) {
      const a = byId.get(pt.person_a)!, b = byId.get(pt.person_b)!;
      const okFor = (x: Person) => !x.is_living || (!hidden(x) && livingDetails && canShowCouple(x.id));
      const showDate = okFor(a) && okFor(b);
      const tag = pt.kind === 'engaged' ? 'ENGA' : 'MARR';
      const when = showDate ? gedDate(pt.start_date) : null;
      const where = showDate && pt.place ? pt.place : null;
      if (when || where) {
        out.push(`1 ${tag}`);
        if (when) out.push(`2 DATE ${when}`);
        if (where) put(out, 2, 'PLAC', where);
      } else if (pt.kind === 'married') out.push('1 MARR Y');
    }
    for (const k of fam.kids) out.push(`1 CHIL ${ids.get(k)}`);
  }
  out.push('0 TRLR');
  return out.join('\n') + '\n';
}

/** the file name people get: <family-name>-2026-12-02.ged */
export function gedcomFileName(today = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${fileSlug()}-${today.getFullYear()}-${z(today.getMonth() + 1)}-${z(today.getDate())}.ged`;
}
