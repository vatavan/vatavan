import { describe, expect, it } from 'vitest';
import { buildFamily } from './family';
import { gapsNear } from './gaps';
import type { Person } from './types';

const P = (id: string, birth_year: number | null, is_living = true, gender = 'm'): Person =>
  ({ id, given_name: id, surname: '', birth_surname: '', gender, birth_year, is_living, death_date: null, death_place: null, sort_key: null } as unknown as Person);

describe('gaps a relative can fill', () => {
  const persons = [P('gp', 1940), P('gm', 1942, true, 'f'), P('dad', 1965), P('mum', 1968, true, 'f'), P('me', 1992), P('uncle', 1970), P('cousin', 1996), P('kid', 2015)];
  const links = [['gp', 'dad'], ['gm', 'dad'], ['gp', 'uncle'], ['gm', 'uncle'], ['dad', 'me'], ['mum', 'me'], ['uncle', 'cousin'], ['dad', 'kid'], ['mum', 'kid']]
    .map(([parent_id, child_id]) => ({ parent_id, child_id }));
  const partners = [{ person_a: 'gp', person_b: 'gm', kind: 'married' }, { person_a: 'dad', person_b: 'mum', kind: 'married' }];
  const f = buildFamily(persons, links as never, partners as never);
  it('asks who adults married, never about children or people marked single', () => {
    const g = gapsNear(f, 'me', { year: 2026, single: () => false });
    const ids = g.filter((x) => x.kind === 'spouse').map((x) => x.id);
    expect(ids).toContain('uncle');       // 56, no spouse recorded
    expect(ids).toContain('cousin');      // 30
    expect(ids).not.toContain('kid');     // a child
    expect(ids).not.toContain('me');      // never yourself
    expect(gapsNear(f, 'me', { year: 2026, single: (id) => id === 'uncle' }).map((x) => x.id)).not.toContain('uncle');
  });
  it('asks about children only for couples over 40 with none recorded', () => {
    const g = gapsNear(f, 'me', { year: 2026, single: () => false }).filter((x) => x.kind === 'children');
    expect(g).toEqual([]);   // both couples have children
  });
});
