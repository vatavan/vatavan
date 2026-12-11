/**
 * Shared database: Supabase's "Send Email" auth hook (Authentication → Hooks). One Supabase project serves every
 * family, but it has only one set of email templates; so it hands each sign-in email to us, and we send it as the
 * family whose site asked for it (found from redirect_to), with that family's name, address and border.
 * Signed the Standard Webhooks way (webhook-id, webhook-timestamp, webhook-signature) with SEND_EMAIL_HOOK_SECRET.
 */
import { confirmSignup, confirmSubject, magicLink, magicSubject } from './auth-templates';
import { sendEmail, type MailEnv } from './mail';
import { families, familyForHost, mainSite, siteFor, type SharedEnv } from './shared';
import { withFamily } from './site';
import { serverHeaders } from './keys';
import { sendWaCode, waReady, type WaEnv } from './whatsapp';

export interface HookEnv extends SharedEnv, MailEnv, WaEnv { SEND_EMAIL_HOOK_SECRET?: string }
interface HookBody { user?: { email?: string }; email_data?: { token?: string; token_hash?: string; redirect_to?: string; email_action_type?: string; site_url?: string } }

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** true when the body was signed with the hook secret in the last 5 minutes */
export async function verifyHook(secret: string, id: string, ts: string, sig: string, body: string, now = Date.now()): Promise<boolean> {
  if (!secret || !id || !ts || !sig) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const raw = secret.replace(/^v1,/, '').replace(/^whsec_/, '');
  const key = await crypto.subtle.importKey('raw', b64(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  const want = btoa(String.fromCharCode(...mac));
  return sig.split(' ').some((part) => {
    const v = part.replace(/^v1,/, '');
    return v.length === want.length && [...v].reduce((x, c, i) => x | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0;
  });
}

const json = (v: object, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });

export async function sendEmailHook(req: Request, env: HookEnv): Promise<Response> {
  const body = await req.text();
  const ok = await verifyHook(env.SEND_EMAIL_HOOK_SECRET || '', req.headers.get('webhook-id') || '', req.headers.get('webhook-timestamp') || '', req.headers.get('webhook-signature') || '', body);
  if (!ok) return json({ error: { http_code: 401, message: 'Not signed' } }, 401);
  const b = JSON.parse(body) as HookBody;
  const email = b.user?.email, d = b.email_data || {};
  if (!email || !d.token_hash) return json({ error: { http_code: 400, message: 'Nothing to send' } }, 400);
  // which family's site asked: the address the person will come back to (only our own family addresses count)
  const base = env.BASE_DOMAIN || 'vatavan.com';
  let host = '';
  try { host = new URL(d.redirect_to || d.site_url || '').hostname; } catch { /* none */ }
  const { row } = familyForHost(await families(env), host, base);
  if (!row || row.status === 'closing') return json({ error: { http_code: 400, message: 'Unknown family website' } }, 400);
  return withFamily(siteFor(row, env), async () => {
    // the family's main address (its own domain when it has one), unless the person asked from its other address
    const site = host === `${row.slug}.${base}` ? `https://${host}` : mainSite(row, base);
    const link = `${site}/#/auth?token_hash=${encodeURIComponent(d.token_hash!)}&type=email`;
    const first = d.email_action_type === 'signup' || d.email_action_type === 'invite';
    const code = /^\d{6,10}$/.test(d.token || '') ? d.token! : '';
    const m = first ? { subject: confirmSubject(), html: confirmSignup(link, code) } : { subject: magicSubject(), html: magicLink(link, code) };
    const text = `${first ? 'Confirm your email to join' : 'Sign in to'} the ${row.name || row.slug} family website:\n${link}\n${code ? `\nOr type this code on the sign-in page: ${code}\n` : ''}\nIt works once and expires soon. Didn't ask for this? Ignore this email.`;
    const r = await sendEmail(env, { to: [email], subject: m.subject, html: m.html, text }, first ? 'signup' : 'signin');
    // 0087: the same code on WhatsApp too, for members who confirmed their number and chose it. Only ever an extra copy:
    // the email above always goes (WhatsApp doesn't work in every country), and a WhatsApp problem never stops sign-in.
    if (code && waReady(env)) await Promise.race([whatsappCopy(env, email, code, d.token_hash!), new Promise((ok) => setTimeout(ok, 2500))]).catch(() => {});
    return r.ok ? json({}) : json({ error: { http_code: 500, message: 'Email could not be sent' } }, 500);
  });
}

/** The member's confirmed WhatsApp number, if they chose sign-in codes there (asked inside the family's context) */
async function whatsappCopy(env: HookEnv, email: string, code: string, ref: string): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return;
  const r = await fetch(new URL('/rest/v1/rpc/wa_signin_number', env.SUPABASE_URL).toString(),
    { method: 'POST', headers: serverHeaders(env.SUPABASE_SERVICE_KEY, true), body: JSON.stringify({ e: email }) });
  const phone = r.ok ? ((await r.json()) as string | null) : null;
  if (phone) await sendWaCode(env, phone, code, `signin-${ref.slice(0, 40)}`);
}
