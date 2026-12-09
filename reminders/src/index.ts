/**
 * Family website reminders and welcome emails.
 *
 * Every 10 minutes: sends a welcome email to anyone who has just joined (welcome_due()),
 * and an email to anyone who was @-mentioned in Family notes (mentions_due(), 0017).
 *
 * Every day at 7:00 India time (01:30 UTC):
 * On the 1st it sends the month's digest; every day it sends one ready-to-forward
 * message per occasion:
 *   - by email (Resend), each message with a "Send on WhatsApp" button that opens
 *     WhatsApp with the text filled in, ready to send to the family group;
 *   - and straight to the admin's WhatsApp via CallMeBot, once its keys are set.
 *
 * Secrets (Cloudflare dashboard → this Worker → Settings → Variables and secrets):
 *   SUPABASE_SERVICE_KEY  server key, used only to call reminder_feed(), welcome_due()/welcome_sent(), join_requests_due(), mentions_due()/mentions_sent() and news_due()/news_sent()
 *   RESEND_API_KEY        Resend key with sending access
 *   REMINDER_EMAIL        where the email goes (comma-separate for more than one)
 *   PREVIEW_KEY           any long random word; lets you preview at /?key=…
 *   MS_CLIENT_SECRET      Microsoft app secret (Azure → App registrations), for Microsoft sign-in (src/oauth.ts)
 *   YAHOO_CLIENT_SECRET   Yahoo app secret (developer.yahoo.com/apps), for Yahoo sign-in
 *   GOOGLE_CLIENT_SECRET  Google web client secret (console.cloud.google.com → Credentials), for Google's full-page sign-in
 *   CALLMEBOT_PHONE       optional: admin's WhatsApp number with country code
 *   CALLMEBOT_APIKEY      optional: the key CallMeBot sends on WhatsApp
 */
import { comebackEmail, type ComebackRow } from './comeback';
import { exportRun } from './export';
import { probeSignal, noteProbe } from './probe';
import { importPhotos } from './import';
import { iconPath } from './shared';
import { families, FAMILY_FILES, familyForHost, fillPage, isShared, siteFor, slotOf, type FamilyRow, type SharedEnv } from './shared';
import { withFamily } from './site';
import { sendEmailHook, type HookEnv } from './hook';
import { photos, type R2Like } from './photos';
import { storageBucket } from './storage-r2like';
import { getStanding, isPaused, pausedResponse, standing } from './standing';
import { proxyToken, serverHeaders, sha256Hex } from './keys';
import { emailReady } from './mail';
import { dailyMessages, monthlyMessage, todayIST, ymd, type FeedRow } from './messages';
import { welcomeEmail, type WelcomeRow } from './welcome';
import { groupByPerson, mentionEmail, type MentionRow } from './mentions';
import { newsEmail, type NewsRow } from './news';
import { adminEmail, askerEmail, vatavanEmail, type SupportRow } from './support';
import { hasNews, upcoming, weeklyEmail, type WeeklyData } from './weekly';
import { proxy, proxyHost } from './proxy';
import { S } from './site';
import { oauth } from './oauth';
import { ai } from './ai';
import { healthPass, rpcAs, runChecks } from './health';
import { checkApi, checkKeyTries, tooMany, type LimitEnv } from './limits';
import { inviteNotice, joinNotice, type InviteRow, type JoinRow } from './joins';
import { sendBatch, sendEmail, setBorders } from './mail';
import { withBorder } from './brand';
import { sendPush, vapidHeader } from './push';
import { dailyPushes } from './pushjobs';
import { layout } from './brand';

export interface Env extends LimitEnv, SharedEnv, HookEnv {
  /** shared Worker: 'vatavan-standing:' + Vatavan's SIGNUP_KEY, from which each family's STANDING_KEY is derived */
  STANDING_ROOT?: string;
  /** shared Worker: the built website (Workers static assets) */
  ASSETS?: { fetch(req: Request): Promise<Response> };
  /** shared Worker: photo files (Cloudflare R2), <family_id>/<path> */
  PHOTOS?: R2Like;
  /** shared Worker, only while a family is being moved in (import.ts): its id, its old project's address and server key */
  IMPORT_FAMILY?: string; IMPORT_FROM_URL?: string; IMPORT_FROM_KEY?: string; IMPORT_FROM_BUCKET?: string;
  /** hosted sites: Vatavan's address (shared sign-in, plan standing) */
  AUTH_BROKER?: string;
  /** hosted sites: this site's own key for asking Vatavan how its plan stands (made by the build, a Worker secret) */
  STANDING_KEY?: string;
  /** hosted sites: one every-minute trigger runs all three jobs by the clock (Cloudflare allows 250 triggers per account) */
  ONE_CRON?: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  CALLMEBOT_PHONE?: string;
  CALLMEBOT_APIKEY?: string;
  PREVIEW_KEY?: string;
  RESEND_API_KEY?: string;
  /** free setup: the admin's Gmail and an app password (smtp.ts), used when there's no Resend key */
  GMAIL_USER?: string; GMAIL_APP_PASSWORD?: string;
  REMINDER_EMAIL?: string;
  /** where website faults reported through Support go (support@ on Vatavan's sites); falls back to REMINDER_EMAIL */
  SUPPORT_EMAIL?: string;
  EMAIL_FROM?: string;
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  YAHOO_CLIENT_ID?: string;
  YAHOO_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Workers AI, for writing help (src/ai.ts) */
  AI?: Ai;
  /** Phone notifications (src/push.ts): public key in wrangler.toml, private key a secret */
  VAPID_PUBLIC?: string;
  VAPID_PRIVATE?: string;
}

