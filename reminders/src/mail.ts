/**
 * Every email from the site goes through here, so they all look the same to mail servers:
 * one sender (site.config.json → emailFrom, which should forward replies to the admin), a plain-text part that
 * carries the same footer as the HTML, a unique X-Entity-Ref-ID (so Gmail doesn't fold different
 * notices into one thread), a List-Unsubscribe header on optional emails, and a Resend tag per kind.
 * No open or click tracking: links stay plain links to the site.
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

export interface MailEnv extends SmtpEnv { RESEND_API_KEY?: string; EMAIL_FROM?: string }
/** Email is set up: Resend (own domain), or the admin's Gmail (free setup, smtp.ts). */
export const emailReady = (env: MailEnv) => !!env.RESEND_API_KEY || gmailReady(env);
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

export async function sendEmail(env: MailEnv, m: Mail, kind: Kind): Promise<{ ok: boolean; status: number; body: string }> {
  if (!env.RESEND_API_KEY && gmailReady(env)) {
    const p = payload(env, m, kind);
    return sendGmail(env, { from: gmailFrom(env), to: [...p.to, ...(p.bcc || [])], subject: p.subject, html: p.html, text: p.text, headers: p.headers });
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload(env, m, kind)),
  });
  return { ok: r.ok, status: r.status, body: r.ok ? '' : await r.text() };
}

/** Several separate emails in one request (Resend's batch endpoint, up to 100). */
export async function sendBatch(env: MailEnv, ms: Mail[], kind: Kind): Promise<{ ok: boolean; status: number; body: string }> {
  if (!ms.length) return { ok: true, status: 200, body: '' };
  if (!env.RESEND_API_KEY && gmailReady(env)) {   // Gmail: one message per connection
    let last = { ok: true, status: 250, body: '' };
    for (const m of ms.slice(0, 100)) { const r = await sendEmail(env, m, kind); if (!r.ok) last = r; }
    return last;
  }
  const r = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(ms.slice(0, 100).map((m) => payload(env, m, kind))),
  });
  return { ok: r.ok, status: r.status, body: r.ok ? '' : await r.text() };
}
