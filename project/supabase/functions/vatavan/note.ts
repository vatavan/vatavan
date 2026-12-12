// A personal note from Vatavan to one person who signed up, written in vatavan.com's #admin (Send a note…, 13 Dec 2026).
// The words are typed by Vatavan's owner; they go out in the branded look, start with "Hello <first name>," and end with
// the usual "Warmly, Vatavan" (so don't sign the message). Replies go to hello@vatavan.com.
// Formatting kept simple and safe: a blank line starts a paragraph, a line starting with "- " is a bullet,
// "**words**" is bold. Everything else is plain text (escaped), never HTML.
import type { Email } from './email.ts';

// text-node escaping only (these words never go into an attribute), so apostrophes stay readable in the plain-text part
const escH = (v: string) => v.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const bold = (v: string) => v.replace(/\*\*([^*\n]{1,120})\*\*/g, '<b>$1</b>');
export const NOTE_LIMITS = { subject: 120, message: 4000 };

/** the typed message as safe paragraphs */
export function noteParas(message: string): string[] {
  return message.replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/).map((block) => block.split('\n')
    .map((line) => line.trim()).filter(Boolean)
    .map((line) => /^[-•*]\s+/.test(line) ? '• ' + bold(escH(line.replace(/^[-•*]\s+/, ''))) : bold(escH(line)))
    .join('<br>')).filter(Boolean);
}

export function personalNote(first: string | null, subject: string, message: string, button = true): { subject: string; email: Email } {
  const s = subject.trim().replace(/\s+/g, ' ');
  return {
    subject: s,
    email: {
      headline: escH(/[.!?…]$/.test(s) ? s : s + '.'),
      preheader: message.trim().split('\n')[0].slice(0, 110),
      paras: [`Hello ${escH(first || 'there')},`, ...noteParas(message)],
      button: button ? { label: 'Continue on vatavan.com', href: 'https://vatavan.com/' } : undefined,
    },
  };
}
