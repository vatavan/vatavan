// A voucher offer to one family's admins, sent by Vatavan from vatavan.com's #admin (12 Dec 2026).
// Built only from the voucher's own details (code, percent, plan, uses, expiry): nothing typed by hand goes out,
// so every offer says the same true things. Signed Vatavan, in the branded look, replies to hello@vatavan.com.
import type { Email } from './email.ts';
import { PLANS, discounted } from './billing.ts';

const escH = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const rs = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN');
export interface Voucher { code: string; percent: number; plans: string[]; uses_left: number | null; expires_at: string | null }

/** Each offer gets its own code (owner, 12 Dec 2026): LIFE or FAM + 6 letters and digits that can't be misread. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode(plan: 'family' | 'lifetime', random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return (plan === 'lifetime' ? 'LIFE' : 'FAM') + [...random(6)].map((x) => ALPHABET[x % ALPHABET.length]).join('');
}
/** the last minute of the day, India time, `days` days from now (5 → today plus five full days) */
export function endOfDayIn(days: number, now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, 23, 59) - 330 * 60_000;
  return new Date(end).toISOString();
}

/** "17 December, 11:59 pm" in India time */
export function untilText(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(/\s?([ap])\.?m\.?/i, ' $1m').toLowerCase();
  return `${day}, ${time}`;
}

export function voucherOffer(first: string | null, familyName: string, site: string, v: Voucher): { subject: string; email: Email } {
  const lifetime = v.plans.includes('lifetime');
  const plan = lifetime ? PLANS.lifetime : PLANS.family;
  const price = discounted(plan.amount, v.percent);
  const priceLine = lifetime ? `${rs(price)} instead of ${rs(plan.amount)}. Pay once, no yearly renewal.` : `${rs(price)} a year instead of ${rs(plan.amount)}.`;
  const limits = [v.uses_left === 1 ? 'Works once' : v.uses_left ? `Works for ${v.uses_left} payments` : null, v.expires_at ? `until ${untilText(v.expires_at)}` : null].filter(Boolean).join(' · ');
  const gives = lifetime
    ? ['Everything in the Family plan, including the slideshow and reminders by each relative’s own calendar', `${PLANS.lifetime.gb} GB for family photos`,
      'Your own web address, like ourfamily.com (you register it, we connect it)', 'A print-ready family tree file for a print shop']
    : ['Reminders by each relative’s own calendar, with star birthdays and remembrance days', 'The banner slideshow and Family health', `${PLANS.family.gb} GB for family photos`];
  return {
    subject: `${v.percent}% off ${plan.name} for ${familyName}`,
    email: {
      headline: `${v.percent}% off ${plan.name}, for your family.`,
      preheader: `Code ${v.code}: ${plan.name} for ${rs(price)}.`,
      paras: [
        `Hello ${escH(first || 'there')}, here’s a special code for <a href="${escH(site)}">${escH(site.replace(/^https:\/\//, ''))}</a>: ${v.percent}% off ${plan.name}, ${priceLine}`,
        `${plan.name} gives you:<br>${gives.map((g) => '• ' + escH(g)).join('<br>')}`,
        `How to use it: on vatavan.com, choose <b>${plan.name}</b> and enter the code in the voucher box at checkout.`,
        `Questions? Just reply to this email.`,
      ],
      code: v.code, codeNote: limits || undefined,
      button: { label: `Choose ${plan.name}`, href: `https://vatavan.com/#checkout?plan=${lifetime ? 'lifetime' : 'family'}` },
    },
  };
}
