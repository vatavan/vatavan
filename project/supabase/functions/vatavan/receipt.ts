// The receipt email for a payment (project 0029): what was paid, for which family, the numbers Razorpay and we use for it.
// Vatavan isn't GST-registered, so it's a receipt with no tax, never called a tax invoice. Pure: index.ts sends it.
import type { Email } from './email.ts';

export type ReceiptData = {
  number: string; kind: 'family' | 'storage' | 'lifetime' | 'support'; description: string; amount: number; voucher?: string | null;
  paymentId: string; orderId?: string | null; subscriptionId?: string | null; method?: string | null; paidAt: string; periodEnd?: string | null;
  familyName: string; site: string; name: string; email: string;
};
const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const METHOD: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', emandate: 'Bank mandate', wallet: 'Wallet' };
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function receiptSubject(r: ReceiptData) {
  return r.kind === 'support' ? `Thank you: your gift to Vatavan (${r.number})` : `Your Vatavan receipt ${r.number}: ${r.description}`;
}

export function receiptEmail(r: ReceiptData): Email {
  const rows: [string, string][] = [
    ['Receipt number', r.number],
    ['Date paid', day(r.paidAt)],
    ['Billed to', `${r.name} (${r.email})`],
    ['Family website', `${r.familyName} · ${r.site}`],
    ['Item', r.description],
  ];
  if (r.periodEnd && (r.kind === 'family' || r.kind === 'storage')) rows.push(['Paid until', day(r.periodEnd)]);
  if (r.voucher) rows.push(['Voucher', r.voucher]);
  if (r.method) rows.push(['Paid by', METHOD[r.method] || r.method]);
  rows.push(['Razorpay payment ID', r.paymentId]);
  if (r.orderId) rows.push(['Order ID', r.orderId]);
  if (r.subscriptionId) rows.push(['Subscription ID', r.subscriptionId]);
  rows.push(['=Amount paid', inr(r.amount)]);
  const first = esc(r.name.trim().split(/\s+/)[0] || 'there');
  const what = r.kind === 'support'
    ? 'Thank you for your gift to Vatavan. It helps keep family websites running for everyone. A gift doesn’t change your family’s plan.'
    : r.kind === 'lifetime' ? `Thank you. ${esc(r.familyName)} now has Lifetime: every feature and 10 GB of storage, for good. No renewals.`
    : r.kind === 'family' ? `Thank you. ${esc(r.familyName)} is on Family: letters, events, AI writing help, tree downloads, themes and 10 GB of storage. It renews every year until you stop it on Your plan.`
    : `Thank you. Your extra storage for ${esc(r.familyName)} is ready. It renews every year with your plan until you stop it.`;
  return {
    headline: r.kind === 'support' ? 'Thank you for your gift.' : 'Payment received.',
    preheader: `${inr(r.amount)} paid · receipt ${r.number}`,
    paras: [`Hello ${first},`, what,
      'No GST or other tax is charged: Vatavan is not GST-registered. Payments are non-refundable once made, except a mistaken or duplicate charge (<a href="https://vatavan.com/refunds.html">cancellation and refunds</a>).',
      'Keep this email as your receipt. Questions about it? Reply to this email or write to <a href="mailto:hello@vatavan.com">hello@vatavan.com</a> with the receipt number.'],
    rows,
    button: r.kind === 'support' ? undefined : { label: 'See your plan', href: 'https://vatavan.com/#billing' },
  };
}
