import { describe, expect, it } from 'vitest';
import { fromIst, headcount, icsFor, istDate, isPast, toIst, whenText } from './events';
import type { FamilyEvent, Rsvp } from './types';

const ev = (o: Partial<FamilyEvent> = {}): FamilyEvent => ({ id: 'e1', title: 'Ravi’s naming ceremony, Chennai', kind: 'function', starts_at: fromIst('2026-12-12', '09:15'), ends_at: null, all_day: false,
  place: 'Mandapam; Chennai', map_url: null, details: 'Lunch after.', to_persons: null, rsvp_by: null, created_by: 'u', created_person: 'P1', created_at: '', edited_at: null, cancelled_at: null, ...o });

describe('events', () => {
  it('keeps the date and time typed in India, whatever the phone’s time zone', () => {
    expect(fromIst('2026-12-12', '09:15')).toBe('2026-12-12T03:45:00.000Z');
    expect(toIst('2026-12-12T03:45:00.000Z')).toEqual({ date: '2026-12-12', time: '09:15' });
    expect(istDate('2026-12-11T20:00:00.000Z')).toBe('2026-12-12');   // 1:30 am the next day in India
  });
  it('says when, with and without a time and an end', () => {
    expect(whenText(ev())).toMatch(/Sat.*12 Dec.*2026.*9:15/);
    expect(whenText(ev({ all_day: true, starts_at: fromIst('2026-12-12') }))).not.toMatch(/:/);
    expect(whenText(ev({ ends_at: fromIst('2026-12-12', '13:00') }))).toMatch(/9:15.*–.*1:00/);
  });
  it('counts who is coming (only "yes" adds heads)', () => {
    const r = (answer: Rsvp['answer'], adults: number, kids: number): Rsvp => ({ event_id: 'e1', user_id: answer + adults, person_id: null, answer, adults, kids, note: '', updated_at: '' });
    expect(headcount([r('yes', 2, 1), r('yes', 1, 0), r('maybe', 2, 2), r('no', 0, 0)])).toEqual({ yes: 2, maybe: 1, no: 1, adults: 3, kids: 1 });
  });
  it('knows when an event is over', () => {
    const now = Date.parse('2026-12-13T00:00:00Z');
    expect(isPast(ev(), now)).toBe(true);
    expect(isPast(ev({ starts_at: '2026-12-20T00:00:00Z' }), now)).toBe(false);
  });
  it('makes a calendar file with escaped text and the link', () => {
    const f = icsFor(ev(), 'https://sharma.example.org/#/events/e1');
    expect(f).toContain('DTSTART:20261212T034500Z');
    expect(f).toContain('SUMMARY:Ravi’s naming ceremony\\, Chennai');
    expect(f).toContain('LOCATION:Mandapam\\; Chennai');
    expect(f).toContain('URL:https://sharma.example.org/#/events/e1');
    expect(f.split('\r\n').length).toBeGreaterThan(8);
    const day = icsFor(ev({ all_day: true, starts_at: fromIst('2026-12-12') }), 'x');
    expect(day).toContain('DTSTART;VALUE=DATE:20261212');
    expect(day).toContain('DTEND;VALUE=DATE:20261213');
  });
});
