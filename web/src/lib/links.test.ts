import { describe, expect, it } from 'vitest';
import { parseRoute } from '../components/common';
import { SECTION_LABEL } from './help';

// Broken-link check: every fixed in-site link (#/…) written anywhere in the website or the emails must open a real page.
const web = import.meta.glob(['../**/*.tsx', '../**/*.ts', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mail = import.meta.glob(['../../../reminders/src/**/*.ts', '!../../../reminders/src/**/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const files = { ...web, ...mail };

/** Fixed links only: the address must end where the text does (quote, bracket, space), not run into `${…}`. */
function links(): { link: string; file: string }[] {
  const out: { link: string; file: string }[] = [];
  for (const [file, src] of Object.entries(files)) {
    for (const m of src.matchAll(/#\/[A-Za-z0-9/_-]*(?=["'`)\s*<,]|\.\s)/g)) out.push({ link: m[0].replace(/\/$/, ''), file });
  }
  return out;
}

describe('in-site links', () => {
  const found = links();
  it('finds the links', () => { expect(found.length).toBeGreaterThan(50); });

  it('every fixed link opens a real page', () => {
    const broken = found.filter(({ link }) => link !== '#' && parseRoute(link).page === 'notfound');
    expect(broken).toEqual([]);
  });

  it('every Help link names a real Help section', () => {
    const bad = found.filter(({ link }) => /^#\/help\/./.test(link) && !(link.slice(7) in SECTION_LABEL));
    expect(bad).toEqual([]);
  });

  it('unknown addresses show Page not found, old links still work', () => {
    expect(parseRoute('#/nonsense').page).toBe('notfound');
    expect(parseRoute('#/p').page).toBe('notfound');
    expect(parseRoute('#/talk/not-a-thread').page).toBe('notfound');
    for (const h of ['', '#', '#/', '#/home', '#/auth?token_hash=x', '#/join/abc', '#/join', '#/invite/k7qp2xzr9m0a']) expect(parseRoute(h).page).toBe('home');
    expect(parseRoute('#/stories').page).toBe('talk');
  });
});
