/**
 * Days by your own calendar (0082): every Indian tradition keeps a person's birthday and the day they are remembered
 * in its own way. The calendar is chosen per person (`own_calendar`), defaulting to the family's traditions:
 *   tamil     star birthday (nakshatra in the solar month), shraddham by tithi in the solar month
 *   malayali  pirannal (star birthday), sraddham by the star of passing in the Malayalam month
 *   tithi     birthday and shraddh by tithi in the Hindu lunar month, plus that tithi in Pitru Paksha (most of India, Jains)
 *   hijri     barsi on the Islamic date of passing
 *   parsi     roj birthday and varsi on the Parsi day and month
 *   date      the calendar date only (Christian, Sikh and many families: the ordinary birthday and remembrance cover it)
 * A recorded value (janma nakshatram, tithi of passing…) wins; otherwise it is worked out from the full date, and says so.
 * Nothing here is about caste or community membership: only which calendar a family counts its days by.
 */
import { findDay, hijri, LUNAR, yearDays, type CalDay } from './calendar';
import { MALAYALAM, tithiText } from './community/dates';
import { NAKSHATRAMS, TAMIL_MONTHS, unpackStar, unpackTithi } from './panchang';

export type OwnCal = 'date' | 'tamil' | 'malayali' | 'tithi' | 'hijri' | 'parsi';
export const OWN_CALENDARS: { id: OwnCal; name: string; about: string }[] = [
  { id: 'tithi', name: 'Hindu lunar calendar (tithi)', about: 'Birthday and shraddh by tithi, and the same tithi in Pitru Paksha. Most of North, West and East India, Telugu and Kannada families, Jains.' },
  { id: 'tamil', name: 'Tamil calendar', about: 'Star birthday by janma nakshatram, shraddham by tithi in the Tamil month.' },
  { id: 'malayali', name: 'Malayalam calendar', about: 'Pirannal by nakshatram, sraddham by the star of passing.' },
  { id: 'hijri', name: 'Islamic (Hijri) calendar', about: 'Barsi on the Islamic date of passing, as well as the calendar date.' },
  { id: 'parsi', name: 'Parsi calendar', about: 'Roj birthday and varsi on the Parsi day and month.' },
  { id: 'date', name: 'Calendar date only', about: 'Birthdays and remembrance on the date, with a feast day if you keep one. Many Christian, Sikh and other families.' },
];
export const isOwnCal = (v: unknown): v is OwnCal => OWN_CALENDARS.some((c) => c.id === v);

/** the calendar a tradition usually keeps (a first guess: every person can be set on their own) */
const BY_PACK: Record<string, OwnCal> = {
  tamil: 'tamil', tamil_iyer: 'tamil', malayalam: 'malayali',
  hindi: 'tithi', marathi: 'tithi', gujarati: 'tithi', bengali: 'tithi', telugu: 'tithi', kannada: 'tithi', odia: 'tithi',
  assamese: 'tithi', konkani: 'tithi', sindhi: 'tithi', nepali: 'tithi', manipuri: 'tithi', tulu: 'tithi', kodava: 'tithi',
  urdu: 'hijri', bohra: 'hijri', khoja: 'hijri', parsi: 'parsi',
};
export const defaultOwnCal = (pack: string): OwnCal => BY_PACK[pack] || 'date';
export function calOf(fields: Record<string, { value: string } | undefined>, pack: string): OwnCal {
  const v = fields.own_calendar?.value;
  if (isOwnCal(v)) return v;
  // nobody chose yet: what's already recorded says which calendar the family keeps for them
  const d = defaultOwnCal(pack);
  if (fields.death_star) return 'malayali';
  if (fields.birth_tithi || fields.death_tithi) return 'tithi';
  if ((fields.shraddha_tithi || fields.janma_nakshatram) && d !== 'tamil' && d !== 'malayali') return 'tamil';
  return d;
}

