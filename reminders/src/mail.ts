/**
 * Every email from the site goes through here, so they all look the same to mail servers:
 * one sender (site.config.json → emailFrom, which should forward replies to the admin), a plain-text part that
 * carries the same footer as the HTML, a unique X-Entity-Ref-ID (so Gmail doesn't fold different
 * notices into one thread), a List-Unsubscribe header on optional emails, and a Resend tag per kind.
 * No open or click tracking: links stay plain links to the site.
 *
 * Which service sends (Dec 2026): Zoho ZeptoMail when MAIL_PROVIDER = "zeptomail" and the secret ZEPTOMAIL_TOKEN is set
 * (pay per email, no daily cap), else Resend (RESEND_API_KEY), else the admin's Gmail (free setup, smtp.ts). If ZeptoMail
 * fails (network, 5xx, or a refusal) and a Resend key is still set, the same email goes out through Resend, so a
 * provider problem never blocks a sign-in code. ZEPTOMAIL_URL picks the data centre (default India Zoho CPaaS, cpaas.zoho.in; a plain ZeptoMail account uses api.zeptomail.in).
 */
import { borderForMember, withBorder, type EmailBorder, B } from './brand';
import { gmailReady, sendGmail, type SmtpEnv } from './smtp';
import { S } from './site';

/**
 * Each member's border by email address (lower case), loaded by the Worker from email_borders(); unknown → default.
 * Kept per family (the shared Worker serves many; one person can be in two families with different choices).
 */
const byFamily = new Map<string, Map<string, EmailBorder>>();
export function setBorders(rows: { email: string; gender?: string; border: string }[]) {
  const borders = new Map<string, EmailBorder>();
  for (const r of rows) {
    const b = r.email ? borderForMember(r.gender || '', r.border || '') : null;
    if (b) borders.set(r.email.toLowerCase(), b);
  }
  byFamily.set(S.ID || '', borders);
}
export const borderOf = (email?: string) => (email && byFamily.get(S.ID || '')?.get(email.toLowerCase())) || undefined;

export interface MailEnv extends SmtpEnv {
  RESEND_API_KEY?: string; EMAIL_FROM?: string;
  MAIL_PROVIDER?: string; ZEPTOMAIL_TOKEN?: string; ZEPTOMAIL_URL?: string;
}
/** ZeptoMail is chosen and has its token. */
export const zeptoOn = (env: MailEnv) => (env.MAIL_PROVIDER || '').toLowerCase() === 'zeptomail' && !!env.ZEPTOMAIL_TOKEN;
/** Email is set up: ZeptoMail or Resend (own domain), or the admin's Gmail (free setup, smtp.ts). */
export const emailReady = (env: MailEnv) => zeptoOn(env) || !!env.RESEND_API_KEY || gmailReady(env);
/** With Gmail, mail goes out from the Gmail address itself (Gmail rewrites any other sender). */
const gmailFrom = (env: MailEnv) => `${B.FAMILY} <${env.GMAIL_USER}>`;
export type Kind = 'welcome' | 'mention' | 'news' | 'weekly' | 'join' | 'invite' | 'digest' | 'alert' | 'signup' | 'signin' | 'support' | 'comeback';
export interface Mail { to: string[]; bcc?: string[]; subject: string; html: string; text: string }

export const defaultFrom = () => `${B.FAMILY} <${S.EMAIL_FROM}>`;
export const fromOf = (env: MailEnv) => env.EMAIL_FROM || defaultFrom();

/** The same footer the HTML layout shows, for the plain-text part. */
export const textFooter = () => `--\nSent by the ${B.FAMILY} family website, ${B.SITE}, a private site only for invited family.\nWe never ask for passwords, bank details or money. Our links only ever go to ${B.DOMAIN}, and we never ask you to install anything, prove you’re human or run a command.`;

/** Kinds a person can turn off in My privacy get a List-Unsubscribe header pointing there. */
const OPTIONAL: Kind[] = ['mention', 'news', 'weekly', 'comeback'];

export function payload(env: MailEnv, m: Mail, kind: Kind, ref: string = crypto.randomUUID()) {
  const text = m.text.includes('We never ask for passwords') ? m.text : `${m.text.trimEnd()}\n\n${textFooter()}`;
  const headers: Record<string, string> = { 'X-Entity-Ref-ID': ref };
  if (OPTIONAL.includes(kind)) {
    headers['List-Unsubscribe'] = `<mailto:${S.EMAIL_FROM}?subject=Stop%20${kind}%20emails>, <${B.SITE}/#/privacy>`;
  }
  const html = withBorder(m.html, borderOf(m.to[0]));
  return {
    from: fromOf(env),
    to: m.to,
    ...(m.bcc?.length ? { bcc: m.bcc } : {}),
    subject: m.subject,
    html,
    text,
    headers,
    ...(S.REPLY_TO ? { reply_to: S.REPLY_TO } : {}),
    tags: [{ name: 'category', value: kind }],
  };
}

