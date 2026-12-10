/**
 * Writes the reminder messages. Pure functions, no network: easy to test.
 *
 * - Monthly digest (the 1st): every birthday and remembrance day in the month, and on the Family plan
 *   each one's days by their own calendar (star, tithi, Islamic, Parsi) and feast days, one line each.
 * - Daily: one ready-to-forward message per occasion today. People whose birth date
 *   isn't shared with the whole family get a private heads-up instead of a greeting.
 */
import { S } from './site';
import { birthRule, calOf, daysFor, deathRules, unpackFeast, type OwnDay } from '../../web/src/lib/owndays';

export interface FeedRow {
  id: string; name: string; given_name: string; gender: string; is_living: boolean; birth_year: number | null;
  birth_date: string | null; birth_shared: boolean; death_date: string | null;
  janma_nakshatram: string | null; shraddha_tithi: string | null; parents: string | null; partner: string | null;
  /** 0083: days by the person's own calendar (tithi, Tamil, Malayalam, Hijri, Parsi or the date) and a feast day */
  own_calendar?: string | null; birth_tithi?: string | null; death_tithi?: string | null; death_star?: string | null; feast_day?: string | null;
}

/** A calendar day (UTC midnight of the IST date). */
export type Day = Date;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const sign = () => `— ${S.FAMILY} family`;

export const todayIST = (now = new Date()): Day => {
  const t = new Date(now.getTime() + 330 * 60000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
};
const ymd = (d: Day) => d.toISOString().slice(0, 10);
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const isLeap = (y: number) => daysIn(y, 1) === 29;

interface MD { y: number | null; m: number; d: number }
/** "19830727" → month/day if both are known */
function md(s: string | null): MD | null {
  if (!s || !/^\d{8}$/.test(s)) return null;
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6);
  if (!m || !d) return null;
  return { y: y || null, m: m - 1, d };
}
/** The day this year's anniversary falls on (29 Feb → 28 Feb in other years). */
function inYear(x: MD, year: number): Day {
  const d = x.m === 1 && x.d === 29 && !isLeap(year) ? 28 : x.d;
  return new Date(Date.UTC(year, x.m, d));
}

const pron = (g: string) => (g === 'f' ? 'her' : g === 'm' ? 'him' : 'them');
const pos = (g: string) => (g === 'f' ? 'her' : g === 'm' ? 'his' : 'their');
const who = (r: FeedRow) => (r.parents ? `${r.gender === 'f' ? 'daughter' : r.gender === 'm' ? 'son' : 'child'} of ${r.parents}` : r.partner ? `${r.gender === 'f' ? 'wife' : r.gender === 'm' ? 'husband' : 'partner'} of ${r.partner}` : '');

export type Kind = 'birthday' | 'born' | 'passed' | 'tamil' | 'shraddham';
export interface Occasion { day: Day; kind: Kind; row: FeedRow; approx: boolean; detail?: string; title?: string; locked?: boolean }

/** Every occasion between `from` and `to` (inclusive). */
export function occasions(rows: FeedRow[], from: Day, to: Day, paid = true): Occasion[] {
  const out: Occasion[] = [];
  const within = (d: Day | null) => !!d && d >= from && d <= to;
  const years = [...new Set([from.getUTCFullYear(), to.getUTCFullYear()])];
  for (const r of rows) {
    const b = md(r.birth_date);
    if (b) for (const y of years) {
      const d = inYear(b, y);
      if (within(d)) out.push({ day: d, kind: r.is_living ? 'birthday' : 'born', row: r, approx: false });
    }
    const dd = !r.is_living ? md(r.death_date) : null;
    if (dd) for (const y of years) {
      const d = inYear(dd, y);
      if (within(d) && (dd.y === null || dd.y < y)) out.push({ day: d, kind: 'passed', row: r, approx: false });
    }
    // days by the person's own calendar (0082/0083), the Family plan: star, tithi, Islamic or Parsi birthdays and remembrance
    if (paid) {
      const f: Record<string, { value: string } | undefined> = {};
      for (const k of ['own_calendar', 'janma_nakshatram', 'shraddha_tithi', 'birth_tithi', 'death_tithi', 'death_star'] as const) if (r[k]) f[k] = { value: r[k]! };
      const cal = calOf(f, S.COMMUNITY);
      const rules: OwnDay[] = r.is_living ? [birthRule(cal, f, r.birth_date || undefined)].filter((x): x is OwnDay => !!x) : deathRules(cal, f, r.death_date);
      for (const o of rules) for (const y of years) for (const d of daysFor(o.rule, y))
        if (within(d.date) && !out.some((x) => x.row === r && x.day.getTime() === d.date.getTime() && x.kind !== 'birthday'))
          // worked out from a birth date that isn't shared with the whole family: a heads-up for the admin only
          out.push({ day: d.date, kind: r.is_living ? 'tamil' : 'shraddham', row: r, approx: true, detail: o.sub, title: o.title, locked: r.is_living && o.worked && !r.birth_shared });
    }
    const fd = r.is_living ? unpackFeast(r.feast_day || undefined) : null;
    if (fd) for (const y of years) { const d = new Date(Date.UTC(y, fd.m, fd.d)); if (within(d)) out.push({ day: d, kind: 'tamil', row: r, approx: false, detail: fd.saint || 'feast day', title: 'feast day' }); }
  }
  return out.sort((a, b) => a.day.getTime() - b.day.getTime() || a.row.name.localeCompare(b.row.name));
}