/** a tithi in the lunar month, pan-Indian names: "Bhadrapada|Krishna Panchami" (months amanta: ending on the new moon) */
export const LUNAR_TITHIS = Array.from({ length: 30 }, (_, i) => tithiText(i));
export const packLunar = (lunar: number, tithi: number) => `${LUNAR[lunar]}|${LUNAR_TITHIS[tithi]}`;
export function unpackLunar(v?: string): { lunar: number; tithi: number } | null {
  const [m, t] = (v || '').split('|');
  const lunar = LUNAR.indexOf(m as never), tithi = LUNAR_TITHIS.indexOf(t);
  return lunar >= 0 && tithi >= 0 ? { lunar, tithi } : null;
}
/** Purnimanta (North India) names the dark half by the month that follows: amanta Bhadrapada Krishna = purnimanta Ashvin Krishna */
export const purnimantaMonth = (lunar: number, tithi: number) => (tithi >= 15 ? (lunar + 1) % 12 : lunar);
export const amantaMonth = (purnimanta: number, tithi: number) => (tithi >= 15 ? (purnimanta + 11) % 12 : purnimanta);

export type DayRule =
  | { kind: 'star'; month: number; star: number }          // solar month + nakshatra (Tamil, Malayali birthdays; Malayali sraddham)
  | { kind: 'solar-tithi'; month: number; tithi: number }  // Tamil shraddham: tithi in the afternoon in the solar month
  | { kind: 'lunar'; lunar: number; tithi: number; afternoon: boolean }
  | { kind: 'hijri'; m: number; d: number }
  | { kind: 'parsi'; sh: number };

const PARSI_EPOCH = Date.UTC(2024, 7, 15);   // Navroz (Shahenshahi), as in calendar.ts
export const parsiDay = (date: Date) => ((Math.round((date.getTime() - PARSI_EPOCH) / 86_400_000) % 365) + 365) % 365;
const PARSI_MONTHS = ['Fravardin', 'Ardibehesht', 'Khordad', 'Tir', 'Amardad', 'Shehrevar', 'Meher', 'Avan', 'Adar', 'Dae', 'Bahman', 'Aspandard'];
const PARSI_ROJ = ['Hormazd', 'Bahman', 'Ardibehesht', 'Shehrevar', 'Aspandard', 'Khordad', 'Amardad', 'Dae-pa-Adar', 'Adar', 'Avan', 'Khorshed', 'Mohor', 'Tir', 'Gosh', 'Dae-pa-Meher', 'Meher', 'Srosh', 'Rashne', 'Fravardin', 'Behram', 'Ram', 'Govad', 'Dae-pa-Din', 'Din', 'Ashishvangh', 'Ashtad', 'Asman', 'Zamyad', 'Mareshpand', 'Aneran'];
const GATHA = ['Ahunavad', 'Ushtavad', 'Spentomad', 'Vohukshathra', 'Vahishtoisht'];
export const parsiName = (sh: number) => (sh >= 360 ? `${GATHA[sh - 360]} Gatha` : `${PARSI_ROJ[sh % 30]} roj, ${PARSI_MONTHS[Math.floor(sh / 30)]} mah`);

