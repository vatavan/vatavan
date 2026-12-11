/**
 * Email bounces (0087): Zoho's email service calls POST /hooks/mail-events on the shared Worker
 * (https://hooks.vatavan.com/hooks/mail-events) when an email bounces. Each call is signed: the header
 * producer-signature carries s = Base64(HMAC-SHA256(authentication key, raw body)), URL-encoded. The key is the
 * Worker secret ZEPTO_WEBHOOK_KEY (copied from Zoho → Agent → Webhooks by the owner). Unsigned calls get 401.
 * We keep the address, hard or soft and a short reason (private.email_bounces, server only); admins see only which
 * of their people bounced (family_bounces()). Ten or more bounces in an hour raise a health alert.
 */
import { serverHeaders } from './keys';

export interface MailEventsEnv { ZEPTO_WEBHOOK_KEY?: string; SUPABASE_URL?: string; SUPABASE_SERVICE_KEY?: string }
export interface Bounce { email: string; hard: boolean; reason: string }

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
/** true when the body carries Zoho's signature for our key */
export async function verifyZepto(key: string, header: string, body: string): Promise<boolean> {
  if (!key || !header) return false;
  const part = header.split(';').map((x) => x.trim()).find((x) => x.startsWith('s='));
  if (!part) return false;
  let got = part.slice(2);
  try { got = decodeURIComponent(got); } catch { /* already plain */ }
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = b64(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body))));
  return got.length === want.length && [...got].reduce((x, c, i) => x | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0;
}

const EMAIL = /[^\s<>"',;:]+@[^\s<>"',;:]+\.[a-z]{2,}/gi;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);

/** The bounced addresses in one notification (an address never goes into the reason) */
export function bouncesIn(payload: unknown): Bounce[] {
  const p = obj(payload);
  const out: Bounce[] = [];
  for (const m of list(p.event_message)) {
    const em = obj(m);
    const info = obj(em.email_info);
    for (const ev of list(em.event_data)) {
      const e = obj(ev);
      const hard = /hard/i.test(String(p.event_name || '')) || /hard/i.test(String(e.object || ''));
      const details = list(e.details).map(obj);
      const reason = String(details[0]?.reason || details[0]?.diagnostic_message || '').replace(EMAIL, 'the address').replace(/\s+/g, ' ').trim().slice(0, 200);
      const named = details.map((d) => String(d.bounced_recipient || '')).filter((x) => x.includes('@'));
      const to = list(info.to).flatMap((t) => list(obj(t).email_address)).map((a) => String(obj(a).address || '')).filter((x) => x.includes('@'));
      for (const a of named.length ? named : to) out.push({ email: a.toLowerCase().trim(), hard, reason });
    }
  }
  return out;
}

export async function mailEvents(req: Request, env: MailEventsEnv): Promise<Response> {
  const body = await req.text();
  if (!(await verifyZepto(env.ZEPTO_WEBHOOK_KEY || '', req.headers.get('producer-signature') || '', body))) return new Response('Not signed', { status: 401 });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return new Response('Not set up', { status: 503 });
  let payload: unknown = null;
  try { payload = JSON.parse(body); } catch { return new Response('Bad body', { status: 400 }); }
  const rpc = (fn: string, args: object) => fetch(new URL(`/rest/v1/rpc/${fn}`, env.SUPABASE_URL).toString(),
    { method: 'POST', headers: serverHeaders(env.SUPABASE_SERVICE_KEY!, true), body: JSON.stringify(args) });
  let lastHour = 0;
  const found = bouncesIn(payload);
  for (const b of found) {
    const r = await rpc('mail_bounce_record', { e: b.email, hard: b.hard, why: b.reason });
    if (r.ok) lastHour = Math.max(lastHour, Number(await r.json()) || 0);
  }
  if (lastHour >= 10) await rpc('ops_record', { job: 'bounces', ok: false, detail: `${lastHour} emails bounced in the last hour` }).catch(() => null);
  console.log('mail events', found.length, 'bounce(s)');
  return new Response('ok');
}
