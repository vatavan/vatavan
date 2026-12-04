// Vatavan's running costs (shown on #admin). Plain data, tested in tests/progress.test.mjs.
// Since Dec 2026 every family lives in one shared Supabase project, so the bill no longer grows with each family:
// the Supabase Pro plan (its compute credit covers the one project) and the vatavan.com domain; photos in Cloudflare R2
// are free up to 10 GB, then $0.015 a GB-month. Free today: Cloudflare Workers and Pages, Resend (free plan), GitHub builds.
export const COSTS = { usdInr: 96, fixedUsd: 25 + 10.46 / 12, r2FreeGb: 10, r2UsdPerGb: 0.015,
  free: ['Websites, helper and writing help (Cloudflare, free tier)', 'Email (Resend, free plan)', 'Builds (GitHub, public repository)'] };
const GB = 1024 ** 3;
/** the whole month in rupees: fixed costs plus photo storage past R2's free 10 GB */
export function monthlyCost(photoBytes = 0) {
  const storage = Math.max(0, photoBytes / GB - COSTS.r2FreeGb) * COSTS.r2UsdPerGb;
  return { month: (COSTS.fixedUsd + storage) * COSTS.usdInr, parts: [['Supabase Pro plan (one shared database for every family)', 25 * COSTS.usdInr],
    ['vatavan.com domain', (10.46 / 12) * COSTS.usdInr], [`Photo storage past the free ${COSTS.r2FreeGb} GB (Cloudflare R2)`, storage * COSTS.usdInr], ...COSTS.free.map((x) => [x, 0])] };
}
/** one family's share of the month: an equal share of the fixed costs, plus its own photos' storage */
export function familyShare(photoBytes, live, totalBytes = photoBytes) {
  const m = monthlyCost(totalBytes);
  const storage = Math.max(0, totalBytes / GB - COSTS.r2FreeGb) * COSTS.r2UsdPerGb * COSTS.usdInr;
  const own = totalBytes ? storage * (photoBytes / totalBytes) : 0;
  return (m.month - storage) / Math.max(1, live) + own;
}