/** Ready-to-forward messages for today, plus private heads-ups for the admin. */
export function dailyMessages(rows: FeedRow[], today: Day, paid = true): string[] {
  const out: string[] = [];
  for (const o of occasions(rows, today, today, paid)) {
    const r = o.row, n = r.name, g = r.gender;
    const year = (s: string | null) => md(s)?.y;
    switch (o.kind) {
      case 'birthday':
        out.push(r.birth_shared
          ? `🎂 Today is *${n}*'s birthday! 🎉\nLet's all wish ${pron(g)} a very happy birthday.\n${sign()}`
          : `🔒 Just for you: today is *${n}*'s birthday${who(r) ? ` (${who(r)})` : ''}.\n${pos(g)[0].toUpperCase() + pos(g).slice(1)} birth date isn't shared with the whole family on the site yet, so please check before forwarding.`);
        break;
      case 'born':
        out.push(`🪔 Remembering *${n}*, born on this day${year(r.birth_date) ? ` in ${year(r.birth_date)}` : ''}.\nForever in our hearts. 🙏\n${sign()}`);
        break;
      case 'passed':
        out.push(`🪔 Remembering *${n}*, who left us on this day${year(r.death_date) ? ` in ${year(r.death_date)}` : ''}.\nForever in our hearts. 🙏\n${sign()}`);
        break;
      case 'tamil':
        if (o.locked) { out.push(`🔒 Just for you: today is *${n}*'s ${o.title} (${o.detail}).\n${pos(g)[0].toUpperCase() + pos(g).slice(1)} birth date isn't shared with the whole family on the site yet, so please check before forwarding.`); break; }
        out.push(`🌟 Today is *${n}*'s ${o.title || 'star birthday'} (${o.detail}). 🎉\n${sign()}${o.approx ? '\n\n_Worked out from their own calendar for India; please check with your panchang._' : ''}`);
        break;
      case 'shraddham':
        out.push(`🙏 Just for you: today should be *${n}*'s ${o.title || 'shraddham'} (${o.detail}).\nWorked out from their own calendar for India; please check with your panchang or moon sighting.`);
        break;
    }
  }
  return out;
}

/** The digest sent on the 1st of the month. */
export function monthlyMessage(rows: FeedRow[], year: number, month: number, opts: { shareable?: boolean; paid?: boolean } = {}): string | null {
  const from = new Date(Date.UTC(year, month, 1)), to = new Date(Date.UTC(year, month, daysIn(year, month)));
  // the shareable version leaves out birthdays that aren't shared with the whole family
  const all = occasions(rows, from, to, opts.paid ?? true).filter((o) => !opts.shareable || ((o.kind !== 'birthday' || o.row.birth_shared) && !o.locked));
  if (!all.length) return null;
  const day = (o: Occasion) => `${o.approx ? '~' : ''}${o.day.getUTCDate()} ${SHORT[month]}`;
  const line = (o: Occasion) => {
    const r = o.row;
    switch (o.kind) {
      case 'birthday': return `${day(o)} – ${r.name}${who(r) ? ` (${who(r)})` : ''}${r.birth_shared ? '' : ' 🔒'}`;
      case 'born': return `${day(o)} – ${r.name}, born on this day${md(r.birth_date)?.y ? ` in ${md(r.birth_date)!.y}` : ''}`;
      case 'passed': return `${day(o)} – ${r.name}, passed away${md(r.death_date)?.y ? ` in ${md(r.death_date)!.y}` : ''}`;
      default: return `${day(o)} – ${r.name}: ${o.title || ''} (${o.detail})${o.locked ? ' 🔒' : ''}`;
    }
  };
  const sec = (title: string, kinds: Kind[]) => {
    const xs = all.filter((o) => kinds.includes(o.kind));
    return xs.length ? `${title}\n${xs.map(line).join('\n')}` : '';
  };
  const parts = [
    `🗓️ *${MONTHS[month]} in our family*`,
    sec('🎂 *Birthdays*', ['birthday']),
    sec('🪔 *Remembering*', ['born', 'passed']),
    sec('🌟 *By their own calendar*', ['tamil']),
    sec('🙏 *Remembrance by their own calendar*', ['shraddham']),
    sign(),
  ].filter(Boolean);
  const notes: string[] = [];
  if (all.some((o) => (o.kind === 'birthday' && !o.row.birth_shared) || o.locked)) notes.push('🔒 = birth date not shared with the whole family yet. Please ask before forwarding those.');
  if (all.some((o) => o.approx)) notes.push('~ = worked out from each one’s own calendar for India; please check with your panchang or moon sighting.');
  return parts.join('\n\n') + (notes.length ? `\n\n_${notes.join('\n')}_` : '');
}

export { ymd };
