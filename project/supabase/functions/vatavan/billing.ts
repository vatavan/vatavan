// Payments after the free trial: Razorpay subscriptions. Pure helpers (no network), shared by the Edge Function and tests.
// Card, UPI and bank details never reach Vatavan: Razorpay's own Checkout collects them.

// Plans on the shared platform (Dec 2026, docs/SHARED-DB.md): Free has the essentials; Family and Lifetime add features (migration 0067) and storage.
// Amounts in paise. Keep wizard/src/plans.js and web/src/lib/plans.ts in step (tests/billing.test.mjs checks).
//   Free      ₹0            2 GB   (optional "pay what you like" support, ₹99 to ₹50,000, once)
//   Family    ₹999 a year   10 GB  (Razorpay subscription)
//   Lifetime  ₹4,999 once   25 GB  (Razorpay order; never renews)
//   Extra space ₹399 a year per 10 GB, on Family or Lifetime (subscription, quantity = packs)
// Vouchers take a percentage off Family or Lifetime (10% by default since 12 Dec 2026; codes made before keep theirs). A lapsed Family plan goes back to Free: nothing is deleted.
export type Plan = 'free' | 'family' | 'lifetime';
export const PLANS: Record<Plan, { name: string; gb: number; amount: number; period: 'year' | 'once' | null }> = {
  free: { name: 'Free', gb: 2, amount: 0, period: null },
  family: { name: 'Family', gb: 10, amount: 99_900, period: 'year' },
  lifetime: { name: 'Lifetime', gb: 25, amount: 499_900, period: 'once' },
};
export const STORAGE_PACK = { gb: 10, amount: 39_900, max: 20 };
export const SUPPORT = { min: 9_900, max: 5_000_000 };
export const VOUCHER_PERCENT = 10;
export const isPlan = (p: unknown): p is Plan => p === 'free' || p === 'family' || p === 'lifetime';
const rupees = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN');
/** price after a voucher, rounded down to the rupee */
export const discounted = (amount: number, percent = 0) => Math.floor((amount * (100 - Math.min(100, Math.max(0, percent)))) / 100 / 100) * 100;
/** photo space a family has: its plan's, plus 10 GB for each extra-space pack (only with Family or Lifetime) */
export const quotaGb = (plan: Plan, packs = 0) => PLANS[plan].gb + (plan === 'free' ? 0 : Math.max(0, Math.min(STORAGE_PACK.max, packs | 0)) * STORAGE_PACK.gb);
/** what a family's plan is, from its payments: a paid Lifetime wins, then an active Family subscription, else Free */
export function planFrom(subs: { plan: string; status: string }[], lifetimePaid: boolean): { plan: Plan; packs: number } {
  const live = (x: { status: string }) => ['active', 'cancelling', 'past_due'].includes(x.status);
  const plan: Plan = lifetimePaid ? 'lifetime' : subs.some((x) => x.plan === 'family_yearly' && live(x)) ? 'family' : 'free';
  const packs = subs.filter((x) => x.plan === 'storage_yearly' && live(x)).reduce((n, x) => n + ((x as { quantity?: number }).quantity || 1), 0);
  return { plan, packs: plan === 'free' ? 0 : packs };
}
/** a Razorpay recurring plan: Family or extra space, yearly, at this amount (a voucher makes its own plan) */
export function recurringInfo(kind: 'family_yearly' | 'storage_yearly', amount: number) {
  return kind === 'family_yearly'
    ? { amount, period: 'yearly' as const, total: 30, label: `Family, ${rupees(amount)} a year`, name: `Vatavan family website, Family plan (${PLANS.family.gb} GB), yearly` }
    : { amount, period: 'yearly' as const, total: 30, label: `Extra storage, ${rupees(amount)} a year per ${STORAGE_PACK.gb} GB`, name: `Vatavan extra storage (${STORAGE_PACK.gb} GB), yearly` };
}
/** a voucher code as people type it: letters and digits, 4 to 20, any case */
export const voucherCode = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '') : '');
export const voucherShape = (c: string) => /^[A-Z0-9]{4,20}$/.test(c);
/** support amount in rupees as typed → paise, or null when outside ₹99 to ₹50,000 */
export function supportPaise(v: unknown): number | null {
  const r = Math.round(Number(v));
  if (!Number.isFinite(r)) return null;
  const p = r * 100;
  return p >= SUPPORT.min && p <= SUPPORT.max ? p : null;
}
export const modeOf = (keyId: string) => (keyId.startsWith('rzp_live_') ? 'live' : 'test');

async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** compare without leaking where two strings differ */
function same(a: string, b: string) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** Checkout's answer after the family authorises the mandate: signed with our key secret. */
export async function checkoutSignatureOk(paymentId: string, subscriptionId: string, signature: string, keySecret: string) {
  if (!paymentId || !subscriptionId || !signature || !keySecret) return false;
  return same(await hmacHex(keySecret, `${paymentId}|${subscriptionId}`), signature);
}
/** Checkout's answer for a one-time payment (Lifetime, support): HMAC(key secret, order_id|payment_id). */
export async function orderSignatureOk(orderId: string, paymentId: string, signature: string, keySecret: string) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  return same(await hmacHex(keySecret, `${orderId}|${paymentId}`), signature);
}
/** Razorpay's webhooks: the raw body, signed with the webhook secret. */
export async function webhookSignatureOk(rawBody: string, signature: string, webhookSecret: string) {
  if (!rawBody || !signature || !webhookSecret) return false;
  return same(await hmacHex(webhookSecret, rawBody), signature);
}
/** A subscription webhook → our status (null = nothing to change). */
export function statusFromEvent(event: string, entity: { status?: string; current_end?: number | null; ended_at?: number | null } = {}):
  { status: string; current_period_end?: string | null } | null {
  const end = entity.current_end ? new Date(entity.current_end * 1000).toISOString() : undefined;
  switch (event) {
    case 'subscription.authenticated': return { status: 'active' };                      // mandate set; first charge when the trial ends
    case 'subscription.activated': case 'subscription.charged': case 'subscription.resumed': return { status: 'active', current_period_end: end ?? null };
    case 'subscription.pending': return { status: 'past_due' };                          // a payment failed; Razorpay retries
    case 'subscription.halted': return { status: 'paused' };                             // retries ran out
    case 'subscription.paused': return { status: 'paused' };
    case 'subscription.cancelled': return { status: 'cancelled' };
    case 'subscription.completed': return { status: 'ended' };
    default: return null;
  }
}
