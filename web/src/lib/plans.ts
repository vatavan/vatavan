/** Vatavan's plans by family size: living people in the tree (ancestors are free). Same limits as
 *  project/supabase/functions/vatavan/billing.ts and wizard/src/plans.js (tests/billing.test.mjs checks they agree).
 *  The count is worked out here, in the family's own site, and never sent anywhere: only the size word goes into the link. */
export type Size = 'small' | 'medium' | 'large';
export const LIMITS: Record<Size, number> = { small: 50, medium: 200, large: 600 };
export const SIZE_NAME: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

/** the plan a family of this many living people fits ('clan' = bigger than Large: write to us) */
export function sizeFor(living: number): Size | 'clan' {
  return living <= LIMITS.small ? 'small' : living <= LIMITS.medium ? 'medium' : living <= LIMITS.large ? 'large' : 'clan';
}
/** has the family grown past the plan it pays for? → the plan it needs now */
export function outgrown(plan: Size | null | undefined, living: number): Size | 'clan' | null {
  if (!plan || !LIMITS[plan]) return null;
  return living > LIMITS[plan] ? sizeFor(living) : null;
}