async function rpc<T>(env: Env, fn: string, args: object = {}): Promise<T> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: serverHeaders(env.SUPABASE_SERVICE_KEY, true),
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} failed: ${r.status} ${await r.text()}`);
  const t = await r.text();
  return (t ? JSON.parse(t) : null) as T;
}
const feed = (env: Env) => rpc<FeedRow[]>(env, 'reminder_feed');

interface PushRow { qid: number; sub_id: string; endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string; kind: string }
/** Send every queued phone notification (0030): one per device, then mark them sent. */
export async function sendPushes(env: Env): Promise<string[]> {
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) return [];
  const keys = { VAPID_PUBLIC: env.VAPID_PUBLIC, VAPID_PRIVATE: env.VAPID_PRIVATE };
  const rows = await rpc<PushRow[]>(env, 'push_due', { lim: 200 });
  if (!rows?.length) return [];
  const auths = new Map<string, string>(); // one VAPID token per push service
  let ok = 0, gone = 0, failed = 0;
  await Promise.all(rows.map(async (r) => {
    const origin = new URL(r.endpoint).origin;
    if (!auths.has(origin)) auths.set(origin, await vapidHeader(keys, r.endpoint));
    try {
      const res = await sendPush(keys, r, { title: r.title, body: r.body, url: r.url, tag: r.tag }, auths.get(origin), r.kind === 'message');
      if (res.outcome === 'ok') ok++; else if (res.outcome === 'gone') gone++; else { failed++; console.error('push failed', res.status, origin); }
      await rpc(env, 'push_result', { sid: r.sub_id, ok: res.outcome === 'ok', gone: res.outcome === 'gone' });
    } catch (e) { failed++; console.error('push error', String(e)); await rpc(env, 'push_result', { sid: r.sub_id, ok: false, gone: false }).catch(() => {}); }
  }));
  await rpc(env, 'push_done', { ids: [...new Set(rows.map((r) => r.qid))] });
  return [`push: ${ok} sent${gone ? `, ${gone} devices gone` : ''}${failed ? `, ${failed} failed` : ''}`];
}

/** The 7 am phone notifications: today's birthdays and remembrance days, and festivals. */
async function queueDailyPushes(env: Env, rows: FeedRow[], day: Date): Promise<string> {
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) return 'push: not set up';
  const items = dailyPushes(rows, day);
  const n = await Promise.all(items.map((i) => rpc<number>(env, 'push_daily', { k: i.kind, t: i.title, b: i.body, u: i.url, g: i.tag })));
  return `push: ${items.length} daily item(s) for ${n.reduce((a, b) => a + b, 0)} device owner(s)`;
}

/** One email per steward/admin (no long BCC lists, which mail filters treat as bulk), in one Resend batch call. */
const sendEach = (env: Env, m: { subject: string; html: string; text: string }, to: string[], kind: 'join' | 'invite') =>
  sendBatch(env, [...new Set(to.map((x) => x.toLowerCase()))].map((addr) => ({ ...m, to: [addr] })), kind);

/** Tell the stewards and admins about new requests to join (names only; the phone stays on the site). */
export async function sendJoinNotices(env: Env): Promise<string[]> {
  if (!emailReady(env)) return [];
  const due = await rpc<JoinRow[]>(env, 'join_requests_due');
  const log: string[] = [];
  for (const row of due) {
    const to = (row.approvers || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!to.length) continue;
    const m = joinNotice(row);
    const r = await sendEach(env, m, to, 'join');
    if (!r.ok) { console.error('join notice failed', r.status, r.body); continue; }
    await rpc(env, 'join_request_notified', { rid: row.id });
    log.push(`join notice sent for ${row.full_name}`);
  }
  // invitations sent by members, waiting for a steward or admin (0024)
  const invites = await rpc<InviteRow[]>(env, 'invites_due').catch(() => [] as InviteRow[]);
  for (const row of invites) {
    const to = (row.approvers || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!to.length) continue;
    const m = inviteNotice(row);
    const r = await sendEach(env, m, to, 'invite');
    if (!r.ok) { console.error('invite notice failed', r.status, r.body); log.push(`invite notice failed: ${r.status}`); continue; }
    await rpc(env, 'invite_notified', { inv: row.id });
    log.push(`invite notice sent for ${row.person_name}`);
  }
  return log;
}

/** Notify everyone by email (0048): separate emails in one Resend batch, rows deleted only after Resend accepts them. */
export async function sendNews(env: Env): Promise<string[]> {
  if (!emailReady(env)) return [];
  const due = await rpc<NewsRow[]>(env, 'news_due');
  if (!due.length) return [];
  const r = await sendBatch(env, due.map((x) => ({ ...newsEmail(x), to: [x.email] })), 'news');
  if (!r.ok) { console.error('news emails failed', r.status, r.body); return [`news emails failed: ${r.status}`]; }
  await rpc(env, 'news_sent', { ids: due.map((x) => x.id) });
  return [`news emailed to ${due.length}`];
}

/** Support (0072): new issues to the family's admins, website faults to Vatavan (REMINDER_EMAIL), admins' replies to the asker. */
export async function sendSupport(env: Env): Promise<string[]> {
  if (!emailReady(env)) return [];
  const due = await rpc<SupportRow[]>(env, 'support_due');
  if (!due.length) return [];
  const log: string[] = [];
  const ops = (env.SUPPORT_EMAIL || env.REMINDER_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const who of ['admins', 'vatavan', 'asker'] as const) {
    const rows = due.filter((r) => r.who === who);
    if (!rows.length) continue;
    const ms = who === 'admins' ? rows.filter((r) => r.email).map((r) => ({ ...adminEmail(r), to: [r.email!] }))
      : who === 'asker' ? rows.filter((r) => r.email).map((r) => ({ ...askerEmail(r), to: [r.email!] }))
      : ops.length ? rows.map((r) => ({ ...vatavanEmail(r), to: ops })) : [];
    if (who === 'vatavan' && !ops.length) { log.push('support: no SUPPORT_EMAIL or REMINDER_EMAIL, website problems wait'); continue; }
    if (ms.length) {
      const r = await sendBatch(env, ms, 'support');
      if (!r.ok) { console.error('support emails failed', r.status, r.body); log.push(`support (${who}) failed: ${r.status}`); continue; }
    }
    await rpc(env, 'support_sent', { ids: [...new Set(rows.map((r) => r.id))], who });
    log.push(`support: ${ms.length} email(s) to ${who}`);
  }
  return log;
}

/** Each member's veshti/saree border for their emails (0050); on failure the emails use the default border. */
const bordersAt = new Map<string, number>();   // per family (shared Worker)
async function loadBorders(env: Env) {
  const k = S.ID || '';
  if (Date.now() - (bordersAt.get(k) || 0) < 9 * 60000) return;
  try { setBorders(await rpc<{ email: string; gender: string; border: string }[]>(env, 'email_borders')); bordersAt.set(k, Date.now()); } catch (e) { console.error('email_borders', String(e)); }
}

/** "This week in the family" (0049): Sundays after the 7 am run. Each week goes out once; recorded only after Resend accepts it. */
export async function sendWeekly(env: Env, day: Date, force = false): Promise<string> {
  if (!emailReady(env)) return 'weekly: email not set up';
  if (day.getUTCDay() !== 0 && !force) return 'weekly: not Sunday';
  const wk = ymd(day);
  const w = await rpc<WeeklyData | null>(env, 'weekly_digest', { wk });
  if (!w) return 'weekly: already sent';
  const up = upcoming(await feed(env), day);
  if (!hasNews(w, up)) { await rpc(env, 'weekly_sent', { wk, n: 0 }); return 'weekly: nothing to say this week'; }
  let sent = 0;
  for (let i = 0; i < w.recipients.length; i += 100) {
    const chunk = w.recipients.slice(i, i + 100);
    const r = await sendBatch(env, chunk.map((x) => ({ ...weeklyEmail(w, up, x.given_name, day), to: [x.email] })), 'weekly');
    if (!r.ok) { console.error('weekly failed', r.status, r.body); if (sent) await rpc(env, 'weekly_sent', { wk, n: sent }); return `weekly failed after ${sent}: ${r.status}`; }
    sent += chunk.length;
  }
  await rpc(env, 'weekly_sent', { wk, n: sent });
  return `weekly: sent to ${sent}`;
}

/** "It's been a while" (0079): one email each, marked sent only after the email service accepts it. */
export async function sendComebacks(env: Env): Promise<string> {
  if (!emailReady(env)) return 'comeback: email not set up';
  const due = await rpc<ComebackRow[]>(env, 'comeback_due');
  if (!due.length) return 'comeback: nobody due';
  const r = await sendBatch(env, due.map((x) => ({ ...comebackEmail(x), to: [x.email] })), 'comeback');
  if (!r.ok) { console.error('comeback failed', r.status, r.body); return `comeback failed: ${r.status}`; }
  await rpc(env, 'comeback_sent', { ids: due.map((x) => x.user_id) });
  return `comeback: sent to ${due.length}`;
}

/** "You were mentioned": one email per person, marked sent only after Resend accepts it. */
export async function sendMentions(env: Env): Promise<string[]> {
  if (!emailReady(env)) return [];
  const due = await rpc<MentionRow[]>(env, 'mentions_due');
  const log: string[] = [];
  for (const rows of groupByPerson(due)) {
    const m = mentionEmail(rows);
    const r = await sendEmail(env, { ...m, to: [rows[0].email] }, 'mention');
    if (!r.ok) { console.error('mention email failed', r.status, r.body); continue; }
    await rpc(env, 'mentions_sent', { ids: rows.map((x) => x.id) });
    log.push(`mention email sent to ${rows[0].given_name} (${rows.length})`);
  }
  return log;
}


/** Send each pending welcome email once. Marked sent only after Resend accepts it. */
export async function sendWelcomes(env: Env): Promise<string[]> {
  if (!emailReady(env)) return ['welcome: email not set up'];
  const due = await rpc<WelcomeRow[]>(env, 'welcome_due');
  const log: string[] = [];
  for (const row of due) {
    const m = welcomeEmail(row);
    const r = await sendEmail(env, { ...m, to: [row.email] }, 'welcome');
    if (!r.ok) { console.error('welcome failed', r.status, r.body); log.push(`welcome failed for ${row.given_name}: ${r.status}`); continue; }
    await rpc(env, 'welcome_sent', { uid: row.user_id });
    log.push(`welcome sent to ${row.given_name}`);
  }
  return log;
}

/** Today's messages: the monthly digest first (on the 1st, or when asked), then today's occasions. */
export function messagesFor(rows: FeedRow[], day: Date, forceMonthly = false): string[] {
  return messagesWithShares(rows, day, forceMonthly).map((m) => m.text);
}
/** Each message, and the version that is fine to forward (null: don't forward). */
export function messagesWithShares(rows: FeedRow[], day: Date, forceMonthly = false): { text: string; share: string | null }[] {
  const out: { text: string; share: string | null }[] = [];
  if (day.getUTCDate() === 1 || forceMonthly) {
    const m = monthlyMessage(rows, day.getUTCFullYear(), day.getUTCMonth());
    if (m) out.push({ text: m, share: monthlyMessage(rows, day.getUTCFullYear(), day.getUTCMonth(), { shareable: true }) });
  }
  for (const t of dailyMessages(rows, day)) out.push({ text: t, share: isPrivate(t) ? null : t });
  return out;
}

async function whatsapp(env: Env, text: string): Promise<string> {
  const u = new URL('https://api.callmebot.com/whatsapp.php');
  u.searchParams.set('phone', env.CALLMEBOT_PHONE!);
  u.searchParams.set('text', text);
  u.searchParams.set('apikey', env.CALLMEBOT_APIKEY!);
  const r = await fetch(u);
  const body = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!r.ok || /error|invalid/i.test(body)) throw new Error(`CallMeBot: ${r.status} ${body}`);
  return body;
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** WhatsApp's *bold* and _italic_ → HTML, for reading in the email */
const fmt = (t: string) => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(^|\s)_([^_\n]+)_/g, '$1<i>$2</i>').replace(/\n/g, '<br>');
const isPrivate = (m: string) => /^(🔒|🙏) Just for you/u.test(m);

export function emailHtml(items: { text: string; share: string | null }[], day: string): string {
  const cards = items.map(({ text: m, share }) => {
    const note = share && share !== m ? '<p style="margin:12px 0 0;color:#6e6e73;font-size:13px">The button leaves out the 🔒 birthdays.</p>' : '';
    const button = !share ? '<p style="margin:12px 0 0;color:#6e6e73;font-size:13px">Just for you, not for forwarding.</p>'
      : `${note}<p style="margin:14px 0 0"><a href="https://wa.me/?text=${encodeURIComponent(share)}" style="display:inline-block;background:#25D366;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px">Send on WhatsApp</a></p>`;
    return `<div style="background:#f5f5f7;border-radius:16px;padding:18px 20px;margin:0 0 14px;font-size:16px;line-height:1.5;color:#1d1d1f">${fmt(m)}${button}</div>`;
  }).join('');
  return layout({
    preheader: `Today's family messages, ready to forward on WhatsApp (${day}).`,
    headline: 'Family reminders.',
    body: `${cards}<p style="margin:20px 0 0;color:#86868b;font-size:13px;line-height:1.5">Tap a green button on your phone: WhatsApp opens with the message ready. Choose the family group and send. (${day})</p>`,
  });
}