const dayOfDate = (yyyymmdd?: string | null): CalDay | undefined =>
  yyyymmdd && /^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(yyyymmdd) && +yyyymmdd.slice(0, 4) >= 1900
    ? findDay(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`) : undefined;

export interface OwnDay { rule: DayRule; title: string; sub: string; worked: boolean; icon: string }

/** the yearly birthday by this person's own calendar, if it differs from the date */
export function birthRule(cal: OwnCal, fields: Record<string, { value: string } | undefined>, birthDate?: string): OwnDay | null {
  if (cal === 'tamil' || cal === 'malayali') {
    const s = unpackStar(fields.janma_nakshatram?.value);
    const d = s ? null : dayOfDate(birthDate);
    const month = s ? s.month : d?.tamilMonth, star = s ? s.star : d?.star;
    if (month === undefined || star === undefined) return null;
    const mn = cal === 'malayali' ? MALAYALAM[month] : TAMIL_MONTHS[month];
    return { rule: { kind: 'star', month, star }, title: cal === 'malayali' ? 'pirannal' : 'star birthday', sub: `${mn} ${NAKSHATRAMS[star]}`, worked: !s, icon: '✨' };
  }
  if (cal === 'tithi') {
    const l = unpackLunar(fields.birth_tithi?.value);
    const d = l ? null : dayOfDate(birthDate);
    const lunar = l ? l.lunar : d && d.lunar >= 0 && !d.adhika ? d.lunar : undefined, tithi = l ? l.tithi : d?.tithi;
    if (lunar === undefined || tithi === undefined) return null;
    return { rule: { kind: 'lunar', lunar, tithi, afternoon: false }, title: 'tithi birthday', sub: `${LUNAR[lunar]} ${LUNAR_TITHIS[tithi]}`, worked: !l, icon: '✨' };
  }
  if (cal === 'parsi') {
    const d = dayOfDate(birthDate);
    if (!d) return null;
    const sh = parsiDay(d.date);
    return { rule: { kind: 'parsi', sh }, title: 'roj birthday', sub: parsiName(sh), worked: true, icon: '🌷' };
  }
  return null;
}

/** the yearly remembrance by this person's own calendar (the calendar date is shown separately) */
export function deathRules(cal: OwnCal, fields: Record<string, { value: string } | undefined>, deathDate?: string | null): OwnDay[] {
  const d = () => dayOfDate(deathDate);
  if (cal === 'tamil') {
    const t = unpackTithi(fields.shraddha_tithi?.value);
    const x = t ? null : d();
    const month = t ? t.month : x?.tamilMonth, tithi = t ? t.tithi : x?.afternoonTithi;
    if (month === undefined || tithi === undefined) return [];
    return [{ rule: { kind: 'solar-tithi', month, tithi }, title: 'shraddham', sub: `${TAMIL_MONTHS[month]} ${LUNAR_TITHIS[tithi]}`, worked: !t, icon: '🪔' }, ...pitru(tithi, !t)];
  }
  if (cal === 'malayali') {
    const s = unpackStar(fields.death_star?.value);
    const x = s ? null : d();
    const month = s ? s.month : x?.tamilMonth, star = s ? s.star : x?.star;
    if (month === undefined || star === undefined) return [];
    return [{ rule: { kind: 'star', month, star }, title: 'sraddham', sub: `${MALAYALAM[month]} ${NAKSHATRAMS[star]}`, worked: !s, icon: '🪔' }];
  }
  if (cal === 'tithi') {
    const l = unpackLunar(fields.death_tithi?.value);
    const x = l ? null : d();
    const lunar = l ? l.lunar : x && x.lunar >= 0 && !x.adhika ? x.lunar : undefined, tithi = l ? l.tithi : x?.afternoonTithi;
    if (lunar === undefined || tithi === undefined) return [];
    return [{ rule: { kind: 'lunar', lunar, tithi, afternoon: true }, title: 'shraddh', sub: `${LUNAR[lunar]} ${LUNAR_TITHIS[tithi]}`, worked: !l, icon: '🪔' }, ...pitru(tithi, !l)];
  }
  if (cal === 'hijri') {
    const x = d(); const h = x && hijri(x.date);
    if (!h) return [];
    return [{ rule: { kind: 'hijri', m: h.m, d: h.d }, title: 'barsi', sub: `${h.d} ${h.month}`, worked: true, icon: '🕯️' }];
  }
  if (cal === 'parsi') {
    const x = d();
    if (!x) return [];
    const sh = parsiDay(x.date);
    return [{ rule: { kind: 'parsi', sh }, title: 'varsi', sub: parsiName(sh), worked: true, icon: '🔥' }];
  }
  return [];
}

/** Pitru Paksha (Mahalaya): the dark fortnight of Bhadrapada (amanta), on the tithi of passing; Purnima on Bhadrapada Purnima */
function pitru(tithi: number, worked: boolean): OwnDay[] {
  const t = tithi === 14 ? 14 : 15 + (tithi % 15);
  return [{ rule: { kind: 'lunar', lunar: 5, tithi: t, afternoon: true }, title: 'Pitru Paksha shraddh', sub: `Mahalaya, ${LUNAR_TITHIS[t]}`, worked, icon: '🪔' }];
}

/** The days in `year` that a rule falls on (one per year; when it falls twice in a month, the second, as families do). */
export function daysFor(rule: DayRule, year: number): CalDay[] {
  const days = yearDays(year);
  let hits: CalDay[];
  switch (rule.kind) {
    case 'star': hits = days.filter((x) => x.tamilMonth === rule.month && x.star === rule.star); break;
    case 'solar-tithi': hits = days.filter((x) => x.tamilMonth === rule.month && x.afternoonTithi === rule.tithi); break;
    case 'lunar': {
      const ok = (x: CalDay) => x.lunar === rule.lunar && !x.adhika;
      hits = days.filter((x) => ok(x) && (rule.afternoon ? x.afternoonTithi : x.tithi) === rule.tithi);
      if (!hits.length) hits = days.filter((x) => ok(x) && x.tithis.includes(rule.tithi));   // a tithi that never meets sunrise
      break;
    }
    case 'hijri': {
      const want = (x: CalDay) => { const h = hijri(x.date); return !!h && h.m === rule.m && (h.d === rule.d || (rule.d === 30 && h.d === 29 && !hijri(new Date(x.date.getTime() + 86400000))?.d?.toString().startsWith('30'))); };
      hits = days.filter(want);
      hits = hits.filter((x, i) => i === 0 || x.date.getTime() - hits[i - 1].date.getTime() > 86400000);
      break;
    }
    case 'parsi': hits = days.filter((x) => parsiDay(x.date) === rule.sh); break;
  }
  const groups: CalDay[][] = [];
  for (const h of hits) { const g = groups[groups.length - 1]; if (g && h.date.getTime() - g[0].date.getTime() < 40 * 86400000) g.push(h); else groups.push([h]); }
  return groups.map((g) => (g.length > 1 && (rule.kind === 'star' || rule.kind === 'solar-tithi') ? g[1] : g[0])).filter((x) => x.y === year);
}

/** the next day a rule falls on, today or later (IST day at UTC midnight) */
export function nextFor(rule: DayRule, from = new Date()): Date | null {
  const today = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  for (const y of [from.getUTCFullYear(), from.getUTCFullYear() + 1]) {
    const d = daysFor(rule, y).find((x) => x.date.getTime() >= today);
    if (d) return d.date;
  }
  return null;
}

/** a Catholic feast or name day, stored "MMDD|Saint" */
export function unpackFeast(v?: string): { m: number; d: number; saint: string } | null {
  const [md, saint] = (v || '').split('|');
  if (!/^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(md || '')) return null;
  return { m: +md.slice(0, 2) - 1, d: +md.slice(2, 4), saint: (saint || '').trim() };
}

/** which profile detail each rule comes from, for privacy chips and the edit form */
export const BIRTH_FIELD: Partial<Record<OwnCal, string>> = { tamil: 'janma_nakshatram', malayali: 'janma_nakshatram', tithi: 'birth_tithi', parsi: 'birth_date' };
export const DEATH_FIELD: Partial<Record<OwnCal, string>> = { tamil: 'shraddha_tithi', malayali: 'death_star', tithi: 'death_tithi' };
export const calName = (c: OwnCal) => OWN_CALENDARS.find((x) => x.id === c)!.name;
