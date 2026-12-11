/**
 * Email bounces (0087): Zoho's email service calls POST /hooks/mail-events on the shared Worker
 * (https://hooks.vatavan.com/hooks/mail-events) when an email bounces. Zoho CPaaS's webhook form sends a header we
 * choose: `x-vatavan-hook: <ZEPTO_WEBHOOK_KEY>` (the owner types the same value in Zoho and as the Worker secret).
 * Older ZeptoMail agents sign instead (producer-signature: s = Base64(HMAC-SHA256(key, raw body))); either is
 * accepted. Zoho wants a 200 for every call (and checks the address with a plain request first), so calls that
 * aren't ours get 200 too, but nothing is recorded.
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

/** the header Zoho CPaaS sends with the value we chose, compared in constant time */
export const HOOK_HEADER = 'x-vatavan-hook';
export function headerOk(key: string, got: string): boolean {
  if (!key || key.length < 24 || got.length !== key.length) return false;
  return [...got].reduce((x, c, i) => x | (c.charCodeAt(0) ^ key.charCodeAt(i)), 0) === 0;
}

export async function mailEvents(req: Request, env: MailEventsEnv): Promise<Response> {
  const ok = (note: string) => new Response(note, { status: 200, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return ok('ok');   // Zoho's address check
  const body = await req.text();
  const key = env.ZEPTO_WEBHOOK_KEY || '';
  const trusted = headerOk(key, req.headers.get(HOOK_HEADER) || '') || (await verifyZepto(key, req.headers.get('producer-signature') || '', body));
  if (!trusted) { console.log('mail events: not ours, ignored'); return ok('ok'); }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return ok('not set up');
  let payload: unknown = null;
  try { payload = JSON.parse(body); } catch { return ok('ok'); }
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
  return ok('ok');
}
