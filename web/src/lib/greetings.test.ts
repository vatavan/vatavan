import { describe, expect, it } from 'vitest';
import { greetingFor, greetingsOn, nextGreeting } from './greetings';

describe('festival greeting cards', () => {
  it('has a Tamil name and a line for the big festivals', () => {
    expect(greetingFor('Deepavali')).toMatchObject({ festival: 'Deepavali', ta: 'தீபாவளி' });
    expect(greetingFor('Navaratri begins')?.festival).toBe('Navaratri');
  });
  it('makes no card for days for the ancestors', () => {
    expect(greetingFor('Mahalaya Amavasai')).toBeNull();
    expect(greetingFor('Thai Amavasai')).toBeNull();
  });
  it('finds the card on the festival day and the evening before', () => {
    expect(greetingsOn('2026-11-24').map((g) => g.festival)).toContain('Karthigai Deepam');
    expect(nextGreeting('2026-11-24')).toMatchObject({ when: 'today' });
    expect(nextGreeting('2026-11-23')).toMatchObject({ when: 'tomorrow', key: '2026-11-24' });
  });
});
