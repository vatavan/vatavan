import type { Family } from './family';
import { currentPack } from './community';
import { PAID } from './site';   // days by your own calendar: the Family plan (0081, 0082)
import { firstName, fullName } from './format';
import { birthRule, calOf, daysFor, deathRules, unpackFeast } from './owndays';
import { dayKey, yearDays, type CalDay, type CalEvent } from './calendar';
import type { Partnership, ProfileField } from './types';

type Fields = Partial<Record<string, ProfileField>>;
const full = (s?: string | null) => !!s && /^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(s);
const MILESTONE: Record<number, string> = { 60: 'Shashtiabdapoorthi', 70: 'Bhimaratha Shanti', 80: 'Sathabhishekam', 100: 'Poornabhishekam' };

/**
 * The family's own days in a year: birthdays (and milestone birthdays), Tamil birthdays by
 * janma nakshatram, remembrance days and shraddhams, and wedding anniversaries.
 * Only what the viewer can already see is used (the database filters profile details).
 */
export function familyDays(year: number, f: Family, fieldsOf: (id: string) => Fields, partners: Partnership[],
  canShow: (id: string) => boolean): Map<string, CalEvent[]> {
  const out = new Map<string, CalEvent[]>();
  const put = (key: string, e: CalEvent) => out.set(key, [...(out.get(key) || []), e]);
  for (const p of f.byId.values()) {
    const fl = fieldsOf(p.id);
    const name = firstName(p);
    if (p.is_living) {
      const bd = fl.birth_date?.value;
      if (full(bd)) {
        const age = year - +bd!.slice(0, 4);
        const m = MILESTONE[age];
        put(dayKey(year, +bd!.slice(4, 6) - 1, +bd!.slice(6, 8)), {
          kind: 'birthday', title: `${name}’s birthday`, ids: [p.id], icon: m ? '🌟' : '🎂', major: !!m,
          sub: m ? `${m} · turns ${age}` : age > 0 && age < 120 ? `Turns ${age}` : undefined,
        });
      }
      // days by their own calendar (0082): star, tithi or Parsi birthday; a feast day for those who keep one
      if (PAID) {
        const cal = calOf(fl, currentPack().id);
        const br = birthRule(cal, fl, bd);
        if (br) for (const d of daysFor(br.rule, year)) put(d.key, { kind: 'tamil-birthday', title: `${name}’s ${br.title}`, ids: [p.id], icon: br.icon, sub: br.sub });
      }
      const fd = unpackFeast(fl.feast_day?.value);
      if (fd) put(dayKey(year, fd.m, fd.d), { kind: 'birthday', title: `${name}’s feast day`, ids: [p.id], icon: '✝️', sub: fd.saint || undefined });
    } else {
      if (full(p.death_date)) {
        const yrs = year - +p.death_date!.slice(0, 4);
        if (yrs > 0) put(dayKey(year, +p.death_date!.slice(4, 6) - 1, +p.death_date!.slice(6, 8)), {
          kind: 'remembrance', title: `Remembering ${name}`, ids: [p.id], icon: '🕯️', sub: `${yrs} ${yrs === 1 ? 'year' : 'years'} since they passed`,
        });
      }
      if (PAID) {
        const cal = calOf(fl, currentPack().id);
        const seen = new Set<string>();   // Mahalaya Amavasya can be the very day of the shraddham: show it once
        for (const r of deathRules(cal, fl, p.death_date)) for (const d of daysFor(r.rule, year)) {
          if (seen.has(d.key)) continue;
          seen.add(d.key);
          put(d.key, { kind: 'shraddham', title: `${name}’s ${r.title}`, ids: [p.id], icon: r.icon, sub: r.sub });
        }
      }
    }
  }
  for (const pt of partners) {
    if (pt.kind !== 'married' || !full(pt.start_date)) continue;
    const a = f.byId.get(pt.person_a), b = f.byId.get(pt.person_b);
    if (!a || !b || !(a.is_living || b.is_living)) continue;
    if ((a.is_living && !canShow(a.id)) || (b.is_living && !canShow(b.id))) continue;
    const yrs = year - +pt.start_date!.slice(0, 4);
    if (yrs <= 0) continue;
    const both = a.is_living && b.is_living;
    put(dayKey(year, +pt.start_date!.slice(4, 6) - 1, +pt.start_date!.slice(6, 8)), {
      kind: 'anniversary', title: `${firstName(a)} & ${firstName(b)}’s anniversary`, ids: [a.id, b.id], icon: both ? '💍' : '💐',
      major: yrs % 25 === 0, sub: `${yrs} ${yrs === 1 ? 'year' : 'years'}${yrs === 25 ? ' · Silver jubilee' : yrs === 50 ? ' · Golden jubilee' : ''}${both ? '' : ' · in memory'}${pt.place ? ` · married in ${pt.place}` : ''}`,
    });
  }
  return out;
}
export { fullName };
