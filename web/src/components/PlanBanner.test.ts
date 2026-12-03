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
    expect(planMessage({ state: 'grace', trial_ends_at: '2026-12-01', grace_ends_at: '2026-12-08' }, now)!.text).toMatch(/Choose a plan by/);
    expect(planMessage({ state: 'paused' }, now)!.urgent).toBe(true);
  });
  it('says nothing once a plan is chosen, or on self-hosted sites', () => {
    expect(planMessage({ state: 'active' }, now)).toBe(null);
    expect(planMessage({ state: null }, now)).toBe(null);
    expect(planMessage({ state: 'active', size: 'small' }, now, 41)).toBe(null);
  });
  it('suggests the size that fits during the trial, linking with the size word only', () => {
    const m = planMessage({ state: 'trial', trial_ends_at: '2026-12-10T10:17:45+05:30' }, now, 83)!;
    expect(m.text).toMatch(/83 living people, your family fits Medium/);
    expect(planUrl(m.size)).toBe('https://vatavan.com/#billing?size=medium');
    expect(planUrl('clan')).toBe('https://vatavan.com/#billing');
  });
  it('tells admins calmly when the family has outgrown its plan', () => {
    const m = planMessage({ state: 'active', size: 'small' }, now, 63)!;
    expect(m.text).toMatch(/grown past the Small plan \(50 living people; you have 63\)\. Choose Medium/);
    expect(m.urgent).toBe(false);
    expect(planMessage({ state: 'active', size: 'large' }, now, 700)!.text).toMatch(/write to hello@vatavan.com/i);
  });
  it('sizes: Small to 50, Medium to 200, Large to 600, then a clan', () => {
    expect([sizeFor(0), sizeFor(50), sizeFor(51), sizeFor(200), sizeFor(201), sizeFor(600), sizeFor(601)]).toEqual(['small', 'small', 'medium', 'medium', 'large', 'large', 'clan']);
    expect(outgrown('medium', 150)).toBe(null);
    expect(outgrown('medium', 250)).toBe('large');
    expect(outgrown(null, 999)).toBe(null);
  });
});
