// Plans on the shared platform, for vatavan.com's pages. Same numbers as project/supabase/functions/vatavan/billing.ts
// and web/src/lib/plans.ts (tests/billing.test.mjs checks they agree). Free has the essentials; Family and Lifetime add the features in PAID_FEATURES and more storage.
export const PLANS = {
  free: { name: 'Free', gb: 2, price: '₹0', per: '', blurb: 'The family tree, records, calendar and reminders, family notes, one upcoming event at a time and 2 GB of storage.' },
  family: { name: 'Family', gb: 10, price: '₹999', per: 'a year', blurb: 'Everything in Free, plus the features below and 10 GB of storage. Renews every year; stop any time and the website goes back to Free.' },
  lifetime: { name: 'Lifetime', gb: 25, price: '₹4,999', per: 'once', blurb: 'Everything in Family, paid once, plus connecting a web address your family owns, a print-shop file of the tree and 25 GB of storage. Yours for as long as Vatavan runs.' },
};
export const ORDER = ['free', 'family', 'lifetime'];
/** what Free includes, and what Family and Lifetime add (enforced on the family sites: migration 0067, web/src/lib/site.ts PAID) */
export const FREE_FEATURES = ['Family tree with every generation', 'Profiles with per-detail privacy', 'Calendar, birthdays, festivals and email reminders', 'Family notes and photos', 'One upcoming family event at a time', 'Reply to letters a relative writes to you', 'Traditions and family words in your language', '2 GB of storage'];
export const PAID_FEATURES = ['Letters: write to one relative, privately', 'Family events with replies, as many as you like', 'Days by your own calendar: tithi, star, Islamic or Parsi birthdays and remembrance days, Pitru Paksha, feast days', 'AI writing help: fix grammar, make it clearer, shorter or warmer', 'AI voice to text: speak in any language, get it written in English', 'Download the family tree (GEDCOM and print-ready chart)', 'Family photo slideshow on the Home page', 'Family health for the admin: who has joined and whom to ask next', 'Colour themes', '10 GB of storage, and more when you need it'];
export const LIFETIME_FEATURES = ['Everything in Family, paid once', 'Your own web address (like yourfamily.com): you register and renew it, we connect it', 'A print-shop file of the tree for weddings and 60th birthdays', '25 GB of storage'];
export const STORAGE_PACK = { gb: 10, price: '₹399', per: 'a year' };
export const SUPPORT = { min: 99, max: 50000, picks: [199, 499, 999] };
export const VOUCHER_PERCENT = 10;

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
