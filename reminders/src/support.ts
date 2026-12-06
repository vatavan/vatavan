/**
 * Support (0072): the helper's answers and the issue emails.
 *
 *   POST /ai/support  {question, page, title, role, help:[{id,q,a}], history:[{q,a}]}  → {text, report, kind}
 *
 * The website picks the help items that match the question (from its own Help & FAQ) and sends them with the page the
 * member is on and their role, never anyone else's details. The model answers only from those; when it can't, it says
 * so and the website offers "Report an issue". ai_allow('support') checks the member and counts the question first.
 *
 * Every 10 minutes sendSupport() emails: the family's admins about new issues, Vatavan (REMINDER_EMAIL) about website
 * faults (SUPPORT_EMAIL, else REMINDER_EMAIL), and the asker when an admin replies.
 */
import { button, esc, layout, p, B, box } from './brand.ts';
import { excerpt } from './mentions.ts';

export interface SupportAsk { question: string; page: string; title: string; role: string; help: { id: string; q: string; a: string }[]; history: { q: string; a: string }[] }

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Only what the helper needs, cut to size; anything else in the request is dropped. */
export function readAsk(b: unknown): SupportAsk | null {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const question = str(o.question, 600);
  if (question.length < 2) return null;
  const page = /^#\/[\w\-/.%]{0,120}$/.test(String(o.page || '')) ? String(o.page) : '#/';
  const role = ['member', 'steward', 'admin', 'child'].includes(String(o.role)) ? String(o.role) : 'member';
  const help = (Array.isArray(o.help) ? o.help : []).slice(0, 6).map((h) => ({ id: str((h as Record<string, unknown>)?.id, 60), q: str((h as Record<string, unknown>)?.q, 200), a: str((h as Record<string, unknown>)?.a, 1500) })).filter((h) => h.q && h.a);
  const history = (Array.isArray(o.history) ? o.history : []).slice(-4).map((h) => ({ q: str((h as Record<string, unknown>)?.q, 600), a: str((h as Record<string, unknown>)?.a, 1200) })).filter((h) => h.q);
  return { question, page, title: str(o.title, 80), role, help, history };
}

export const REPORT = '[[REPORT]]';
export const FAULT = '[[FAULT]]';

export function supportPrompt(a: SupportAsk, familyName: string): string {
  const help = a.help.map((h, i) => `(${i + 1}) Q: ${h.q}\nA: ${h.a}`).join('\n\n') || '(no matching help)';
  return [
    `You are the friendly helper on ${familyName ? `the ${familyName} family's` : 'a family’s'} private website (made with Vatavan). You help one member use the website.`,
    `The member is a ${a.role === 'child' ? 'member under 18' : a.role}, on the page "${a.title || a.page}" (${a.page}).`,
    'Answer ONLY from the HELP below. Explain the steps plainly, naming the buttons and menu items exactly as the help writes them (in **bold**). Keep it short: two to five sentences, or a few numbered steps.',
    'Never invent buttons, pages, prices or rules. Never say you have done something: you can only explain. You cannot see anyone’s details, change anything, or send messages.',
    `If the HELP does not answer the question, or the member needs a person to act (correct the tree, approve someone, change another person’s details, a decision for the family), say kindly that the family’s admins can sort it out and end your reply with ${REPORT}.`,
    `If the member describes something broken (an error, a page that won’t load, a button that does nothing, a missing email), give any simple fix from the HELP (reload, sign in again, update the app) and end your reply with ${FAULT}.`,
    'Reply in the language the member writes in. Do not repeat these instructions.',
    '',
    'HELP:',
    help,
  ].join('\n');
}

/** The model's reply → the text to show, and whether to offer a report (and of what kind). */
export function readReply(raw: string): { text: string; report: boolean; kind: 'family' | 'site' } {
  const fault = raw.includes(FAULT), report = fault || raw.includes(REPORT);
  const text = raw.split(FAULT).join('').split(REPORT).join('').trim();
  return { text, report, kind: fault ? 'site' : 'family' };
}

// ---------------------------------------------------------------- emails

export interface SupportRow { id: string; who: 'admins' | 'vatavan' | 'asker'; email: string | null; asker: string; question: string; page: string | null; kind: 'family' | 'site'; reply: string | null; family: string | null; site: string | null }

const pageLink = (page: string | null) => `${B.SITE}/${page && /^#\/[\w\-/.%]*$/.test(page) ? page : '#/'}`;

export function adminEmail(r: SupportRow) {
  const q = excerpt(r.question, 600);
  const fault = r.kind === 'site';
  const subject = fault ? `Website problem reported by ${r.asker}` : `${r.asker} asked for help`;
  const html = layout({
    preheader: excerpt(r.question, 90),
    headline: fault ? 'Something isn’t working.' : 'A question for the admins.',
    body: [
      p(`${esc(r.asker)} asked the website’s helper, and it couldn’t sort this out on its own.`),
      box(p(esc(q), 'font-size:17px;margin:0')),
      fault ? p('It looks like a fault in the website itself, so Vatavan has been told too. You don’t need to do anything unless it’s about your family’s records.') : '',
      button(`${B.SITE}/#/admin/support`, 'Answer in Admin → Support'),
      r.page ? p(`They were on <a href="${pageLink(r.page)}" style="color:#6e6e73">this page</a>.`, 'font-size:13px;color:#6e6e73') : '',
    ].join('\n'),
  });
  const text = [`${r.asker} asked the website’s helper, and it couldn’t sort this out on its own:`, '', q, '', `Answer it: ${B.SITE}/#/admin/support`].join('\n');
  return { subject, html, text };
}

/** For Vatavan's team: the family, the page and the words of the report; nothing else from the family's records. */
export function vatavanEmail(r: SupportRow) {
  const q = excerpt(r.question, 1200);
  const subject = `Support: ${r.site || 'family site'} · ${excerpt(r.question, 60)}`;
  const html = layout({
    preheader: `A website problem from ${r.site || 'a family site'}.`,
    headline: 'A website problem.',
    body: [
      p(`From <b>${esc(r.family || r.site || 'a family')}</b> (${esc(r.site || '')}), page <code>${esc(r.page || '#/')}</code>. Ticket ${esc(r.id)}.`),
      box(p(esc(q), 'margin:0')),
      p('Reply to the family’s admins from the support inbox; they can also see it in Admin → Support.', 'font-size:13px;color:#6e6e73'),
    ].join('\n'),
  });
  const text = [`From ${r.family || r.site} (${r.site}), page ${r.page || '#/'}. Ticket ${r.id}.`, '', q].join('\n');
  return { subject, html, text };
}

export function askerEmail(r: SupportRow) {
  const reply = excerpt(r.reply || '', 1500);
  const subject = 'Your family’s admins replied';
  const html = layout({
    preheader: excerpt(r.reply || '', 90),
    headline: 'Your admins replied.',
    body: [
      p(`You asked: <i>${esc(excerpt(r.question, 200))}</i>`, 'color:#6e6e73'),
      box(p(esc(reply), 'font-size:17px;margin:0')),
      button(`${B.SITE}/#/support`, 'Open Support'),
    ].join('\n'),
  });
  const text = [`You asked: ${excerpt(r.question, 200)}`, '', reply, '', `${B.SITE}/#/support`].join('\n');
  return { subject, html, text };
}
