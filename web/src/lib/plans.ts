/** Vatavan's plans on the shared platform: every feature in every plan; they differ only in photo space (GB).
 *  Same numbers as project/supabase/functions/vatavan/billing.ts and wizard/src/plans.js (tests/billing.test.mjs checks). */
export type Plan = 'free' | 'family' | 'lifetime';
export const PLAN_GB: Record<Plan, number> = { free: 2, family: 10, lifetime: 10 };
export const PLAN_NAME: Record<Plan, string> = { free: 'Free', family: 'Family', lifetime: 'Lifetime' };
