import type { EventKind, FamilyEvent, Rsvp } from './types';

/** Family events (0051): words, dates, the calendar file and the head count. Pure functions, tested in events.test.ts. */
export const KIND_LABEL: Record<EventKind, string> = {
  wedding: 'Wedding', engagement: 'Engagement', birthday: 'Birthday', function: 'Family function', pooja: 'Prayer or ceremony', reunion: 'Get-together', other: 'Other',
};
export const KIND_ICON: Record<EventKind, string> = { wedding: '💍', engagement: '💐', birthday: '🎂', function: '🪔', pooja: '🙏', reunion: '🤝', other: '📅' };

const TZ = 'Asia/Kolkata';
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
/** "Sat 12 Dec 2026, 10:30 am – 1:00 pm" */
export function whenText(e: Pick<FamilyEvent, 'starts_at' | 'ends_at' | 'all_day'>): string {
  const d = dayOf(e.starts_at);
  if (e.all_day) {
    if (e.ends_at && dayOf(e.ends_at) !== d) return `${d} – ${dayOf(e.ends_at)}`;
    return d;
  }
  if (!e.ends_at) return `${d}, ${timeOf(e.starts_at)}`;
  return dayOf(e.ends_at) === d ? `${d}, ${timeOf(e.starts_at)} – ${timeOf(e.ends_at)}` : `${d}, ${timeOf(e.starts_at)} – ${dayOf(e.ends_at)}, ${timeOf(e.ends_at)}`;
}
/** The date (YYYY-MM-DD) an event falls on in India. */
export const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
/** Date and time typed in the form (India time) → an ISO timestamp. */
export const fromIst = (date: string, time?: string) => new Date(`${date}T${time || '00:00'}:00+05:30`).toISOString();
/** An ISO timestamp → the form's date and time fields (India time). */
export function toIst(iso: string): { date: string; time: string } {
  const s = new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

export const isPast = (e: Pick<FamilyEvent, 'starts_at' | 'ends_at'>, now = Date.now()) => new Date(e.ends_at || e.starts_at).getTime() < now - 6 * 3600000;

/** Head count from the answers. */
export function headcount(rs: Rsvp[]) {
  const c = { yes: 0, maybe: 0, no: 0, adults: 0, kids: 0 };
  for (const r of rs) { c[r.answer]++; if (r.answer === 'yes') { c.adults += r.adults; c.kids += r.kids; } }
  return c;
}

const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => `\\${m}`);
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsDay = (d: string) => d.replace(/-/g, '');
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return 'family.invalid'; } };
/** An .ics file so the event lands in the phone's own calendar. Only what the invitee already sees. */
export function icsFor(e: FamilyEvent, url: string): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//vatavan//events//EN', 'BEGIN:VEVENT', `UID:${e.id}@${hostOf(url)}`, `DTSTAMP:${icsTime(new Date().toISOString())}`];
  if (e.all_day) {
    const start = istDate(e.starts_at);
    const end = new Date(Date.parse(istDate(e.ends_at || e.starts_at)) + 86400000).toISOString().slice(0, 10);
    lines.push(`DTSTART;VALUE=DATE:${icsDay(start)}`, `DTEND;VALUE=DATE:${icsDay(end)}`);
  } else {
    lines.push(`DTSTART:${icsTime(e.starts_at)}`, `DTEND:${icsTime(e.ends_at || new Date(Date.parse(e.starts_at) + 2 * 3600000).toISOString())}`);
  }
  lines.push(`SUMMARY:${icsEsc(e.title)}`);
  if (e.place) lines.push(`LOCATION:${icsEsc(e.place)}`);
  lines.push(`DESCRIPTION:${icsEsc(`${e.details ? e.details.slice(0, 500) + '\n\n' : ''}${url}`)}`, `URL:${url}`, 'END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
