import { describe, expect, it } from 'vitest';
import { planMessage, planUrl } from './PlanBanner';
import { outgrown, sizeFor } from '../lib/plans';

describe('plan banner for admins of hosted sites', () => {
  const now = Date.parse('2026-12-03T15:00:00+05:30');
  it('shows calmly during the trial, with the days left', () => {
    const m = planMessage({ state: 'trial', trial_ends_at: '2026-12-10T10:17:45+05:30' }, now)!;
    expect(m.text).toMatch(/has 7 days left, until Thu, 10 Dec/);
    expect(m.urgent).toBe(false);
  });
  it('gets urgent in the last 3 days and after the trial', () => {
    expect(planMessage({ state: 'trial', trial_ends_at: '2026-12-05T10:00:00+05:30' }, now)!.urgent).toBe(true);
    expect(planMessage({ state: 'trial', trial_ends_at: '2026-12-05T10:00:00+05:30' }, now)!.text).toMatch(/email you the family’s records/);
    expect(planMessage({ state: 'grace', trial_ends_at: '2026-12-01', grace_ends_at: '2026-12-08' }, now)!.text).toMatch(/emailing you the family’s records/);
    expect(planMessage({ state: 'paused' }, now)!.urgent).toBe(true);
  });
  it('says nothing once a plan is chosen, or on self-hosted sites', () => {
    expect(planMessage({ state: 'active' }, now)).toBe(null);
    expect(planMessage({ state: null }, now)).toBe(null);
    expect(planMessage({ state: 'active', size: 'medium' }, now, 41)).toBe(null);
  });
  it('suggests the size that fits during the trial, linking with the size word only', () => {
    const m = planMessage({ state: 'trial', trial_ends_at: '2026-12-10T10:17:45+05:30' }, now, 39)!;
    expect(m.text).toMatch(/39 living people, your family fits Medium/);
    expect(planUrl(m.size)).toBe('https://vatavan.com/#billing?size=medium');
    expect(planUrl('clan')).toBe('https://vatavan.com/#billing?size=clan');
    expect(planUrl('bigger')).toBe('https://vatavan.com/#billing');
  });
  it('tells admins calmly when the family has outgrown its plan', () => {
    const m = planMessage({ state: 'active', size: 'small' }, now, 23)!;
    expect(m.text).toMatch(/grown past the Small plan \(20 living people; you have 23\)\. Choose Medium/);
    expect(m.urgent).toBe(false);
    expect(planMessage({ state: 'active', size: 'clan' }, now, 230)!.text).toMatch(/write to hello@vatavan.com/i);
  });
  it('sizes: Small to 20, Medium to 75, Large to 125, Clan to 200, then by email', () => {
    expect([20, 21, 75, 76, 125, 126, 200, 201].map(sizeFor)).toEqual(['small', 'medium', 'medium', 'large', 'large', 'clan', 'clan', 'bigger']);
    expect(outgrown('medium', 70)).toBe(null);
    expect(outgrown('medium', 100)).toBe('large');
    expect(outgrown(null, 999)).toBe(null);
  });
  it('speaks of a lapsed paid plan, not the trial', () => {
    const now = Date.parse('2026-12-04T10:00:00+05:30');
    const g = planMessage({ state: 'grace', size: 'medium', grace_ends_at: '2026-12-09T10:00:00+05:30' }, now, 40)!;
    expect(g.text).toMatch(/plan has ended or a payment/);
    expect(g.size).toBe('medium');
    expect(planMessage({ state: 'paused', size: 'small' }, now)!.text).toMatch(/plan has ended/);
    expect(planMessage({ state: 'paused' }, now)!.text).toMatch(/free trial/);
  });
});
