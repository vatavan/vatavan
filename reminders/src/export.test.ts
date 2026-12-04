import { describe, it, expect } from 'vitest';
import { treeHtml, exportRun, photoName } from './export';
import type { Person } from '../../web/src/lib/types';

const P = (id: string, given: string, living: boolean, by: number | null = null): Person =>
  ({ id, given_name: given, surname: 'Example', birth_surname: '', gender: 'M', birth_year: by, is_living: living, death_date: living ? null : '19900000', death_place: null, sort_key: by ? `${by}.001` : null } as Person);

describe('closing export', () => {
  it('draws the tree with partners beside each other, living people by name, Private when they said no', () => {
    const persons = [P('a', 'Asha', false, 1920), P('b', 'Bala', false, 1922), P('c', 'Chitra', true, 1950), P('d', 'Dev', true, 1980)];
    const html = treeHtml(persons, [{ child_id: 'c', parent_id: 'a', kind: 'birth' }, { child_id: 'd', parent_id: 'c', kind: 'birth' }],
      [{ person_a: 'a', person_b: 'b', kind: 'married', is_current: false, start_date: null, place: null }], new Set(['d']), 'The Examples');
    expect(html).toContain('Asha Example');
    expect(html).toContain('&amp; Bala Example');
    expect(html).toContain('Chitra Example');
    expect(html).not.toContain('Dev Example');
    expect(html).toContain('Private');
    expect(html.indexOf('Asha')).toBeLessThan(html.indexOf('Chitra'));
  });
  it('answers only Vatavan (the site\'s own key)', async () => {
    const env = { AUTH_BROKER: 'https://api.example.org', STANDING_KEY: 'k'.repeat(64), SUPABASE_URL: 'https://db.example.org', SUPABASE_SERVICE_KEY: 'sb_secret_x' };
    const bad = await exportRun(new Request('https://x/export/run', { method: 'POST', headers: { 'x-standing-key': 'j'.repeat(64) }, body: '{}' }), env);
    expect(bad.status).toBe(403);
    const none = await exportRun(new Request('https://x/export/run', { method: 'POST', body: '{}' }), { ...env, STANDING_KEY: undefined });
    expect(none.status).toBe(404);
  });
  it('names photographs in order and keeps their kind', () => {
    expect(photoName(0, { path: 'album/x.JPG', caption: null, taken_year: null })).toBe('photos/0001.jpg');
    expect(photoName(41, { path: 'album/y', caption: null, taken_year: null })).toBe('photos/0042.jpg');
  });
});