async function email(env: Env, subject: string, items: { text: string; share: string | null }[], day: string) {
  // shared Worker: each family's own admins; a family's own Worker: REMINDER_EMAIL
  const to = isShared(env) ? await rpc<string[]>(env, 'family_admin_emails').catch(() => [] as string[])
    : (env.REMINDER_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!emailReady(env) || !to.length) return 'email: not set up';
  const r = await sendEmail(env, { to, subject, html: emailHtml(items, day), text: items.map((i) => i.text).join('\n\n────────\n\n') }, 'digest');
  if (!r.ok) { console.error('email failed', r.status, r.body); return `email failed: ${r.status} ${r.body.slice(0, 200)}`; }
  return 'email sent';
}

export function subjectFor(msgs: string[], day: Date): string {
  const monthly = msgs.find((m) => m.startsWith('🗓️'));
  const today = msgs.filter((m) => !m.startsWith('🗓️')).length;
  if (monthly) return `🗓️ ${monthly.match(/\*(.+?) in our family\*/)?.[1] || 'This month'} in our family${today ? ` + ${today} today` : ''}`;
  return today === 1 ? '🎂 One family occasion today' : `🎂 ${today} family occasions today`;
}

async function run(env: Env, day: Date, opts: { send: boolean; forceMonthly?: boolean }) {
  const rows = await feed(env);
  const items = messagesWithShares(rows, day, opts.forceMonthly);
  const msgs = items.map((i) => i.text);
  const log: string[] = [];
  if (opts.send && msgs.length) {
    log.push(await email(env, subjectFor(msgs, day), items, ymd(day)));
    if (!isShared(env) && env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY) {
      for (let i = 0; i < msgs.length; i++) {
        if (i) await new Promise((r) => setTimeout(r, 6000)); // CallMeBot asks for a gap between messages
        try { log.push(await whatsapp(env, msgs[i])); } catch (e) { log.push(String(e)); console.error(e); }
      }
    } else log.push('whatsapp: not set up (email only)');
  }
  if (opts.send) { try { log.push(await queueDailyPushes(env, rows, day)); } catch (e) { log.push(`push daily failed: ${e}`); } }
  return { day: ymd(day), count: msgs.length, messages: msgs, log };
}

