import { describe, expect, it } from 'vitest';
import { comebackEmail, comebackLines, comebackSubject, type ComebackRow } from './comeback';

const row = (o: Partial<ComebackRow> = {}): ComebackRow => ({ user_id: 'u', email: 'a@example.com', given_name: 'Meena', last_seen: '2026-11-01', questions: 0, question: null, photos: 0, notes: 0, joined: 0, ...o });

describe('"It\'s been a while" email', () => {
  it('leads with a question someone asked', () => {
    const r = row({ questions: 1, question: 'What was your wedding day like?', photos: 3 });
    expect(comebackLines(r)[0]).toContain('What was your wedding day like?');
    expect(comebackSubject(r)).toMatch(/A question is waiting/);
    expect(comebackEmail(r).html).toContain('#/talk');
  });
  it('otherwise counts what is new, in plain words', () => {
    const r = row({ photos: 1, notes: 2, joined: 3 });
    expect(comebackLines(r)).toEqual(['1 new photo in the family album', '2 new family notes', '3 relatives have joined']);
    expect(comebackSubject(r)).toMatch(/1 new photo/);
  });
  it('always says how to turn it off', () => {
    const m = comebackEmail(row({ notes: 1 }));
    expect(m.html).toContain('#/privacy');
    expect(m.text).toContain('#/privacy');
  });
  it('escapes what people wrote', () => {
    expect(comebackEmail(row({ questions: 1, question: '<b>hi</b>' })).html).not.toContain('<b>hi</b>');
  });
});
