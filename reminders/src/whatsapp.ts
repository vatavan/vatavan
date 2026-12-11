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
import { PROXY_HEADER, familyHeader, proxyToken, serverHeaders } from './keys';
import { MONTHS, occasions, ymd, type FeedRow } from './messages';

export interface WaEnv { WHATSAPP_ON?: string; WHATSAPP_FROM?: string; ZEPTOMAIL_TOKEN?: string; ZEPTOMAIL_URL?: string }
export const TEMPLATE = 'family-day';
/** Meta's fixed authentication wording: "{{code}} is your verification code…" with a Copy code button */
export const SIGNIN_TEMPLATE = 'signin-code';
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
export function waRequest(env: WaEnv, to: string, merge: Record<string, string>, key: string, alias = TEMPLATE): { url: string; init: RequestInit } {
  const base = (env.ZEPTOMAIL_URL || 'https://cpaas.zoho.in/v1.1').replace(/\/+$/, '');
  const token = String(env.ZEPTOMAIL_TOKEN).replace(/^Zoho-enczapikey\s+/i, '');
  return {
    url: `${base}/whatsapp`,
    init: {
      method: 'POST',
      headers: { Authorization: `Zoho-enczapikey ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ from: env.WHATSAPP_FROM, to, template_alias: alias, merge_info: merge, tag: alias, idempotency_key: key.slice(0, 100) }),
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

/** A one-time code to a confirmed number (sign-in copy) or to a number being confirmed. True when Zoho accepted it. */
export async function sendWaCode(env: WaEnv, phone: string, code: string, key: string, doFetch: typeof fetch = fetch): Promise<boolean> {
  if (!waReady(env) || !/^\d{6,10}$/.test(code)) return false;
  const { url, init } = waRequest(env, phone, { code }, key, SIGNIN_TEMPLATE);
  try {
    const r = await doFetch(url, init);
    if (!r.ok) console.error('whatsapp code refused', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error('whatsapp code failed', String(e)); return false; }
}

export interface WaRouteEnv extends WaEnv { SUPABASE_URL?: string; SUPABASE_SERVICE_KEY?: string }
const corsFor = (origin: string | null): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin && S.SITE_URLS.includes(origin) ? origin : S.SITE_URL, 'Access-Control-Allow-Headers': 'authorization',
  'Access-Control-Allow-Methods': 'POST', Vary: 'Origin', 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });

/**
 * POST /wa/send-code (the member's own session): sends a code to the WhatsApp number they just added, so they can
 * confirm it's theirs. The code is made by the database with the server key (wa_issue_code) and never returned here.
 */
export async function waSendCodeRoute(req: Request, env: WaRouteEnv, doFetch: typeof fetch = fetch): Promise<Response> {
  const origin = req.headers.get('origin');
  const out = (v: object, status = 200) => new Response(JSON.stringify(v), { status, headers: corsFor(origin) });
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsFor(origin) });
  if (req.method !== 'POST') return out({ error: 'Not here.' }, 405);
  if (!waReady(env)) return out({ error: 'WhatsApp messages aren’t switched on yet. Please try again in a few days.' }, 503);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return out({ error: 'Not set up.' }, 503);
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!bearer) return out({ error: 'Please sign in again.' }, 401);
  const rest = (fn: string) => new URL(`/rest/v1/rpc/${fn}`, env.SUPABASE_URL).toString();
  const proof = { [PROXY_HEADER]: await proxyToken(env.SUPABASE_SERVICE_KEY), ...familyHeader() };
  // whose number waits for a code: asked with the member's own session, so it can only be theirs
  const mine = await doFetch(rest('wa_pending'), { method: 'POST', body: '{}', headers: { apikey: serverHeaders(env.SUPABASE_SERVICE_KEY).apikey, authorization: `Bearer ${bearer}`, 'content-type': 'application/json', ...proof } });
  const rows = mine.ok ? ((await mine.json()) as { user_id: string }[]) : [];
  if (!rows.length) return out({ error: 'Add your number first, or sign in again.' }, 400);
  const uid = rows[0].user_id;
  const made = await doFetch(rest('wa_issue_code'), { method: 'POST', body: JSON.stringify({ uid }), headers: { ...serverHeaders(env.SUPABASE_SERVICE_KEY), 'content-type': 'application/json', ...proof } });
  if (!made.ok) {
    const msg = String(((await made.json().catch(() => ({}))) as { message?: string }).message || '');
    return out({ error: /Three codes/.test(msg) ? msg : 'We couldn’t make a code just now. Please try again in a minute.' }, 429);
  }
  const c = ((await made.json()) as { code: string; phone: string }[])[0];
  if (!c) return out({ error: 'Your number is already confirmed.' }, 400);
  const ok = await sendWaCode(env, c.phone, c.code, `confirm-${uid}-${Date.now()}`, doFetch);
  return ok ? out({ ok: true }) : out({ error: 'WhatsApp didn’t accept the message. Check the number and its country code.' }, 502);
}
