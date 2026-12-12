// Menus and page names in the member's own language: an option, never forced (12 Dec 2026).
import { beforeEach, describe, expect, it } from 'vitest';
import { menuText, ownLangOn, setMenuLang, setOwnLang, shownLang } from './menulang';
import { pageTitle } from '../components/Heritage';
import { parseRoute } from '../components/common';
import { MENUS } from './community/menus';

const store: Record<string, string> = {};
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; }, clear: () => { for (const k of Object.keys(store)) delete store[k]; } };

describe('own language for menus and page names', () => {
  beforeEach(() => { localStorage.clear(); });
  it('is off by default, even when the traditions have a language', () => {
    setMenuLang('ta');
    expect(ownLangOn()).toBe(false);
    expect(shownLang()).toBe('');
  });
  it('shows the chosen language only after the member turns it on', () => {
    setMenuLang('ta'); setOwnLang(true);
    expect(shownLang()).toBe('ta');
    setOwnLang(false);
    expect(shownLang()).toBe('');
  });
  it('never shows a language the menus have no words for, or English', () => {
    setOwnLang(true);
    setMenuLang('en'); expect(shownLang()).toBe('');
    setMenuLang('xx'); expect(shownLang()).toBe('');
  });
  it('one language at a time: no Malayalam beside Tamil', () => {
    setMenuLang('ta'); setOwnLang(true);
    const t = pageTitle(parseRoute('#/tree'), null)!;
    expect(menuText(shownLang(), t)).toBe(MENUS.ta['Family tree']);
    expect(menuText(shownLang(), t)).not.toContain('കുടുംബ');
  });
  it('every page title has a word in every menu language', () => {
    const pages = ['#/tree', '#/related', '#/calendar', '#/talk', '#/chat', '#/photos', '#/privacy', '#/whats-new', '#/events', '#/admin', '#/setup', '#/build', '#/ideas', '#/child'];
    for (const [lang, words] of Object.entries(MENUS)) for (const h of pages) {
      const en = pageTitle(parseRoute(h), null)!;
      expect(words[en], `${lang} ${en}`).toBeTruthy();
    }
    expect(pageTitle(parseRoute('#/p/P1'), 'P1')).toBe('My profile');
    expect(pageTitle(parseRoute('#/p/P2'), 'P1')).toBeNull();
    expect(pageTitle(parseRoute('#/'), null)).toBeNull();
  });
});
