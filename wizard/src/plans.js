// Plans on the shared platform, for vatavan.com's pages. Same numbers as project/supabase/functions/vatavan/billing.ts
// and web/src/lib/plans.ts (tests/billing.test.mjs checks they agree). Every plan has every feature; plans differ by storage.
export const PLANS = {
  free: { name: 'Free', gb: 2, price: '₹0', per: '', blurb: 'Everything, with 2 GB of storage for photographs and documents. Pay what you like to support Vatavan, if you want to.' },
  family: { name: 'Family', gb: 10, price: '₹999', per: 'a year', blurb: '10 GB of storage. Renews every year; stop any time and the website goes back to Free.' },
  lifetime: { name: 'Lifetime', gb: 10, price: '₹9,999', per: 'once', blurb: '10 GB of storage, for as long as Vatavan runs. Pay once, never again.' },
};
export const ORDER = ['free', 'family', 'lifetime'];
export const STORAGE_PACK = { gb: 10, price: '₹399', per: 'a year' };
export const SUPPORT = { min: 99, max: 50000, picks: [199, 499, 999] };
export const VOUCHER_PERCENT = 25;

/** the plan a family is on, from /family/status's `plans` (shared families) */
export function currentPlan(plans) {
  if (!plans) return 'free';
  if (plans.lifetime) return 'lifetime';
  return plans.family ? 'family' : 'free';
}
/** photo space: the plan's, plus 10 GB per extra-space pack (Family and Lifetime only) */
export const quotaGb = (plan, packs = 0) => (PLANS[plan]?.gb ?? 2) + (plan === 'free' ? 0 : (packs | 0) * STORAGE_PACK.gb);

/** the sign-up's "how many living people" choices (only helps us understand families; it doesn't decide the price) */
export const SIZE_CHOICES = [['small', 'Up to 20'], ['medium', '21 to 75'], ['large', '76 to 125'], ['clan', '126 to 200'], ['bigger', 'Over 200']];
