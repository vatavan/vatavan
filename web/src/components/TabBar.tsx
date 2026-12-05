import { useStore } from '../lib/store';
import { usePresence } from '../lib/presence';
import type { Route } from './common';
import { useT } from '../lib/menulang';

/** Phones: the main places one thumb away. Hidden on larger screens (the sidebar does this there). */
export function TabBar({ route, onMore }: { route: Route; onMore: () => void }) {
  const { snap } = useStore();
  const { unread } = usePresence();
  const t = useT();
  const tab = (href: string, on: boolean, label: string, icon: React.ReactNode) => (
    <a href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{icon}<span>{t(label)}</span></a>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      {tab('#/', route.page === 'home', 'Home',
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 10.5 12 3.5l8.5 7" /><path d="M5.5 9v10.5a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1V9" /></svg>)}
      {tab('#/tree', route.page === 'tree', 'Tree',
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2.5" width="6" height="5" rx="1.5" /><rect x="2.5" y="16.5" width="6" height="5" rx="1.5" /><rect x="15.5" y="16.5" width="6" height="5" rx="1.5" /><path d="M12 7.5v4.5M5.5 16.5V12h13v4.5" /></svg>)}
      {tab('#/talk', route.page === 'talk', 'Notes',
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5h8.5l4 4V20a.5.5 0 0 1-.5.5H6.5A.5.5 0 0 1 6 20z" /><path d="M14 3.5V8h4.5M9 12h6.5M9 15.5h4.5" /></svg>)}
      {snap.me ? tab('#/chat', route.page === 'chat', 'Letters',
        <span className="tabicon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" /></svg>
          {unread > 0 && <b className="tabbadge" aria-label={`${unread} unread`}>{unread > 9 ? '9+' : unread}</b>}
        </span>) : null}
      <button type="button" onClick={onMore} className={['related', 'privacy', 'admin', 'photos', 'calendar', 'help', 'support', 'whatsnew', 'setup'].includes(route.page) ? 'on' : ''}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="5.5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="18.5" cy="12" r="1.4" /></svg>
        <span>{t('More')}</span></button>
    </nav>
  );
}

/** Laptops: the five main places as one pill in the top bar; everything else is in the Menu. Hidden on phones (the tab bar does this there). */
export function TopNav({ route }: { route: Route }) {
  const t = useT();
  const items: [string, string, boolean][] = [
    ['#/', 'Home', route.page === 'home'],
    ['#/tree', 'Family tree', route.page === 'tree'],
    ['#/calendar', 'Calendar', route.page === 'calendar' || route.page === 'events'],
    ['#/photos', 'Photos', route.page === 'photos'],
    ['#/talk', 'Family notes', route.page === 'talk'],
  ];
  return (
    <nav className="topnav" aria-label="Main places">
      {items.map(([href, label, on]) => <a key={href} href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{t(label)}</a>)}
    </nav>
  );
}
