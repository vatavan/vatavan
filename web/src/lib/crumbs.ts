import type { Route } from '../components/common';
import { SECTION_LABEL, type HelpSection } from './help';

/** One step in the "you are here" trail. The last step has no link (it's the page you're on). */
export interface Crumb { label: string; href?: string }

export interface CrumbContext {
  /** a person's display name, or '' if not in the tree */
  personName: (id: string) => string;
  /** a Talk conversation's title, or '' if unknown */
  threadTitle: (id: string) => string;
  /** a shared photo's caption, or '' */
  photoCaption: (id: string) => string;
  isAdmin: boolean;
}

export const ADMIN_TAB_LABEL: Record<string, string> = {
  todo: 'To do', invite: 'Invite', members: 'Members', notices: 'Notices', support: 'Support', plan: 'Plan',
  requests: 'To do', deletions: 'To do', missing: 'Invite', audit: 'Members', messages: 'Notices',
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const humanize = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The trail for a page, starting at Home. Home itself has no trail. */
export function crumbsFor(route: Route, ctx: CrumbContext): Crumb[] {
  const home: Crumb = { label: 'Home', href: '#/' };
  const trail = (...rest: Crumb[]): Crumb[] => {
    const all = [home, ...rest];
    const last = all[all.length - 1];
    all[all.length - 1] = { label: last.label }; // you are here: no link
    return all;
  };
  switch (route.page) {
    case 'home': return [];
    case 'person': return trail({ label: 'Family tree', href: '#/tree' }, { label: short(ctx.personName(route.id) || 'Person') });
    case 'tree': return route.id
      ? trail({ label: 'Family tree', href: '#/tree' }, { label: short(ctx.personName(route.id) || 'Person') })
      : trail({ label: 'Family tree' });
    case 'related': return trail({ label: 'How are we related?' });
    case 'events': return route.id ? trail({ label: 'Events', href: '#/events' }, { label: route.id === 'new' ? 'Plan an event' : 'Event' }) : trail({ label: 'Events' });
    case 'privacy': return trail({ label: 'My privacy' });
    case 'photos': return route.id
      ? trail({ label: 'Photos', href: '#/photos' }, { label: short(ctx.photoCaption(route.id) || 'Photo') })
      : trail({ label: 'Photos' });
    case 'talk': return route.id
      ? trail({ label: 'Family notes', href: '#/talk' }, { label: short(ctx.threadTitle(route.id) || 'Note') })
      : trail({ label: 'Family notes' });
    case 'chat': return route.id
      ? trail({ label: 'Letters', href: '#/chat' }, { label: route.id === 'site' ? 'Family Admin' : short(ctx.personName(route.id) || 'Letter') })
      : trail({ label: 'Letters' });
    case 'calendar': {
      const m = route.at?.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
      if (!m) return trail({ label: 'Calendar' });
      const month = `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`;
      return m[3]
        ? trail({ label: 'Calendar', href: '#/calendar' }, { label: month, href: `#/calendar/${m[1]}-${m[2]}` }, { label: `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]?.slice(0, 3)}` })
        : trail({ label: 'Calendar', href: '#/calendar' }, { label: month });
    }
    case 'help': return route.section && route.section in SECTION_LABEL
      ? trail({ label: 'Support', href: '#/support' }, { label: 'Help & FAQ', href: '#/help' }, { label: SECTION_LABEL[route.section as HelpSection] })
      : trail({ label: 'Support', href: '#/support' }, { label: 'Help & FAQ' });
    case 'support': return trail({ label: 'Support' });
    case 'ideas': return trail({ label: 'Ideas' });
    case 'admin': {
      const root = ctx.isAdmin ? 'Admin' : 'Steward';
      const tab = route.tab && ADMIN_TAB_LABEL[route.tab];
      return tab && tab !== root ? trail({ label: root, href: '#/admin' }, { label: tab }) : trail({ label: root });
    }
    case 'whatsnew': return trail({ label: 'What’s New!' });
    case 'child': return trail({ label: 'Waiting for a parent' });
    case 'setup': return trail({ label: 'Set up your family' });
    case 'build': return trail(ctx.isAdmin ? { label: 'Set up your family', href: '#/setup' } : { label: 'Family tree', href: '#/tree' }, { label: 'Build the tree' });
    case 'notfound': return trail({ label: 'Page not found' });
    case 'print': return trail({ label: 'Family tree', href: '#/tree' }, { label: 'Print or save' });
  }
}

/** Where Back goes when there is no earlier page in this visit: one step up the trail. */
export function parentHref(crumbs: Crumb[]): string {
  for (let i = crumbs.length - 2; i >= 0; i--) if (crumbs[i].href) return crumbs[i].href!;
  return '#/';
}
