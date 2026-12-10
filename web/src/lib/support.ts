/**
 * Support (0072): the helper at the bottom right of every page. It answers from the site's own Help & FAQ and the page the
 * member is on. The website picks the help items that match (here), the Worker's /ai/support turns them into an answer,
 * and when that isn't enough the member reports an issue (a ticket for the family's admins, or for Vatavan).
 */
import { helpFor, SECTION_LABEL, type HelpItem, type HelpSection } from './help';
import type { Route } from '../components/common';
import type { Role } from './types';

/** the part of the help that belongs to the page the member is on */
export function sectionFor(route: Route): HelpSection {
  switch (route.page) {
    case 'person': return 'profile';
    case 'tree': case 'print': return 'tree';
    case 'related': return 'related';
    case 'calendar': return 'calendar';
    case 'talk': return 'talk';
    case 'chat': return 'chat';
    case 'photos': return 'photos';
    case 'events': return 'events';
    case 'privacy': return 'privacy';
    case 'admin': case 'setup': case 'build': return 'admin';
    case 'child': return 'start';
    case 'home': return 'family';
    case 'support': case 'help': return 'support';
    default: return 'start';
  }
}

/** a short name for the page, for the helper ("Photos", "Your profile") */
export const pageTitle = (route: Route) => (route.page === 'home' ? 'Home' : route.page === 'support' ? 'Support' : SECTION_LABEL[sectionFor(route)]);

/** the address of the page, kept to the site's own `#/…` form */
export function pageOf(route: Route): string {
  const h = location.hash.replace(/[?].*$/, '');
  return /^#\/[\w\-/.%]{0,120}$/.test(h) ? h : route.page === 'home' ? '#/' : `#/${route.page}`;
}

const STOP = new Set('a an the to of in on for and or is are am be i my me we our you your it this that do does did how can could what where when who why which with from at by about there here get got not no yes please want need would should will just like any some'.split(' '));
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');

/** The help items that best match a question, best first (a word in the question scores 3, in the answer 1; the page's own section a little extra). */
export function matchHelp(items: HelpItem[], q: string, section?: HelpSection, n = 5): HelpItem[] {
  const ws = [...new Set(words(q).map(stem))];
  if (!ws.length) return section ? items.filter((h) => h.section === section).slice(0, n) : [];
  const scored = items.map((h) => {
    const hq = words(h.q).map(stem), ha = words(h.a).map(stem);
    let s = 0;
    for (const w of ws) { if (hq.some((x) => x.startsWith(w) || w.startsWith(x) && x.length > 3)) s += 3; else if (ha.some((x) => x.startsWith(w))) s += 1; }
    if (s && h.section === section) s += 1.5;
    return { h, s };
  }).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s);
  return scored.slice(0, n).map((x) => x.h);
}

/** questions to suggest when the helper opens: the first few for the page you're on */
export function suggestions(role: Role | null | undefined, section: HelpSection): HelpItem[] {
  const here = helpFor(role, section);
  return (here.length >= 2 ? here : [...here, ...helpFor(role, 'start')]).slice(0, 3);
}

/** words that mean the member wants to report something rather than learn how */
export const SOUNDS_BROKEN = /\b(bug|broken|error|crash|crashes|crashed|not working|doesn'?t work|does not work|won'?t (load|open|work)|can'?t (sign|log) ?in|stuck|blank|frozen|wrong|missing|report)\b/i;

/** the plain answer when the AI helper isn't there (under 18, or it couldn't answer) */
export function plainAnswer(items: HelpItem[]): string | null {
  return items[0]?.a ?? null;
}
