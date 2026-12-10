import { describe, it, expect } from 'vitest';
import { RELEASES, byDate } from './whatsnew';

describe('What’s New by date', () => {
  it('puts every release under exactly one day, newest day first', () => {
    const days = byDate();
    expect(days.reduce((n, d) => n + d.features.length, 0)).toBe(RELEASES.length);
    expect(new Set(days.map(d => d.date)).size).toBe(days.length);
    for (let i = 1; i < days.length; i++) expect(days[i - 1].date > days[i].date).toBe(true);
  });
  it('keeps one day together even if written apart', () => {
    const n = { icon: '•', text: 'x' };
    const days = byDate([{ date: '2026-01-02', title: 'a', notes: [n] }, { date: '2026-01-01', title: 'b', notes: [n] }, { date: '2026-01-02', title: 'c', notes: [n] }]);
    expect(days.map(d => d.date)).toEqual(['2026-01-02', '2026-01-01']);
    expect(days[0].features.length + days[1].features.length).toBe(3);
  });
});
