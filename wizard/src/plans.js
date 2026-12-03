// Plans by family size, for vatavan.com's pages. Same numbers as project/supabase/functions/vatavan/billing.ts
// and web/src/lib/plans.ts (tests/billing.test.mjs checks they agree). Size = living people in the family tree.
export const SIZES = {
  small: { name: 'Small', people: 20, yearly: '₹2,990', monthly: '₹299' },
  medium: { name: 'Medium', people: 75, yearly: '₹4,990', monthly: '₹499' },
  large: { name: 'Large', people: 125, yearly: '₹7,990', monthly: '₹799' },
  clan: { name: 'Clan', people: 200, yearly: '₹14,990', monthly: '₹1,499' },
};
export const ORDER = ['small', 'medium', 'large', 'clan'];
export const FOUNDING_PLACES = 25;

/** older plans were just 'yearly' / 'monthly' at ₹14,990 / ₹1,499, now the Clan price */
export const sizeOf = (plan) => (plan === 'yearly' || plan === 'monthly' ? 'clan' : /^(small|medium|large|clan)_/.test(plan || '') ? plan.split('_')[0] : null);
export const periodOf = (plan) => (plan === 'yearly' || plan === 'monthly' ? plan : /_(yearly|monthly)$/.test(plan || '') ? plan.split('_')[1] : null);
export const isPaidPlan = (plan) => !!sizeOf(plan) && !!periodOf(plan);

/** 'Medium yearly' / 'Small monthly' */
export function planName(plan) {
  const s = SIZES[sizeOf(plan)], p = periodOf(plan);
  return s && p ? `${s.name} ${p}` : '';
}
/** 'Medium · ₹7,990 a year' */
export function planPrice(plan) {
  const s = SIZES[sizeOf(plan)], p = periodOf(plan);
  return s && p ? `${s[p]} a ${p === 'yearly' ? 'year' : 'month'}` : '';
}
/** the size to suggest: what the family site sent (#billing?size=medium), else the rough size from sign-up (its buckets are coarse) */
export function suggestedSize(fromLink, familySize) {
  if (SIZES[fromLink]) return fromLink;
  return { 'under-50': 'medium', '50-200': 'large', '200-plus': 'clan' }[familySize] || 'medium';
}
