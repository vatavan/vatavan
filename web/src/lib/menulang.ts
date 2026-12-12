import { useSyncExternalStore } from 'react';
import { applyTextSize } from './theme';
import { MENUS } from './community/menus';

/**
 * The member's language (follows Theme → Traditions; an elder link can set it). Menus and page names are in English
 * unless the member turns on **Menus and page names in …** (Theme → Traditions, per device; 12 Dec 2026, owner's
 * decision: an option, never forced). Pages themselves stay English.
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

/** The member's own choice to see menus and page names in their language (off unless they turn it on). */
const OWN = 'fam-own-lang';
export function ownLangOn(): boolean { try { return localStorage.getItem(OWN) === '1'; } catch { return false; } }
export function setOwnLang(on: boolean) {
  try { if (on) localStorage.setItem(OWN, '1'); else localStorage.removeItem(OWN); } catch { /* storage off */ }
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
/** the language menus and page names are shown in: '' while the member hasn't turned it on, or their language is English */
export function shownLang(): string { const l = savedMenuLang(); return ownLangOn() && l !== 'en' && l in MENUS ? l : ''; }
export const useShownLang = () => useSyncExternalStore(subscribe, shownLang, () => '');
/** a language's own name in its own script (தமிழ், हिन्दी …), for the Theme switch */
export function langName(l: string): string {
  try { const n = new Intl.DisplayNames([l], { type: 'language' }).of(l); if (n && n !== l) return n; } catch { /* old browser */ }
  return l;
}

/** Tamil for every menu word (kept for the menu test; every language is in MENUS). */
export const TA: Record<string, string> = MENUS.ta;
export const menuText = (l: MenuLang, en: string) => (l !== 'en' && MENUS[l]?.[en]) || en;
/** Menu words: English, or the member's language once they've turned it on in Theme → Traditions. */
export function useT() { const l = useShownLang(); return (en: string) => (l ? menuText(l, en) : en); }

/**
 * An elder's invitation link (?elder=1[&lang=hi], made by "Set this up for …"): larger text and, if asked, menus in their language
 * on that phone, then the link's address is tidied so a reload doesn't do it again.
 */
export function applyElderLink(loc: Location = location, hist: History = history): boolean {
  const q = new URLSearchParams(loc.search);
  if (q.get('elder') !== '1') return false;
  applyTextSize('larger');
  const lang = q.get('lang') || (q.get('ta') === '1' ? 'ta' : '');   // older links said ta=1
  if (lang) { setMenuLang(lang); setOwnLang(true); }   // the link asked for that language
  try { localStorage.setItem('fam.elder', '1'); } catch { /* storage off */ }
  hist.replaceState(hist.state, '', loc.pathname + loc.hash);
  return true;
}
