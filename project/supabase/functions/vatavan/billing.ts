// Payments after the free trial: Razorpay subscriptions. Pure helpers (no network), shared by the Edge Function and tests.
// Card, UPI and bank details never reach Vatavan: Razorpay's own Checkout collects them.

// Plans by family size (Dec 2026): living people in the family tree (ancestors are free), every feature in every plan.
// Yearly = 10 x monthly. Amounts in paise. Keep wizard/src/plans.js and web/src/lib/plans.ts in step (tests/billing.test.mjs checks).
export type Size = 'small' | 'medium' | 'large' | 'clan';
export type Period = 'yearly' | 'monthly';
export type PlanId = `${Size}_${Period}`;
export const SIZES: Record<Size, { people: number; yearly: number; monthly: number; name: string }> = {
  small: { people: 20, yearly: 299_000, monthly: 29_900, name: 'Small' },
  medium: { people: 75, yearly: 499_000, monthly: 49_900, name: 'Medium' },
  large: { people: 125, yearly: 799_000, monthly: 79_900, name: 'Large' },
  clan: { people: 200, yearly: 1_499_000, monthly: 149_900, name: 'Clan' },
};
/** the first families pay these prices while each family still has its own database (docs/HOSTED.md) */
export const FOUNDING_PLACES = 25;
const rupees = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN');
export const isPlan = (p: unknown): p is PlanId => typeof p === 'string' && /^(small|medium|large|clan)_(yearly|monthly)$/.test(p);
/** older subscriptions were just 'yearly' / 'monthly' at ₹14,990 / ₹1,499, now the Clan price */
export const sizeOf = (p: string): Size | null => (p === 'yearly' || p === 'monthly' ? 'clan' : isPlan(p) ? (p.split('_')[0] as Size) : null);
export const periodOf = (p: string): Period | null => (p === 'yearly' || p === 'monthly' ? p : isPlan(p) ? (p.split('_')[1] as Period) : null);
export function planInfo(plan: PlanId) {
  const size = SIZES[sizeOf(plan)!], period = periodOf(plan)!, amount = size[period];
  return { amount, period, total: period === 'yearly' ? 10 : 120,   // total = payments the mandate allows (Razorpay needs a number)
    label: `${size.name}, ${rupees(amount)} a ${period === 'yearly' ? 'year' : 'month'}`,
    name: `Vatavan family website, ${size.name} (up to ${size.people} people), ${period}` };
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
/** Razorpay's webhooks: the raw body, signed with the webhook secret. */
export async function webhookSignatureOk(rawBody: string, signature: string, webhookSecret: string) {
  if (!rawBody || !signature || !webhookSecret) return false;
  return same(await hmacHex(webhookSecret, rawBody), signature);
}
/** Start charging when the trial ends (Razorpay wants Unix seconds); straight away if it already has. */
export function startAt(trialEndsAt: string | null | undefined, now = Date.now()): number | undefined {
  const t = trialEndsAt ? new Date(trialEndsAt).getTime() : NaN;
  return t > now + 10 * 60_000 ? Math.floor(t / 1000) : undefined;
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
