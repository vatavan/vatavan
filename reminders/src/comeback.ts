/**
 * "It's been a while" (0079): a personal email to a member who joined but hasn't visited for three weeks, at most once
 * a month, and only when something is waiting for them. Built from comeback_due() (server key only): a question
 * someone asked them in family notes, and counts of new photos, notes and relatives since their last visit.
 */
import { button, esc, layout, p, B } from './brand.ts';

export interface ComebackRow { user_id: string; email: string; given_name: string; last_seen: string; questions: number; question: string | null; photos: number; notes: number; joined: number }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** what's waiting, most personal first */
export function comebackLines(r: ComebackRow): string[] {
  const out: string[] = [];
  if (r.questions) out.push(r.questions === 1 && r.question ? `Someone asked you a question: “${r.question}”` : `${plural(r.questions, 'question is', 'questions are')} waiting for your answer`);
  if (r.photos) out.push(`${plural(r.photos, 'new photo', 'new photos')} in the family album`);
  if (r.notes) out.push(`${plural(r.notes, 'new family note', 'new family notes')}`);
  if (r.joined) out.push(`${plural(r.joined, 'relative has', 'relatives have')} joined`);
  return out;
}

export function comebackSubject(r: ComebackRow): string {
  if (r.questions) return r.questions === 1 ? `A question is waiting for you on ${B.DOMAIN}` : `${r.questions} questions are waiting for you on ${B.DOMAIN}`;
  if (r.photos) return `${plural(r.photos, 'new photo', 'new photos')} on ${B.DOMAIN} since your last visit`;
  return `What’s new in the family since your last visit`;
}

export function comebackEmail(r: ComebackRow) {
  const lines = comebackLines(r);
  const link = `${B.SITE}/${r.questions ? '#/talk' : '#/'}`;
  const html = layout({
    preheader: lines[0] || 'Here’s what’s new on the family website.',
    headline: 'It’s been a while.',
    body: [
      p(`Hi ${esc(r.given_name)}, here’s what’s new on our family website since you last visited:`),
      `<ul style="margin:0 0 18px;padding-left:20px;font-size:16px;line-height:1.6">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`,
      button(link, r.questions ? 'Answer the question' : 'Have a look'),
      p(`Don’t want these emails? Turn off “It’s been a while” in <a href="${B.SITE}/#/privacy" style="color:#6e6e73">My privacy</a>.`, 'font-size:13px;color:#6e6e73'),
    ].join('\n'),
  });
  const text = [`Hi ${r.given_name}, here’s what’s new on our family website since you last visited:`, '', ...lines.map((l) => `• ${l}`), '', link, '', `Turn these emails off: ${B.SITE}/#/privacy`].join('\n');
  return { subject: comebackSubject(r), html, text };
}
