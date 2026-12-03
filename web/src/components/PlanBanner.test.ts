import { describe, expect, it } from 'vitest';
import { planMessage } from './PlanBanner';

describe('plan banner for admins of hosted sites', () => {
  const now = Date.parse('2026-12-08T10:00:00+05:30');
  it('stays quiet until the last 3 days of the trial, and once a plan is chosen', () => {
    expect(planMessage({ state: 'trial', trial_ends_at: '2026-12-20T10:00:00+05:30' }, now)).toBe(null);
    expect(planMessage({ state: 'active' }, now)).toBe(null);
    expect(planMessage({ state: null }, now)).toBe(null);
  });
  it('says when the trial ends, and what to do after it has', () => {
    expect(planMessage({ state: 'trial', trial_ends_at: '2026-12-10T10:00:00+05:30' }, now)).toMatch(/ends on Thu, 10 Dec/);
    expect(planMessage({ state: 'grace', trial_ends_at: '2026-12-01', grace_ends_at: '2026-12-08' }, now)).toMatch(/Choose a plan by/);
    expect(planMessage({ state: 'paused' }, now)).toMatch(/has ended/);
  });
});
