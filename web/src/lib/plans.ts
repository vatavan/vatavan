/** Vatavan's plans on the shared platform. Free has the essentials; Family and Lifetime add the paid features and more
 *  storage. Same numbers and lists as project/supabase/functions/vatavan/billing.ts and wizard/src/plans.js
 *  (tests/billing.test.mjs checks they agree). */
export type Plan = 'free' | 'family' | 'lifetime';
export const PLAN_GB: Record<Plan, number> = { free: 2, family: 10, lifetime: 25 };
export const PLAN_NAME: Record<Plan, string> = { free: 'Free', family: 'Family', lifetime: 'Lifetime' };
export const PLAN_PRICE: Record<Plan, string> = { free: '₹0', family: '₹999 a year', lifetime: '₹4,999 once' };
export const FREE_FEATURES = ['Family tree with every generation', 'Profiles with per-detail privacy', 'Calendar, birthdays, festivals and email reminders', 'Family notes and photos', 'One upcoming family event at a time', 'Reply to letters a relative writes to you', 'Traditions and family words in your language', '2 GB of storage'];
export const PAID_FEATURES = ['Letters: write to one relative, privately', 'Family events with replies, as many as you like', 'Days by your own calendar: tithi, star, Islamic or Parsi birthdays and remembrance days, Pitru Paksha, feast days', 'AI writing help: fix grammar, make it clearer, shorter or warmer', 'AI voice to text: speak in any language, get it written in English', 'Download the family tree (GEDCOM and print-ready chart)', 'Family photo slideshow on the Home page', 'Family health for the admin: who has joined and whom to ask next', 'Colour themes', '10 GB of storage, and more when you need it'];
export const LIFETIME_FEATURES = ['Everything in Family, paid once', 'Your own web address (like yourfamily.com): you register and renew it, we connect it', 'A print-shop file of the tree for weddings and 60th birthdays', '25 GB of storage'];
export const STORAGE_PACK = { gb: 10, price: '₹399', per: 'a year' };
export const isPlan = (p: unknown): p is Plan => p === 'free' || p === 'family' || p === 'lifetime';
