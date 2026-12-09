/**
 * The sign-in emails Supabase sends (Authentication → Emails → Templates), in the website's look.
 * `npm run templates` writes them to supabase/templates/; paste each into the dashboard.
 * {{ .ConfirmationURL }} is filled in by Supabase.
 */
import { box, button, C, layout, p, signature, withBorder, B } from './brand.ts';
import { S } from './site.ts';
import { calendarDays } from './tradition.ts';

// Links come to our own site (not supabase.co, which some Indian providers block); the site verifies the token.
// Email scanners that merely open the link don't use it up, because nothing happens until the page runs.
const LINK = '{{ .SiteURL }}/#/auth?token_hash={{ .TokenHash }}&type=email';
// the same email's one-time code, for people whose link breaks (spam scanners, WhatsApp's browser): typed on the site
const TOKEN = '{{ .Token }}';
/** the code, large, with what to do with it; nothing when there's no code */
const codeBlock = (code: string) => (code ? `<p style="margin:18px 0 6px;font-size:15px;line-height:1.5;color:${C.light}">Or type this code on the sign-in page:</p>
<p style="margin:0 0 18px;font-size:34px;font-weight:700;letter-spacing:8px;font-family:Menlo,Consolas,monospace;color:${C.ink}">${code}</p>` : '');

const safety = (what: string, link: string) => box([
  `<b>Is this genuine?</b> Yes. It comes from <b>${S.EMAIL_FROM}</b>, and the button opens <b>${B.DOMAIN}</b>, our family website. Check that address in your browser after you tap.`,
  `We will never ask for a password, bank details or money, and nobody in the family will ever ask you for the code in this email.`,
  `Weren’t expecting this? Just ignore it. Nothing happens unless you tap ${what}.${B.SIGNER.phone ? ` Not sure? Call or WhatsApp me before you tap: <a href="tel:${B.SIGNER.tel}" style="color:${C.link};text-decoration:none">${B.SIGNER.phone}</a>.` : ''}`,
].map((t, i, a) => `<p style="margin:0 0 ${i === a.length - 1 ? 0 : 10}px">${t}</p>`).join(''));

const fallback = (link: string) => `<p style="margin:0 0 4px;font-size:13px;line-height:1.5;color:${C.light}">If the button doesn’t work, copy this link into your browser:</p>
<p style="margin:0 0 8px;font-size:12px;line-height:1.4;color:${C.light};word-break:break-all"><a href="${link}" style="color:${C.light}">${link}</a></p>`;

/** "Confirm signup": the first email a newly invited relative gets. */
export const confirmSubject = () => `You're invited to the ${B.FAMILY} family website`;
/** link: Supabase's template placeholder by default; the shared Worker's send-email hook passes the real link */
export function confirmSignup(link = LINK, code = TOKEN): string {
  return withBorder(layout({
    preheader: 'Confirm your email to join our private family website: the family tree, calendar and photos.',
    headline: 'You’re invited.',
    body: [
      p('Hello,'),
      p(`I’m <b>${B.SIGNER.who}</b>, and I look after our family website, <b>${B.DOMAIN}</b>. You’re getting this email because you, or a relative on your behalf, asked to join it with this address.`),
      p(`It’s a private home online for the ${B.FAMILY} family: our family tree, a family calendar with ${calendarDays() ? `${calendarDays()}, ` : ''}birthdays and remembrance days, family photos, and conversations about our traditions, recipes and news. It’s only for family, and nothing on it is public.`),
      p('All you need to do is confirm this is your email address:'),
      button(link, 'Confirm my email and join'),
      codeBlock(code),
      p(`<b>What happens next:</b> you’ll land on the website, find your place in the family tree, and read a short privacy note. You decide who sees each detail about you, and you can change your mind any time.`),
      safety('the button', link),
      fallback(link),
      signature(),
    ].join('\n'),
  }));
}

/** "Magic Link": the sign-in link for someone who has already joined. */
export const magicSubject = () => `Your sign-in link for ${B.DOMAIN}`;
export function magicLink(link = LINK, code = TOKEN): string {
  return withBorder(layout({
    preheader: 'Tap to sign in to our family website, or type the code. It works once.',
    headline: 'Sign in.',
    body: [
      p('Hello,'),
      p(`Here’s your link to sign in to <b>${B.DOMAIN}</b>, our family website. It works once and expires soon.`),
      button(link, 'Sign in to the family website'),
      codeBlock(code),
      safety('the button', link),
      fallback(link),
      signature(),
    ].join('\n'),
  }));
}
