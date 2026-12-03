import { describe, expect, it } from 'vitest';
import { cronsDue, DAILY, PUSH, TEN } from './index';

describe('one trigger for hosted sites', () => {
  it('runs the same jobs at the same times as the three triggers', () => {
    expect(cronsDue(new Date('2026-12-03T05:07:00Z'))).toEqual([PUSH]);
    expect(cronsDue(new Date('2026-12-03T05:10:00Z'))).toEqual([PUSH, TEN]);
    expect(cronsDue(new Date('2026-12-03T01:30:00Z'))).toEqual([PUSH, TEN, DAILY]);
  });
});
