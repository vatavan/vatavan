import { useSyncExternalStore } from 'react';
import { applyTextSize } from './theme';
import { MENUS } from './community/menus';

/**
 * The member's language (follows Theme → Traditions; an elder link can set it). Since Dec 2026 the menus are always
 * in English (owner's decision); this language only picks the page text when Pages in … too is on (lib/i18n/pages.ts).
 * The menu words in lib/community/menus.ts are kept for the review sheets.
 */
export type MenuLang = string; // 'en' or a key of MENUS
const KEY = 'fam-menu-lang';
const EVT = 'fam-menu-lang';
const known = (l: string | null): l is string => !!l && (l === 'en' || l in MENUS);

/** the admin's choice for the whole family (family_info.menu_lang), remembered on this device */
const FAMKEY = 'fam-family-menu';
export function savedMenuLang(): MenuLang {
  try { const v = localStorage.getItem(KEY); if (known(v)) return v; const f = localStorage.getItem(FAMKEY); return known(f) ? f : 'en'; } catch { return 'en'; }
}
export function setFamilyMenuLang(l: string | null | undefined) {
  try { if (known(l ?? null) && l !== 'en') localStorage.setItem(FAMKEY, l!); else localStorage.removeItem(FAMKEY); } catch { /* storage off */ }
  if (typeof document !== 'undefined') document.documentElement.dataset.menu = 'en';
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
export function setMenuLang(l: MenuLang) {
  if (!known(l)) l = 'en';
  try { localStorage.setItem(KEY, l); } catch { /* storage off */ }
  if (typeof document !== 'undefined') document.documentElement.dataset.menu = 'en';
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
const subscribe = (f: () => void) => { addEventListener(EVT, f); return () => removeEventListener(EVT, f); };
export const useMenuLang = () => useSyncExternalStore(subscribe, savedMenuLang, () => 'en' as MenuLang);

/** Tamil for every menu word (kept for the menu test; every language is in MENUS). */
export const TA: Record<string, string> = MENUS.ta;
export const menuText = (l: MenuLang, en: string) => (l !== 'en' && MENUS[l]?.[en]) || en;
/** Menu words: always English (Dec 2026). Kept as a hook so the menus have one place to change. */
export function useT() { return (en: string) => en; }

/**
 * An elder's invitation link (?elder=1[&lang=hi], made by "Set this up for …"): larger text and, if asked, menus in their language
 * on that phone, then the link's address is tidied so a reload doesn't do it again.
 */
export function applyElderLink(loc: Location = location, hist: History = history): boolean {
  const q = new URLSearchParams(loc.search);
  if (q.get('elder') !== '1') return false;
  applyTextSize('larger');
  const lang = q.get('lang') || (q.get('ta') === '1' ? 'ta' : '');   // older links said ta=1
  if (lang) { setMenuLang(lang); try { localStorage.setItem('fam-page-lang', '1'); } catch { /* storage off */ } }
  try { localStorage.setItem('fam.elder', '1'); } catch { /* storage off */ }
  hist.replaceState(hist.state, '', loc.pathname + loc.hash);
  return true;
}
