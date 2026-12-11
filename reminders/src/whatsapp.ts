/**
 * Family days on WhatsApp (0086, Dec 2026): at 7 am, admins who added their own number in My privacy get one short
 * message about tomorrow's family days, from Vatavan's WhatsApp Business number through Zoho (template alias
 * `family-day`: "Hello, a family day is coming up on {{day_date}}: {{occasion}}. See the details on your family
 * website: {{site_link}} …"). Only names and the kind of day: never years, ages, birth dates the person hasn't
 * shared with the whole family, or shraddhams (those stay in the admin's email). One message per admin per day.
 *
 * Off unless the var WHATSAPP_ON = "yes", WHATSAPP_FROM (the business number) and the secret ZEPTOMAIL_TOKEN
 * (the same Zoho agent key the email uses) are all set. The log holds counts only, never numbers.
 */
import { S } from './site';
import { MONTHS, occasions, ymd, type FeedRow } from './messages';

export interface WaEnv { WHATSAPP_ON?: string; WHATSAPP_FROM?: string; ZEPTOMAIL_TOKEN?: string; ZEPTOMAIL_URL?: string }
export const TEMPLATE = 'family-day';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const waReady = (env: WaEnv) => (env.WHATSAPP_ON || '').toLowerCase() === 'yes' && !!env.WHATSAPP_FROM && !!env.ZEPTOMAIL_TOKEN;

/** WhatsApp refuses new lines, tabs and long runs of spaces inside a template value */
const clean = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();

/** "Saturday 12 December" */
export const dayLabel = (d: Date) => `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;

/** What's on that day, in a few words, only the days anyone in the family could already see (null: nothing to send) */
export function waOccasion(rows: FeedRow[], day: Date, paid = true): string | null {
  const names: string[] = [];
  for (const o of occasions(rows, day, day, paid)) {
    const n = clean(o.row.name);
    if (o.kind === 'birthday' && o.row.birth_shared) names.push(`${n}’s birthday`);
    else if (o.kind === 'born' || o.kind === 'passed') names.push(`remembering ${n}`);
    else if (o.kind === 'tamil' && !o.locked) names.push(`${n}’s ${clean(o.title || 'star birthday')}`);
    // shraddhams and birthdays not shared with the family stay in the admin's email
  }
  const xs = [...new Set(names)];
  if (!xs.length) return null;
  const text = xs.length === 1 ? xs[0] : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs[0]}, ${xs[1]} and ${xs.length - 2} more`;
  return text.length > 200 ? `${text.slice(0, 197)}…` : text;
}

/** The request Zoho takes (POST <base>/whatsapp, the agent key) */
export function waRequest(env: WaEnv, to: string, merge: Record<string, string>, key: string): { url: string; init: RequestInit } {
  const base = (env.ZEPTOMAIL_URL || 'https://cpaas.zoho.in/v1.1').replace(/\/+$/, '');
  const token = String(env.ZEPTOMAIL_TOKEN).replace(/^Zoho-enczapikey\s+/i, '');
  return {
    url: `${base}/whatsapp`,
    init: {
      method: 'POST',
      headers: { Authorization: `Zoho-enczapikey ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ from: env.WHATSAPP_FROM, to, template_alias: TEMPLATE, merge_info: merge, tag: TEMPLATE, idempotency_key: key.slice(0, 100) }),
    },
  };
}

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>;

/** Tomorrow's family days to each admin who asked (called from the 7 am run, after the email) */
export async function sendFamilyDays(env: WaEnv, rows: FeedRow[], today: Date, call: Call, doFetch: typeof fetch = fetch): Promise<string> {
  if (!waReady(env)) return 'whatsapp: off';
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const occasion = waOccasion(rows, tomorrow, S.PAID);
  if (!occasion) return 'whatsapp: no family days tomorrow';
  const who = await call<{ user_id: string; phone: string }[]>('wa_recipients', { day: ymd(today) });
  if (!who.length) return 'whatsapp: nobody asked';
  const merge = { day_date: dayLabel(tomorrow), occasion, site_link: `${S.SITE_URL}/#/calendar` };
  let sent = 0, failed = 0;
  for (const w of who) {
    const { url, init } = waRequest(env, w.phone, merge, `fd-${S.ID || S.DOMAIN}-${ymd(today)}-${w.user_id}`);
    try {
      const r = await doFetch(url, init);
      if (!r.ok) { failed++; console.error('whatsapp refused', r.status, (await r.text()).slice(0, 200)); continue; }
      await call('wa_sent', { uid: w.user_id, day: ymd(today) });
      sent++;
    } catch (e) { failed++; console.error('whatsapp failed', String(e)); }
  }
  return `whatsapp: ${sent} sent${failed ? `, ${failed} failed` : ''}`;
}
