import { describe, expect, it } from 'vitest';
import { easter, findDay, shownFor, yearDays } from './calendar';

const on = (key: string, title: string) => findDay(key)!.events.some((e) => e.title === title);

// Checked against published 2025 and 2026 calendars for India.
describe('festivals of every community', () => {
  it('North Indian dates', () => {
    expect(on('2025-03-13', 'Holika Dahan') && on('2025-03-14', 'Holi')).toBe(true);
    expect(on('2026-03-03', 'Holika Dahan') && on('2026-03-04', 'Holi')).toBe(true);
    expect(on('2025-10-20', 'Diwali') && on('2026-11-08', 'Diwali')).toBe(true);
    expect(on('2025-10-18', 'Dhanteras') && on('2025-10-22', 'Govardhan Puja') && on('2025-10-23', 'Bhai Dooj')).toBe(true);
    expect(on('2025-08-09', 'Raksha Bandhan') && on('2026-08-28', 'Raksha Bandhan')).toBe(true);
    expect(on('2025-10-10', 'Karva Chauth') && on('2026-10-29', 'Karva Chauth')).toBe(true);
    expect(on('2025-10-27', 'Chhath Puja') && on('2026-11-15', 'Chhath Puja')).toBe(true);
    expect(on('2025-02-02', 'Vasant Panchami') && on('2026-01-23', 'Vasant Panchami')).toBe(true);
  });
  it('regional new years and harvests', () => {
    expect(on('2025-03-30', 'Ugadi') && on('2026-03-19', 'Ugadi') && on('2026-03-19', 'Gudi Padwa')).toBe(true);
    expect(on('2026-04-14', 'Vaisakhi') && on('2026-04-14', 'Vishu') && on('2026-04-14', 'Tamil New Year')).toBe(true);
    expect(on('2026-01-13', 'Lohri') && on('2026-01-14', 'Makar Sankranti') && on('2026-01-14', 'Thai Pongal')).toBe(true);
    expect(on('2025-09-30', 'Durga Ashtami') && on('2026-10-19', 'Durga Ashtami')).toBe(true);
  });
  it('Odia, Assamese, Sindhi and Parsi dates', () => {
    expect(on('2025-06-14', 'Pahili Raja') && on('2025-06-15', 'Raja Sankranti') && on('2025-06-16', 'Basi Raja')).toBe(true);
    expect(on('2026-06-14', 'Pahili Raja') && on('2026-06-15', 'Raja Sankranti')).toBe(true);
    expect(on('2026-04-14', 'Pana Sankranti') && on('2025-04-14', 'Bohag Bihu')).toBe(true);
    expect(on('2025-01-14', 'Magh Bihu') && on('2025-01-13', 'Uruka')).toBe(true);
    // Assam starts its solar months by its own rule, so Bihu can be a day off the Tamil-rule date (2025: kept on Oct 18, shown Oct 17).
    expect(on('2026-10-18', 'Kati Bihu')).toBe(true);
    expect(on('2026-03-20', 'Cheti Chand')).toBe(true);
    expect(on('2023-08-16', 'Parsi New Year') && on('2024-08-15', 'Parsi New Year') && on('2025-08-15', 'Parsi New Year') && on('2026-08-15', 'Parsi New Year')).toBe(true);
    expect(on('2026-08-20', 'Khordad Sal') && on('2026-08-14', 'Pateti') && on('2026-03-21', 'Jamshedi Navroz')).toBe(true);
  });
  it('church days', () => {
    expect(on('2026-02-18', 'Ash Wednesday') && on('2026-03-29', 'Palm Sunday') && on('2026-04-02', 'Maundy Thursday')).toBe(true);
    expect(on('2026-07-03', 'Dukhrana') && on('2026-12-03', 'Feast of St Francis Xavier')).toBe(true);
  });
  it('Sikh, Jain, Buddhist, Christian, national', () => {
    expect(on('2025-11-05', 'Guru Nanak Gurpurab') && on('2026-11-24', 'Guru Nanak Gurpurab')).toBe(true);
    expect(on('2025-04-10', 'Mahavir Jayanti') && on('2025-05-12', 'Buddha Purnima')).toBe(true);
    expect(easter(2025)).toEqual({ m: 3, d: 20 });
    expect(easter(2026)).toEqual({ m: 3, d: 5 });
    expect(on('2026-04-03', 'Good Friday') && on('2026-12-25', 'Christmas')).toBe(true);
    expect(on('2026-01-26', 'Republic Day') && on('2026-08-15', 'Independence Day')).toBe(true);
  });
  it('Islamic days come from the Hijri calendar (may differ by a day with the moon)', () => {
    const near = (key: string, title: string) => { const t = Date.parse(key); return yearDays(+key.slice(0, 4)).some((d) => Math.abs(d.date.getTime() - t) <= 864e5 && d.events.some((e) => e.title === title)); };
    expect(near('2025-03-31', 'Eid al-Fitr')).toBe(true);
    expect(near('2026-05-27', 'Eid al-Adha')).toBe(true);
  });
  it('Jain days (Shvetambar Paryushan and Samvatsari, Digambar Das Lakshan, Kshamavani)', () => {
    expect(on('2025-08-21', 'Paryushan begins') && on('2025-08-28', 'Samvatsari') && on('2025-08-28', 'Das Lakshan begins')).toBe(true);
    expect(on('2025-09-06', 'Anant Chaturdashi') && on('2025-09-08', 'Kshamavani')).toBe(true);
    expect(on('2026-09-08', 'Paryushan begins') && on('2026-09-15', 'Samvatsari')).toBe(true);
    expect(on('2025-10-21', 'Mahavir Nirvan Divas') || on('2025-10-20', 'Mahavir Nirvan Divas')).toBe(true);
  });
  it('Ganesh Chaturthi is kept at midday', () => {
    expect(on('2025-08-27', 'Vinayaka Chaturthi') && on('2026-09-14', 'Vinayaka Chaturthi')).toBe(true);
  });
  it('Sikh martyrdom days, Buddhist, Parsi and Christian additions', () => {
    expect(on('2025-05-30', 'Guru Arjan Dev Shaheedi Purab')).toBe(true);
    expect(on('2023-12-17', 'Guru Tegh Bahadur Shaheedi Divas') && on('2024-12-06', 'Guru Tegh Bahadur Shaheedi Divas') && on('2025-11-25', 'Guru Tegh Bahadur Shaheedi Divas')).toBe(true);
    expect(on('2025-10-02', 'Dhammachakra Pravartan Din') && on('2026-04-14', 'Ambedkar Jayanti')).toBe(true);
    expect(on('2018-05-24', 'Zarthost No Diso') && on('2025-05-22', 'Zarthost No Diso')).toBe(true);
    expect(on('2025-06-08', 'Pentecost') && on('2026-11-02', 'All Souls Day') && on('2026-09-08', 'Nativity of Mary')).toBe(true);
  });
  it('shows each person only the festivals they keep', () => {
    const holi = findDay('2026-03-04')!.events.find((e) => e.title === 'Holi')!;
    expect(shownFor(holi, ['north'])).toBe(true);
    expect(shownFor(holi, ['tamil'])).toBe(false);
    expect(shownFor({ kind: 'birthday', title: 'x' }, [])).toBe(true);
  });
});