/** Someone was stopped by the rate limit: tell the health check (at most once per person per 10 minutes). */
async function noteStopped(env: Env, key: string, req: Request) {
  const cache = (caches as unknown as { default: Cache }).default;
  const k = new Request('https://limits.family.internal/' + encodeURIComponent(key));
  if (await cache.match(k)) return;
  await cache.put(k, new Response('1', { headers: { 'Cache-Control': 'max-age=600' } }));
  const who = key.startsWith('fam:') ? 'this family together' : key.startsWith('u:') ? `login ${key.slice(2, 10)}…` : `a signed-out visitor (${req.headers.get('cf-ipcountry') || '?'})`;
  console.log('rate limited', key);
  const what = key.startsWith('mail:') ? 'asked for more than 5 sign-in emails in a minute' : key.startsWith('fam:') ? 'made over 3,000 requests in a minute' : 'made over 300 requests in a minute';
  await rpcAs(env, 'ops_record', { job: 'reading', ok: false, detail: `${who} ${what}` }).catch(() => {});
}

/** Must match the daily cron in wrangler.toml; any other cron sends welcomes. */
export const DAILY = '30 1 * * *';
/** Every minute: phone notifications only (must match wrangler.toml). */
export const PUSH = '* * * * *';
export const TEN = '*/10 * * * *';
/** Which of the three schedules a given minute (UTC) belongs to: every minute, every tenth minute, 01:30 UTC (07:00 India). */
export function cronsDue(t: Date): string[] {
  const m = t.getUTCMinutes(), h = t.getUTCHours();
  return [PUSH, ...(m % 10 === 0 ? [TEN] : []), ...(h === 1 && m === 30 ? [DAILY] : [])];
}

