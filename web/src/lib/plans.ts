/** Vatavan's plans by family size: living people in the tree (ancestors are free). Same limits as
 *  project/supabase/functions/vatavan/billing.ts and wizard/src/plans.js (tests/billing.test.mjs checks they agree).
 *  The count is worked out here, in the family's own site, and never sent anywhere: only the size word goes into the link. */
export type Size = 'small' | 'medium' | 'large' | 'clan';
export const LIMITS: Record<Size, number> = { small: 20, medium: 75, large: 125, clan: 200 };
export const SIZE_NAME: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large', clan: 'Clan' };
export const ORDER: Size[] = ['small', 'medium', 'large', 'clan'];

/** the plan a family of this many living people fits ('bigger' = more than Clan: write to us) */
export function sizeFor(living: number): Size | 'bigger' {
  return ORDER.find((z) => living <= LIMITS[z]) ?? 'bigger';
}
/** has the family grown past the plan it pays for? → the plan it needs now */
export function outgrown(plan: Size | null | undefined, living: number): Size | 'bigger' | null {
  if (!plan || !LIMITS[plan]) return null;
  return living > LIMITS[plan] ? sizeFor(living) : null;
}
