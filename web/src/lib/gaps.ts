import type { Family } from './family';
import { closeRelatives } from './invite';

/**
 * Gaps in the tree that a relative near them can fill (Dec 2026): the family admin rarely knows who every cousin
 * married or whether a couple has children, but the people closest to them do. Pure, so it can be tested.
 * Only adults are asked about (born 28+ / 40+ years ago), and never anyone who has said they're single or widowed.
 */
export type GapKind = 'spouse' | 'children';
export interface Gap { kind: GapKind; id: string; other?: string }

export function gapsNear(f: Family, me: string, opts: { year: number; single: (id: string) => boolean; limit?: number }): Gap[] {
  const order = [...closeRelatives(f, me), ...[...f.blood].filter((x) => x !== me)];
  const seen = new Set<string>(); const out: Gap[] = [];
  const pairs = new Set<string>();
  for (const id of order) {
    if (seen.has(id)) continue; seen.add(id);
    const p = f.byId.get(id);
    if (!p || !p.is_living || !p.birth_year || !f.blood.has(id)) continue;
    const age = opts.year - p.birth_year;
    const sps = f.spouses.get(id) || [];
    if (!sps.length && age >= 28 && !opts.single(id)) out.push({ kind: 'spouse', id });
    for (const s of sps) {
      const key = id < s ? `${id}|${s}` : `${s}|${id}`;
      if (pairs.has(key)) continue; pairs.add(key);
      const kids = (f.children.get(id) || []).filter((k) => (f.parents.get(k) || []).includes(s));
      if (!kids.length && age >= 40 && f.coupleKind.get(key) !== 'engaged') out.push({ kind: 'children', id, other: s });
    }
    if (out.length >= (opts.limit ?? 50)) break;
  }
  return out;
}

export const gapKey = (g: Gap) => `${g.kind}:${g.id}${g.other ? ':' + g.other : ''}`;
