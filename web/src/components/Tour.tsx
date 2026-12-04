import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

/**
 * A first-visit tour of the real page: each step lights up the menu item it talks about (the tab bar on phones,
 * the menu on laptops). Shown once per device; Help → Take the tour shows it again. Nothing is sent anywhere.
 */
export interface TourStep { sel: string[]; title: string; text: string }
export const TOUR: TourStep[] = [
  { sel: ['.tabbar a[href="#/"]', '.topnav a[href="#/"]', '.side a[href="#/"]'], title: 'Home.', text: 'What’s coming up: birthdays, anniversaries, festivals and family news.' },
  { sel: ['.tabbar a[href="#/tree"]', '.topnav a[href="#/tree"]', '.side a[href="#/tree"]'], title: 'The family tree.', text: 'Find anyone and see how you’re related. Tap a name to open their profile.' },
  { sel: ['.tabbar a[href="#/talk"]', '.topnav a[href="#/talk"]', '.side a[href="#/talk"]'], title: 'Talk.', text: 'Conversations with the whole family: news, photos, recipes and memories.' },
  { sel: ['.tabbar a[href="#/chat"]', '.chatbtn', '.side a[href="#/chat"]'], title: 'Messages.', text: 'Private messages between two people. Nobody else can read them, not even the admin.' },
  { sel: ['.bell > .bellbtn'], title: 'The bell.', text: 'When someone mentions you, replies to you or shares family news, it shows up here.' },
  { sel: ['.tabbar > button:last-child', '.burger', '.side a[href="#/privacy"]'], title: 'Your details, your choice.', text: 'In My privacy (in the Menu, or under More on a phone) you choose who sees each of your details, and can change your mind any time.' },
];
const KEY = 'fam.tour.done';
export const tourDone = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
const markDone = () => { try { localStorage.setItem(KEY, '1'); } catch { /* storage off */ } };
export const TOUR_EVENT = 'fam-tour';
/** Help → Take the tour */
export const startTour = () => dispatchEvent(new Event(TOUR_EVENT));

function visible(sel: string[]): HTMLElement | null {
  for (const s of sel) for (const el of document.querySelectorAll<HTMLElement>(s)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el;
  }
  return null;
}

export function Tour({ auto }: { auto: boolean }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const steps = open ? TOUR.filter((s) => visible(s.sel)) : [];
  const step = steps[i];

  useEffect(() => {
    const go = () => { setI(0); setOpen(true); };
    addEventListener(TOUR_EVENT, go);
    let t: number | undefined;
    if (auto && !tourDone()) t = window.setTimeout(() => { if (!document.querySelector('.modal.on')) go(); }, 1200);
    return () => { removeEventListener(TOUR_EVENT, go); if (t) clearTimeout(t); };
  }, [auto]);

  const place = useCallback(() => { const el = step && visible(step.sel); setRect(el ? el.getBoundingClientRect() : null); }, [step]);
  useLayoutEffect(() => { if (open) place(); }, [open, i, place]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    addEventListener('resize', place); addEventListener('keydown', key);
    return () => { removeEventListener('resize', place); removeEventListener('keydown', key); };
  });

  function close() { markDone(); setOpen(false); }
  function next() { if (i + 1 >= steps.length) close(); else setI(i + 1); }
  if (!open || !step) return null;

  const pad = 6;
  const hole = rect ? { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  const below = !rect || rect.top < innerHeight / 2;
  const cardW = Math.min(340, innerWidth - 24);
  const left = rect ? Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), innerWidth - cardW - 12) : (innerWidth - cardW) / 2;
  // a menu item down the left side of a wide screen: the card sits beside it, so the next items stay visible
  const beside = rect && innerWidth >= 900 && rect.right + 16 + cardW < innerWidth && rect.left < innerWidth / 3;
  const cardPos = !rect ? { top: innerHeight / 3, left }
    : beside ? { top: Math.min(Math.max(12, rect.top - 8), innerHeight - 220), left: rect.right + 16 }
    : below ? { top: rect.bottom + 16, left } : { bottom: innerHeight - rect.top + 16, left };
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="A quick tour">
      <div className="tour-shade" onClick={close} />
      {hole && <div className="tour-hole" style={hole} />}
      <div className="tour-card" style={{ ...cardPos, width: cardW }}>
        <p className="tour-count">{i + 1} of {steps.length}</p>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button className="tlink" onClick={close}>{i + 1 >= steps.length ? 'Close' : 'Skip the tour'}</button>
          <span>
            {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
            <button className="pill small" autoFocus onClick={next}>{i + 1 >= steps.length ? 'Done' : 'Next'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
