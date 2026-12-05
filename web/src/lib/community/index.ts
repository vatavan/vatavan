import { useSyncExternalStore } from 'react';
import type { Family } from '../family';
import { roleOf } from '../kin/roles';
import { COMMUNITY } from '../site';
import { FESTIVAL_GROUPS, isCommunity, PACKS, type CommunityId, type FestivalGroup, type Pack } from './packs';
import type { Term } from './terms';

export * from './packs';
export type { Term } from './terms';

/**
 * Which traditions this person sees: their own choice on this device (Theme → Traditions), else the
 * family's default (site.config.json → community). Married-in relatives often pick their own.
 */
const KEY = 'fam-community', FKEY = 'fam-festivals', EVT = 'fam-community';
export const FAMILY_DEFAULT: CommunityId = isCommunity(COMMUNITY) ? COMMUNITY : 'english';

/** the admin's choice for the whole family (Set up your family, family_info.community), remembered on this device */
const FAMKEY = 'fam-family-community';
export function familyCommunity(): CommunityId {
  try { const v = localStorage.getItem(FAMKEY); if (isCommunity(v)) return v; } catch { /* storage off */ }
  return FAMILY_DEFAULT;
}
/** Dec 2026: Tamil split into 'tamil' (most homes) and 'tamil_iyer'. Someone who chose plain Tamil on this device
 *  before the split, in a family whose traditions are now Tamil (Iyer, Iyengar), moves with their family, once. */
const SPLIT = 'fam-community-tamil-split';
export function moveTamilChoice(family: string | null | undefined) {
  try {
    if (localStorage.getItem(SPLIT)) return;
    if (family === 'tamil_iyer' && localStorage.getItem(KEY) === 'tamil') localStorage.setItem(KEY, 'tamil_iyer');
    if (family) localStorage.setItem(SPLIT, '1');
  } catch { /* storage off */ }
}
export function setFamilyCommunity(id: string | null | undefined) {
  moveTamilChoice(id);
  try { if (isCommunity(id)) localStorage.setItem(FAMKEY, id); else localStorage.removeItem(FAMKEY); } catch { /* storage off */ }
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
/** true once this person picked their own traditions on this device */
export const choseCommunity = () => { try { return isCommunity(localStorage.getItem(KEY)); } catch { return false; } };
export function savedCommunity(): CommunityId {
  try { const v = localStorage.getItem(KEY); return isCommunity(v) ? v : familyCommunity(); } catch { return FAMILY_DEFAULT; }
}
export function setCommunity(id: CommunityId) {
  try { localStorage.setItem(KEY, id); localStorage.removeItem(FKEY); } catch { /* storage off */ }
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
const subscribe = (f: () => void) => { addEventListener(EVT, f); return () => removeEventListener(EVT, f); };
export const useCommunityId = () => useSyncExternalStore(subscribe, savedCommunity, () => FAMILY_DEFAULT);
export const usePack = (): Pack => PACKS[useCommunityId()];
export const currentPack = (): Pack => PACKS[savedCommunity()];

const isGroup = (g: unknown): g is FestivalGroup => FESTIVAL_GROUPS.some(([k]) => k === g);
/** the festivals the admin chose for the whole family (Set up your family, family_info.festivals), remembered on this device */
const FAMFKEY = 'fam-family-festivals';
export function familyFestivals(): FestivalGroup[] | null {
  try { const v = JSON.parse(localStorage.getItem(FAMFKEY) || 'null'); if (Array.isArray(v) && v.length) return v.filter(isGroup); } catch { /* storage off */ }
  return null;
}
export function setFamilyFestivals(groups: readonly string[] | null | undefined) {
  try { const g = (groups || []).filter(isGroup); if (g.length) localStorage.setItem(FAMFKEY, JSON.stringify(g)); else localStorage.removeItem(FAMFKEY); } catch { /* storage off */ }
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
/** Festival groups shown in the calendar: the person's own choice; else their own traditions' if they picked some;
 *  else the family's choice; else the family traditions' festivals. */
export function savedFestivals(): FestivalGroup[] {
  try {
    const v = JSON.parse(localStorage.getItem(FKEY) || 'null');
    if (Array.isArray(v)) return v.filter(isGroup);
  } catch { /* fall through */ }
  if (!choseCommunity()) { const f = familyFestivals(); if (f) return f; }
  return currentPack().festivals;
}
export function setFestivals(groups: FestivalGroup[]) {
  try { localStorage.setItem(FKEY, JSON.stringify(groups)); } catch { /* storage off */ }
  if (typeof dispatchEvent !== 'undefined') dispatchEvent(new Event(EVT));
}
let lastF = '', lastFv: FestivalGroup[] = [];
const festSnap = () => { const v = savedFestivals(); const k = v.join(','); if (k !== lastF) { lastF = k; lastFv = v; } return lastFv; };
export const useFestivals = () => useSyncExternalStore(subscribe, festSnap, () => PACKS[FAMILY_DEFAULT].festivals);

/** What `ego` calls `other` in this pack's words (null if there's no everyday word). */
export function kinTerm(f: Family, other: string, ego: string, pack: Pack = currentPack()): Term | null {
  const r = roleOf(f, other, ego);
  return r ? pack.term(r) : null;
}
/** "Chacha (चाचा)" */
export const termText = (t: Term | null) => (t ? (t.native ? `${t.word} (${t.native})` : t.word) : '');