/** "Name <a@b>" → { address, name } */
export function splitAddress(v: string): { address: string; name?: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(v);
  return m ? { address: m[2].trim(), ...(m[1] ? { name: m[1].replace(/^"|"$/g, '') } : {}) } : { address: v.trim() };
}
/**
 * The same email in ZeptoMail's shape (https://www.zoho.com/zeptomail/help/api/email-sending.html). ZeptoMail takes only
 * custom (X-) headers, so List-Unsubscribe stays a link in the email itself (every optional email says where to turn it off).
 */
export function zeptoPayload(p: ReturnType<typeof payload>, kind: Kind) {
  const who = (a: string) => ({ email_address: splitAddress(a) });
  const replyTo = (p as { reply_to?: string }).reply_to;
  return {
    from: splitAddress(p.from),
    to: p.to.map(who),
    ...(p.bcc?.length ? { bcc: p.bcc.map(who) } : {}),
    ...(replyTo ? { reply_to: [splitAddress(replyTo)] } : {}),
    subject: p.subject,
    htmlbody: p.html,
    textbody: p.text,
    mime_headers: Object.fromEntries(Object.entries(p.headers).filter(([k]) => /^X-/i.test(k))),
    track_opens: false,
    track_clicks: false,
    client_reference: kind,
  };
}
const ZEPTO = (env: MailEnv) => (env.ZEPTOMAIL_URL || 'https://cpaas.zoho.in/v1.1').replace(/\/+$/, '');
async function viaZepto(env: MailEnv, p: ReturnType<typeof payload>, kind: Kind) {
  try {
    const token = String(env.ZEPTOMAIL_TOKEN).replace(/^Zoho-enczapikey\s+/i, '');
    const r = await fetch(`${ZEPTO(env)}/email`, {
      method: 'POST',
      headers: { Authorization: `Zoho-enczapikey ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(zeptoPayload(p, kind)),
    });
    return { ok: r.ok, status: r.status, body: r.ok ? '' : (await r.text()).slice(0, 300) };
  } catch (e) {
    return { ok: false, status: 0, body: String((e as Error)?.message || e).slice(0, 200) };
  }
}
async function viaResend(env: MailEnv, p: ReturnType<typeof payload>) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(p),
  });
  return { ok: r.ok, status: r.status, body: r.ok ? '' : await r.text() };
}

export async function sendEmail(env: MailEnv, m: Mail, kind: Kind): Promise<{ ok: boolean; status: number; body: string }> {
  if (zeptoOn(env)) {
    const p = payload(env, m, kind);
    const z = await viaZepto(env, p, kind);
    if (z.ok || !env.RESEND_API_KEY) return z;
    console.log('zeptomail failed, sending through resend', z.status);   // status only, never addresses
    return viaResend(env, p);
  }
  if (!env.RESEND_API_KEY && gmailReady(env)) {
    const p = payload(env, m, kind);
    return sendGmail(env, { from: gmailFrom(env), to: [...p.to, ...(p.bcc || [])], subject: p.subject, html: p.html, text: p.text, headers: p.headers });
  }
  return viaResend(env, payload(env, m, kind));
}

/** Several separate emails in one request (Resend's batch endpoint, up to 100). */
export async function sendBatch(env: MailEnv, ms: Mail[], kind: Kind): Promise<{ ok: boolean; status: number; body: string }> {
  if (!ms.length) return { ok: true, status: 200, body: '' };
  if (zeptoOn(env) || (!env.RESEND_API_KEY && gmailReady(env))) {
    // ZeptoMail's batch endpoint sends one body with merge tags, ours differ per person; Gmail: one message per connection.
    // So one request per email, a few at a time.
    let last = { ok: true, status: 250, body: '' };
    const list = ms.slice(0, 100);
    const step = zeptoOn(env) ? 5 : 1;
    for (let i = 0; i < list.length; i += step) {
      for (const r of await Promise.all(list.slice(i, i + step).map((m) => sendEmail(env, m, kind)))) if (!r.ok) last = r;
    }
    return last;
  }
  const r = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(ms.slice(0, 100).map((m) => payload(env, m, kind))),
  });
  return { ok: r.ok, status: r.status, body: r.ok ? '' : await r.text() };
}
