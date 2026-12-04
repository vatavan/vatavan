// Vatavan's own running costs per family site (shown on #admin). Plain data, tested in tests/progress.test.mjs.
// What one family's site costs Vatavan (estimate, Dec 2026 prices; change here when a bill or a plan changes).
// Per site: its own Supabase database (Micro compute, billed by the hour). Shared by every live site: the Supabase Pro plan,
// the sign-up backend's own database, less the monthly compute credit; and the vatavan.com domain.
// Free today: Cloudflare (website, helper, writing help), Resend (email, free plan), GitHub Actions (builds: public repository).
export const COSTS = { usdInr: 96, perSiteUsd: 10, sharedUsd: 25 + 10 - 10 + 10.46 / 12,
  free: ['Cloudflare website, helper and writing help (free tier)', 'Resend email (free plan)', 'GitHub build minutes (public repository)'] };
/** { month, toDate, parts } in rupees for one site, sharing the common costs across the live sites. */
export function siteCost(r, live, now = Date.now()) {
  const share = COSTS.sharedUsd / Math.max(1, live), month = (COSTS.perSiteUsd + share) * COSTS.usdInr;
  const months = Math.max(0, (now - new Date(r.created_at).getTime()) / (30.44 * 86_400_000));
  return { month, toDate: month * months, parts: [['Its database (Supabase)', COSTS.perSiteUsd * COSTS.usdInr], [`Its share of Supabase plan, sign-up backend and domain (1 of ${Math.max(1, live)})`, share * COSTS.usdInr], ...COSTS.free.map((x) => [x, 0])] };
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One family's site as a card: name, address, state, traditions (choose them here when the sign-up didn't), timings. */
