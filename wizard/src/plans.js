// Plans by family size, for vatavan.com's pages. Same numbers as project/supabase/functions/vatavan/billing.ts
// and web/src/lib/plans.ts (tests/billing.test.mjs checks they agree). Size = living people in the family tree.
export const SIZES = {
  small: { name: 'Small', people: 50, yearly: '₹4,990', monthly: '₹499' },
  medium: { name: 'Medium', people: 200, yearly: '₹7,990', monthly: '₹799' },
  large: { name: 'Large', people: 600, yearly: '₹14,990', monthly: '₹1,499' },
};
export const ORDER = ['small', 'medium', 'large'];
export const FOUNDING_PLACES = 25;

/** older plans were just 'yearly' / 'monthly' at the Large price */
export const sizeOf = (plan) => (plan === 'yearly' || plan === 'monthly' ? 'large' : /^(small|medium|large)_/.test(plan || '') ? plan.split('_')[0] : null);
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
/** the size to suggest: what the family site sent (#billing?size=medium), else the rough size from sign-up */
export function suggestedSize(fromLink, familySize) {
  if (SIZES[fromLink]) return fromLink;
  return { 'under-50': 'small', '50-200': 'medium', '200-plus': 'large' }[familySize] || 'small';
}
