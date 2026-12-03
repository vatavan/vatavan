// Payments after the free trial: Razorpay subscriptions. Pure helpers (no network), shared by the Edge Function and tests.
// Card, UPI and bank details never reach Vatavan: Razorpay's own Checkout collects them.

export type PlanId = 'yearly' | 'monthly';
export const PLANS: Record<PlanId, { amount: number; period: 'yearly' | 'monthly'; total: number; label: string; name: string }> = {
  // amounts in paise; total = how many payments the mandate allows (Razorpay needs a number)
  yearly: { amount: 1_499_900, period: 'yearly', total: 10, label: '₹14,999 a year', name: 'Vatavan family website, yearly' },
  monthly: { amount: 149_900, period: 'monthly', total: 120, label: '₹1,499 a month', name: 'Vatavan family website, monthly' },
};
export const isPlan = (p: unknown): p is PlanId => p === 'yearly' || p === 'monthly';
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
