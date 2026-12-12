/**
 * Family traditions in the interface (Kerala–Tamil Iyer): woven borders chosen by gender,
 * kolam background. Page names in the member's own language are an opt-in (lib/menulang.ts, components/Heritage.tsx PageNames).
 * Spec: web/DESIGN.md. Preferences live in member_prefs (0028).
 */

export type Scripts = 'both' | 'ml' | 'ta' | 'en';

export { TEXTILES, TEXTILE, COMMUNITY_TEXTILES, borderChoices, borderFor, borderName, type Textile, type Border } from './textiles';

export const SCRIPTS: [Scripts, string, string][] = [['both', 'Both', 'en'], ['ml', 'മലയാളം', 'ml'], ['ta', 'தமிழ்', 'ta'], ['en', 'English', 'en']];

export const showMl = (s: Scripts) => s === 'both' || s === 'ml';
export const showTa = (s: Scripts) => s === 'both' || s === 'ta';