const same = (a: string, b: string) => a.length === b.length && [...a].reduce((x, c, i) => x | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

/** HMAC(root, slug) in hex: the per-family key Vatavan's backend derives the same way (project function standingKey) */
async function standingKeyFor(root: string, slug: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(root), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(slug)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
interface Work { family_id: string; push: number; emails: number }
/** Files the database removed (a declined child's photo): delete them from R2 too (one family, inside withFamily). */
async function purgePhotos(env: Env): Promise<string[]> {
  if (!env.PHOTOS || !S.ID) return [];
  const due = await rpc<{ id: number; path: string }[]>(env, 'photo_purge_due');
  if (!due.length) return [];
  await env.PHOTOS.delete(due.map((d) => `${S.ID}/${d.path}`));
  await rpc(env, 'photo_purge_done', { ids: due.map((d) => d.id) });
  return [`photos: ${due.length} removed`];
}
/**
 * The shared Worker's jobs, from one every-minute trigger. Only families with something waiting are visited; the
 * 7 am run is spread over the hour after it (each family in its own minute, slotOf), so 1,000 families never run at once.
 */
export async function sharedSchedule(t: Date, env0: Env): Promise<string[]> {
  const env = withPhotos(env0);
  const log: string[] = [];
  const all = await families(env);
  const byId = new Map(all.map((r) => [r.id, r]));
  const as = <T>(row: FamilyRow, fn: () => Promise<T>) => withFamily(siteFor(row, env), fn);
  const m = t.getUTCMinutes(), h = t.getUTCHours();
  const work = await rpcAs<Work[]>(env, 'families_with_work').catch((e) => { log.push(`families_with_work failed: ${e}`); return [] as Work[]; });
  for (const w of work.filter((x) => x.push > 0)) {
    const row = byId.get(w.family_id); if (!row) continue;
    log.push(...await as(row, () => sendPushes(env).catch((e) => [`push failed (${row.slug}): ${e}`])));
  }
  // a family being moved onto the platform: copy its photo files from its old storage (import.ts; off unless its secrets are set)
  if (env.IMPORT_FAMILY) log.push(...await importPhotos(env).catch((e) => [`photo import failed: ${e}`]));
  if (m % 10 === 0) {
    for (const w of work.filter((x) => x.emails > 0)) {
      const row = byId.get(w.family_id); if (!row) continue;
      log.push(...await as(row, async () => {
        await loadBorders(env);
        return (await Promise.all([purgePhotos(env).catch((e) => [`photo purge failed: ${e}`]), sendWelcomes(env).catch((e) => [`welcome failed: ${e}`]), sendJoinNotices(env).catch((e) => [`join notices failed: ${e}`]),
          sendMentions(env).catch((e) => [`mentions failed: ${e}`]), sendNews(env).catch((e) => [`news failed: ${e}`]), sendSupport(env).catch((e) => [`support failed: ${e}`])])).flat().map((x) => `${row.slug}: ${x}`);
      }));
    }
    // 0047: register this Worker's proof with the database (refuses member/anon calls without it)
    await rpcAs(env, 'proxy_token_set', { h: await sha256Hex(await proxyToken(env.SUPABASE_SERVICE_KEY)) }).catch((e) => log.push(`proxy token failed: ${e}`));
    // admins without 2-step: the database loops over the families itself (0060)
    await rpcAs(env, 'admin_mfa_run').catch((e) => log.push(`2-step job failed: ${e}`));
    // closed families: empty their photo folders (0063); nothing is kept
    if (env.PHOTOS?.list) {
      for (const fid of await rpcAs<string[]>(env, 'closed_photo_folders').catch(() => [] as string[])) {
        let cursor: string | undefined, n = 0;
        do {
          const page = await env.PHOTOS.list({ prefix: `${fid}/`, cursor, limit: 1000 });
          if (page.objects.length) { await env.PHOTOS.delete(page.objects.map((o) => o.key)); n += page.objects.length; }
          cursor = page.truncated ? page.cursor : undefined;
        } while (cursor);
        await rpcAs(env, 'closed_photo_folder_done', { fid });
        log.push(`closed family: ${n} photo file(s) removed`);
      }
    }
  }
  // 7 am India = 01:30 UTC; family slots run from 01:30 to 02:29
  const offset = h * 60 + m - 90;
  if (offset >= 0 && offset < 60) {
    if (offset === 0) {
      await rpcAs(env, 'retention_run').then((r) => log.push(`retention: ${JSON.stringify(r).slice(0, 200)}`)).catch((e) => log.push(`retention failed: ${e}`));
      await rpcAs<number>(env, 'support_tidy').then((n) => { if (n) log.push(`support: ${n} old issue(s) removed`); }).catch((e) => log.push(`support tidy failed: ${e}`));
    }
    for (const row of all.filter((r) => r.status === 'active' && slotOf(r.id) === offset)) {
      await as(row, async () => {
        await loadBorders(env);
        const r = await run(env, todayIST(), { send: true }).catch((e) => ({ log: [`digest failed: ${e}`] }));
        log.push(...r.log.map((x) => `${row.slug}: ${x}`));
        // the morning digest's last good run, for the health check (a failure also lands in the 'emails' job)
        if (!r.log.some((x) => /failed/i.test(x))) await rpcAs(env, 'ops_record', { job: 'digest', ok: true, detail: `${row.slug} ok` }).catch(() => {});
        log.push(`${row.slug}: ${await sendWeekly(env, todayIST()).catch((e) => `weekly failed: ${e}`)}`);
        log.push(`${row.slug}: ${await sendComebacks(env).catch((e) => `comeback failed: ${e}`)}`);
      });
    }
  }
  return log;
}

async function onSchedule(c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (isShared(env)) {
      const t = new Date(c.scheduledTime);
      ctx.waitUntil(sharedSchedule(t, env).then(async (l) => {
        if (l.length) console.log(l.join('; '));
        const bad = l.filter((x) => /failed/i.test(x));
        const record = (ok: boolean) => rpcAs(env, 'ops_record', { job: 'emails', ok, detail: bad.join('; ').slice(0, 400) || 'ok' }).catch(() => {});
        // a failure is kept at once; a good run is written only on the 10-minute pass, after the health check has read
        // what happened since the last one, so a failure in between still raises an alert
        if (bad.length) await record(false);
        if (t.getUTCMinutes() % 10 === 0) {
          const base = env.BASE_DOMAIN || 'vatavan.com';
          const h = await healthPass(env, t, { site: `https://${base}/`, label: `${base} (shared platform)`, photos: env.PHOTOS }).catch((e) => [`health check failed: ${e}`]);
          if (h.length) console.log(h.join('; '));
          if (!bad.length) await record(true);
        }
      }).catch((e) => console.error('shared schedule', String(e))));
      return;
    }
    // hosted: a single every-minute trigger; the minute decides which jobs run (the same times as the three triggers)
    if (env.ONE_CRON === '1' && c.cron === PUSH) {
      for (const cron of cronsDue(new Date(c.scheduledTime))) await onSchedule({ ...c, cron } as ScheduledController, { ...env, ONE_CRON: '0' }, ctx);
      return;
    }
    const record = (job: string, ok: boolean, detail: string) => rpcAs(env, 'ops_record', { job, ok, detail }).catch((e) => console.error('ops_record', String(e)));
    // hosted and paused: no emails or phone notifications go out; only the nightly clean-up keeps running
    if (env.AUTH_BROKER && isPaused(await getStanding(env))) {
      if (c.cron === DAILY) ctx.waitUntil(rpcAs(env, 'retention_run').catch((e) => console.error('retention', String(e))));
      return;
    }
    if (c.cron === PUSH) { ctx.waitUntil(sendPushes(env).then((l) => { if (l.length) console.log(l.join('; ')); }).catch((e) => console.error('push job', String(e)))); return; }
    if (c.cron === DAILY) ctx.waitUntil(loadBorders(env).then(() => run(env, todayIST(), { send: true }))
      .then(async (r) => { console.log(`sent ${r.count} for ${r.day}`); const bad = r.log.filter((l) => /failed/i.test(l)); await record('digest', !bad.length, bad.join('; ') || `${r.count} message(s)`); })
      .catch(async (e) => { console.error(e); await record('digest', false, String(e)); })
      // Sundays: This week in the family (0049)
      .then(() => sendWeekly(env, todayIST()))
      .then(async (l) => { console.log(l); if (l !== 'weekly: not Sunday') await record('weekly', !/failed/.test(l), l); })
      .catch(async (e) => { console.error('weekly', e); await record('weekly', false, String(e)); })
      // "It's been a while" (0079)
      .then(() => sendComebacks(env)).then((l) => console.log(l)).catch((e) => console.error('comeback', String(e)))
      // then the nightly clean-up (0023): old join requests, unused invitations, sent queues, old audit entries
      .then(() => rpcAs<Record<string, number>>(env, 'retention_run'))
      .then(async (r) => { console.log('retention', JSON.stringify(r)); await record('retention', true, JSON.stringify(r)); })
      .catch(async (e) => { console.error('retention', e); await record('retention', false, String(e)); })
      .then(() => rpcAs(env, 'support_tidy')).catch((e) => console.error('support tidy', String(e))));
    else ctx.waitUntil((async () => {
      await loadBorders(env);
      const ls = await Promise.all([sendWelcomes(env).catch((e) => [`welcome job failed: ${e}`]), sendJoinNotices(env).catch((e) => [`join notices failed: ${e}`]), sendMentions(env).catch((e) => [`mentions failed: ${e}`]), sendNews(env).catch((e) => [`news emails failed: ${e}`]), sendSupport(env).catch((e) => [`support emails failed: ${e}`]),
        // admins without 2-step sign-in: daily messages from the Family Admin account, admin removed after 7 days (0046)
        rpc<{ sent: number; removed: number }>(env, 'admin_mfa_run').then((r) => (r.sent || r.removed ? [`2-step: ${r.sent} message(s), ${r.removed} admin(s) removed`] : [])).catch((e) => [`2-step job failed: ${e}`])]);
      const l = ls.flat();
      if (l.length) console.log(l.join('; '));
      const bad = l.filter((x) => /failed/i.test(x));
      await record('emails', !bad.length, bad.join('; ').slice(0, 400) || 'ok');
      const h = await healthPass(env, new Date(c.scheduledTime)).catch((e) => [`health check failed: ${e}`]);
      if (h.length) console.log(h.join('; '));
    })());
}


/** The API (our address in front of Supabase): sign-in brokers, writing help, plan status, exports, then the pass-through. */
async function apiHandle(req: Request, env: Env, ctx?: ExecutionContext, family?: FamilyRow): Promise<Response> {
  const u = new URL(req.url);
  if (u.pathname.startsWith('/oauth/')) return oauth(req, env);
  if (u.pathname.startsWith('/ai/')) return ai(req, env);
  // someone trying another family's data or closed addresses: the wall stops it; this tells the operator (probe.ts)
  const site = family?.slug || u.host;
  const record = (job: string, ok: boolean, detail: string) => rpcAs(env, 'ops_record', { job, ok, detail });
  const signal = probeSignal(req, true);
  if (signal) ctx?.waitUntil(noteProbe(req, signal, site, record).catch(() => false));
  if (family && u.pathname.startsWith('/photos/')) {
    const res = await photos(req, env, u.pathname);
    if (res.status === 403) ctx?.waitUntil(noteProbe(req, 'asked for a photo it may not use', site, record).catch(() => false));
    return res;
  }
  if (u.pathname === '/standing') return standing(req, env);
  if (u.pathname === '/export/run' && req.method === 'POST') return exportRun(req, env);
  const stopped = await checkApi(req, env, family?.id);
  if (stopped) { ctx?.waitUntil(noteStopped(env, stopped, req)); return tooMany(req.headers.get('origin')); }
  const records = /^\/(rest|storage)\/v1\//.test(u.pathname) && req.method !== 'OPTIONS';
  // a family that lapsed past its grace rests: sign-in still works, so the app can say why (shared: the families row; hosted: Vatavan's answer)
  if (records && (family ? family.status === 'paused' : isPaused(await getStanding(env)))) return pausedResponse(req.headers.get('origin'));
  return proxy(req, env.SUPABASE_URL, await proxyToken(env.SUPABASE_SERVICE_KEY), S.SITE_URLS);
}

const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'X-Permitted-Cross-Domain-Policies': 'none',
  // the API is on the site's own address (/api), so 'self' covers it
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; media-src 'self' blob:; img-src 'self' data: blob: https://*.googleusercontent.com https://i.ytimg.com; connect-src 'self' https://accounts.google.com/gsi/; font-src 'self'; frame-src https://accounts.google.com/gsi/ https://www.youtube-nocookie.com; frame-ancestors 'none'; worker-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests",
};
const FILLED = /\.(html|webmanifest|txt)$/;
const page = (status: number, title: string, text: string) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#15130e;background:#fbf6ec"><h1 style="font-weight:400">${title}</h1><p>${text}</p><p><a href="https://vatavan.com" style="color:#b2401c">vatavan.com</a></p></body></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS } });

/** One Worker for every family (docs/SHARED-DB.md): <slug>.<BASE_DOMAIN> → that family's website, its /api and its look. */
/** shared Worker: photo files in R2 when bound, else in the shared project's private Storage bucket */
const withPhotos = (env: Env): Env => (env.PHOTOS || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY ? env : { ...env, PHOTOS: storageBucket(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY) });

async function sharedFetch(req: Request, env0: Env, ctx?: ExecutionContext): Promise<Response> {
  const env = withPhotos(env0);
  const u = new URL(req.url);
  // Supabase's send-email hook (sign-in emails as each family): signed, on any of our addresses
  if (u.pathname === '/hooks/send-email' && req.method === 'POST') return sendEmailHook(req, env);
  const base = env.BASE_DOMAIN || 'vatavan.com';
  const { row, moved, apiHost } = familyForHost(await families(env), u.hostname, base);
  // an address the family used to have: same path (the #… part stays with the browser), so sign-in links still work
  if (moved) return Response.redirect(`https://${moved.slug}.${base}${u.pathname}${u.search}`, 301);
  if (!row) return page(404, 'No family website here.', 'Check the address in your invitation, or ask the relative who sent it.');
  if (row.status === 'closing') return page(410, 'This family’s website has closed.', 'Its records were emailed to the family’s admin.');
  return withFamily(siteFor(row, env), async () => {
    // api.<own domain>: the address the family's own Worker answered at before it joined; every path there is the API
    if (apiHost || u.pathname === '/api' || u.pathname.startsWith('/api/')) {
      const inner = new URL(req.url);
      inner.pathname = apiHost ? u.pathname : u.pathname.slice(4) || '/';
      // this family's own key for Vatavan's plan and closing calls, the same one a family's own helper was given
      const famEnv = env.STANDING_ROOT ? { ...env, STANDING_KEY: await standingKeyFor(env.STANDING_ROOT, row.slug) } : env;
      return apiHandle(new Request(inner.toString(), req), famEnv, ctx, row);
    }
    // the family's own copy of a public file (0073 site_files: pre-blurred sign-in backdrop, link-preview image), kept in its folder
    const own = u.pathname.slice(1);
    if ((FAMILY_FILES as readonly string[]).includes(own) && (row.site_files || []).includes(own) && env.PHOTOS) {
      const f = await env.PHOTOS.get(`${row.id}/site/${own}`);
      if (f) return new Response(f.body, { headers: { ...SECURITY_HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
    }
    if (!env.ASSETS) return page(503, 'Back in a moment.', 'The website is being updated.');
    // the app icon: the family's own style (Set up your family → App icon, 0076), else its traditions' (lib/appicon.ts)
    const icon = iconPath(u.pathname, row, env);
    let res = await env.ASSETS.fetch(icon ? new Request(new URL(icon, u).toString(), req) : req);
    const type = res.headers.get('content-type') || '';
    const path = u.pathname === '/' || !/\.[a-z0-9]+$/i.test(u.pathname) ? '/index.html' : u.pathname;
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.set(k, v);
    if (path === '/sw.js') { out.set('Cache-Control', 'no-cache'); out.set('Service-Worker-Allowed', '/'); }
    if (res.ok && (FILLED.test(path) || type.includes('text/html'))) {
      const body = fillPage(await res.text(), row, env, type.includes('text/html'));
      out.delete('content-length'); out.delete('etag');
      out.set('Cache-Control', 'no-cache');
      res = new Response(body, { status: res.status, headers: out });
    } else res = new Response(res.body, { status: res.status, headers: out });
    return res;
  });
}

export { RateCounter } from './limits';

export default {
  scheduled: (c: ScheduledController, env: Env, ctx: ExecutionContext) => onSchedule(c, env, ctx),
  /**
   * For trying it out: GET /?key=<PREVIEW_KEY>&date=2026-12-01[&monthly=1][&send=1]
   * Without send=1 it only shows the messages. Without the right key it shows nothing.
   *   /welcome?key=…[&name=Ragini]  shows the welcome email with sample details
   *   /welcome?key=…&send=1         sends any pending welcomes now
   *   /weekly?key=…[&date=…]        shows This week in the family with live data
   */
  async fetch(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const u = new URL(req.url);
    if (isShared(env)) return sharedFetch(req, env, ctx);
    if (u.hostname === proxyHost() && !u.pathname.startsWith('/ops/')) return apiHandle(req, env, ctx);
    if (!(await checkKeyTries(req, env))) return new Response('Too many tries. Wait a minute.', { status: 429 });
    const key = u.searchParams.get('key') || '';
    const secret = env.PREVIEW_KEY || env.CALLMEBOT_APIKEY || '';
    if (secret.length < 12 || !same(key, secret)) return new Response('Not found', { status: 404 });
    if (u.pathname === '/ops/health') {
      const r = await runChecks(env, new Date(), u.searchParams.get('ai') === '1', true);
      const allOk = r.checks.every((x) => x.ok);
      return new Response(JSON.stringify({ allOk, at: new Date().toISOString(), checks: r.checks, runs: r.queues?.runs ?? null }, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    if (u.pathname === '/weekly') {
      // /weekly?key=…[&name=Asha][&date=2026-11-29] shows this week's email with live data (sends nothing)
      const d = u.searchParams.get('date');
      const day = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00Z') : todayIST();
      const w = await rpc<WeeklyData | null>(env, 'weekly_digest', { wk: '1900-01-01' });
      if (!w) return new Response('Not found', { status: 404 });
      const m = weeklyEmail(w, upcoming(await feed(env), day), u.searchParams.get('name') || 'Asha', day);
      return new Response(`<!-- ${m.subject.replace(/--/g, '')} -->\n${withBorder(m.html, u.searchParams.get('border'))}`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    if (u.pathname === '/welcome') {
      if (u.searchParams.get('send') === '1') return new Response(JSON.stringify(await sendWelcomes(env), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
      const m = welcomeEmail({ given_name: u.searchParams.get('name') || 'Ragini', invited_by_name: 'Meera Iyer', admins: 'Arjun Sharma', people: 42 });
      return new Response(withBorder(m.html, u.searchParams.get('border')), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    const d = u.searchParams.get('date');
    const day = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00Z') : todayIST();
    const r = await run(env, day, { send: u.searchParams.get('send') === '1', forceMonthly: u.searchParams.get('monthly') === '1' });
    return new Response(JSON.stringify(r, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  },
};
