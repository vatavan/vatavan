/** Vatavan's plans on the shared platform. Free has the essentials; Family and Lifetime add the paid features and more
 *  storage. Same numbers and lists as project/supabase/functions/vatavan/billing.ts and wizard/src/plans.js
 *  (tests/billing.test.mjs checks they agree). */
export type Plan = 'free' | 'family' | 'lifetime';
export const PLAN_GB: Record<Plan, number> = { free: 2, family: 10, lifetime: 10 };
export const PLAN_NAME: Record<Plan, string> = { free: 'Free', family: 'Family', lifetime: 'Lifetime' };
export const PLAN_PRICE: Record<Plan, string> = { free: '₹0', family: '₹999 a year', lifetime: '₹4,999 once' };
export const FREE_FEATURES = ['Family tree with every generation', 'Profiles with per-detail privacy', 'Calendar, birthdays and email reminders', 'Family notes', 'Traditions, family words and menus in your language', '2 GB of storage'];
export const PAID_FEATURES = ['Letters: write to one relative, privately', 'Family events with replies', 'AI writing help: fix grammar, make it clearer, shorter or warmer', 'AI voice to text: speak in any language, get it written in English', 'Download the family tree (GEDCOM and print-ready chart)', 'Colour themes', '10 GB of storage, and more when you need it'];
export const STORAGE_PACK = { gb: 10, price: '₹399', per: 'a year' };
export const isPlan = (p: unknown): p is Plan => p === 'free' || p === 'family' || p === 'lifetime';
