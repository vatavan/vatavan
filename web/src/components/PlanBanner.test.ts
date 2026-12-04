import { describe, expect, it } from 'vitest';
import { planMessage, PLAN_URL } from './PlanBanner';
import { PLAN_GB } from '../lib/plans';

describe('plan banner for admins of older hosted sites', () => {
  const now = Date.parse('2026-12-03T15:00:00+05:30');
  it('shows calmly during the trial, with the days left', () => {
    const m = planMessage({ state: 'trial', trial_ends_at: '2026-12-10T10:17:45+05:30' }, now)!;
    expect(m.text).toMatch(/has 7 days left, until Thu, 10 Dec/);
    expect(m.urgent).toBe(false);
  });
  it('gets urgent in the last 3 days and after the trial', () => {
    expect(planMessage({ state: 'trial', trial_ends_at: '2026-12-05T10:00:00+05:30' }, now)!.urgent).toBe(true);
    expect(planMessage({ state: 'grace', trial_ends_at: '2026-12-01', grace_ends_at: '2026-12-08' }, now)!.text).toMatch(/emailing you the family’s records/);
    expect(planMessage({ state: 'paused' }, now)!.urgent).toBe(true);
  });
  it('says nothing on shared sites (always active), with a plan, or on self-hosted sites', () => {
    expect(planMessage({ state: 'active' }, now)).toBe(null);
    expect(planMessage({ state: null }, now)).toBe(null);
  });
  it('speaks of a lapsed paid plan, not the trial', () => {
    expect(planMessage({ state: 'grace', size: 'medium', grace_ends_at: '2026-12-09T10:00:00+05:30' }, now)!.text).toMatch(/plan has ended or a payment/);
  });
  it('links to the plan page; plans differ only in photo space', () => {
    expect(PLAN_URL).toBe('https://vatavan.com/#billing');
    expect(PLAN_GB).toEqual({ free: 2, family: 10, lifetime: 10 });
  });
});
