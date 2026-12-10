import { describe, expect, it } from 'vitest';
import { birthRule, calOf, daysFor, deathRules, defaultOwnCal, packLunar, unpackLunar, amantaMonth, purnimantaMonth, unpackFeast, parsiDay } from './owndays';

const inRange = (key: string, a: string, b: string) => key >= a && key <= b;

describe('days by your own calendar', () => {
  it('picks a first guess from the tradition, and a person’s own choice wins', () => {
    expect(defaultOwnCal('tamil_iyer')).toBe('tamil');
    expect(defaultOwnCal('gujarati')).toBe('tithi');
    expect(defaultOwnCal('urdu')).toBe('hijri');
    expect(defaultOwnCal('goan_catholic')).toBe('date');
    expect(defaultOwnCal('punjabi')).toBe('date');
    expect(calOf({ own_calendar: { value: 'parsi' } }, 'tamil')).toBe('parsi');
    expect(calOf({ own_calendar: { value: 'caste' } }, 'hindi')).toBe('tithi');
    expect(calOf({ shraddha_tithi: { value: 'Purattasi|Amavasai' } }, 'hindi')).toBe('tamil');
    expect(calOf({ death_tithi: { value: 'Bhadrapada|Amavasya' } }, 'tamil')).toBe('tithi');
  });
  it('a shraddh by tithi follows the lunar month: someone who passed on Diwali 2025 is remembered on Diwali 2026', () => {
    const [main, pitru] = deathRules('tithi', {}, '20251021');
    expect(main.worked).toBe(true);
    const day = daysFor(main.rule, 2026)[0];
    expect(inRange(day.key, '2026-11-07', '2026-11-10')).toBe(true);
    const p = daysFor(pitru.rule, 2026)[0];
    expect(inRange(p.key, '2026-09-20', '2026-10-15')).toBe(true);
  });
  it('a recorded star birthday falls in its Tamil month', () => {
    const b = birthRule('tamil', { janma_nakshatram: { value: 'Avani|Moolam' } })!;
    expect(b.worked).toBe(false);
    const [d] = daysFor(b.rule, 2026);
    expect(d.tamilMonth).toBe(4);
  });
  it('a barsi by the Islamic date moves about eleven days a year', () => {
    const [b] = deathRules('hijri', {}, '20250330');
    if (!b) return;   // no Islamic calendar in this runtime
    const [d] = daysFor(b.rule, 2026);
    expect(inRange(d.key, '2026-03-17', '2026-03-23')).toBe(true);
  });
  it('a Parsi roj birthday comes back on the same Parsi day', () => {
    const b = birthRule('parsi', {}, '20100815')!;
    const [d] = daysFor(b.rule, 2026);
    expect(parsiDay(d.date)).toBe(parsiDay(new Date(Date.UTC(2010, 7, 15))));
  });
  it('calendar-date families get nothing extra; feast days and month names round-trip', () => {
    expect(birthRule('date', {}, '19800101')).toBeNull();
    expect(deathRules('date', {}, '19800101')).toEqual([]);
    expect(unpackLunar(packLunar(5, 19))).toEqual({ lunar: 5, tithi: 19 });
    expect(amantaMonth(purnimantaMonth(5, 19), 19)).toBe(5);
    expect(purnimantaMonth(5, 3)).toBe(5);
    expect(unpackFeast('1203|St Francis Xavier')).toEqual({ m: 11, d: 3, saint: 'St Francis Xavier' });
    expect(unpackFeast('1340|x')).toBeNull();
  });
});
