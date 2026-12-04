import type { Family } from './family';

/**
 * Layout for the printable family tree: a descendants chart drawn left to right, one column per generation, each
 * box a person of the line with their husband or wife under them. A big Indian family is wide and shallow (dozens of
 * grandchildren), so generations as columns and people as rows keeps names readable on one sheet.
 * Leaves stack top to bottom; a parent sits level with the middle of their children.
 * Pure geometry (no React), so it can be tested and drawn as SVG on screen and on paper alike.
 */
export interface Line { text: string; bold?: boolean; quiet?: boolean }
export interface PNode { id: string; x: number; y: number; w: number; h: number; depth: number; lines: Line[] }
export interface PEdge { from: string; to: string; path: string }
export interface PLayout { nodes: PNode[]; edges: PEdge[]; width: number; height: number; people: number }

export const BOX_W = 176, GAP_X = 36, GAP_Y = 8, LINE_H = 15, PAD_Y = 8, MARGIN = 16;

export function boxHeight(lines: Line[]) { return PAD_Y * 2 + lines.length * LINE_H; }

/** the people in the chart, top down: start, then each person's children in birth order, to maxDepth generations */
export function chartPeople(f: Family, start: string, maxDepth: number): { id: string; depth: number; parent: string | null }[] {
  const out: { id: string; depth: number; parent: string | null }[] = [];
  const seen = new Set<string>();
  (function walk(id: string, depth: number, parent: string | null) {
    if (seen.has(id) || depth > maxDepth) return;
    seen.add(id); out.push({ id, depth, parent });
    for (const k of f.kids.get(id) || []) walk(k, depth + 1, id);
  })(start, 1, null);
  return out;
}

export function layoutTree(f: Family, start: string, maxDepth: number, label: (id: string) => Line[]): PLayout {
  const people = chartPeople(f, start, maxDepth);
  if (!people.length) return { nodes: [], edges: [], width: 0, height: 0, people: 0 };
  const kidsOf = new Map<string, string[]>();
  for (const p of people) if (p.parent) kidsOf.set(p.parent, [...(kidsOf.get(p.parent) || []), p.id]);
  const lines = new Map(people.map((p) => [p.id, label(p.id)]));
  const depthOf = new Map(people.map((p) => [p.id, p.depth]));
  const colX = (d: number) => MARGIN + (d - 1) * (BOX_W + GAP_X);

  // y: leaves top to bottom, each as tall as its box; a parent centred on its first and last child.
  // A parent taller than its children's block pushes the next block down, so nothing overlaps.
  const cy = new Map<string, number>();
  const bottom = new Map<number, number>();   // lowest edge used so far in each column
  let cursor = MARGIN;
  (function place(id: string) {
    const d = depthOf.get(id)!, h = boxHeight(lines.get(id)!);
    const ks = kidsOf.get(id) || [];
    if (!ks.length) {
      const top = Math.max(cursor, bottom.get(d) ?? MARGIN);
      cy.set(id, top + h / 2); cursor = top + h + GAP_Y; bottom.set(d, cursor); return;
    }
    ks.forEach(place);
    let c = (cy.get(ks[0])! + cy.get(ks[ks.length - 1])!) / 2;
    const minTop = bottom.get(d) ?? MARGIN;
    if (c - h / 2 < minTop) c = minTop + h / 2;
    cy.set(id, c); bottom.set(d, c + h / 2 + GAP_Y); cursor = Math.max(cursor, c + h / 2 + GAP_Y);
  })(start);

  const nodes: PNode[] = people.map((p) => {
    const ls = lines.get(p.id)!, h = boxHeight(ls);
    return { id: p.id, x: colX(p.depth), y: cy.get(p.id)! - h / 2, w: BOX_W, h, depth: p.depth, lines: ls };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: PEdge[] = [];
  for (const [parent, ks] of kidsOf) {
    const a = byId.get(parent)!;
    const ax = a.x + a.w, ay = a.y + a.h / 2, midX = ax + GAP_X / 2;
    for (const k of ks) {
      const b = byId.get(k)!;
      edges.push({ from: parent, to: k, path: `M${ax} ${ay}H${midX}V${b.y + b.h / 2}H${b.x}` });
    }
  }
  const maxD = Math.max(...people.map((p) => p.depth));
  const height = Math.max(...nodes.map((n) => n.y + n.h)) + MARGIN;
  return { nodes, edges, width: colX(maxD) + BOX_W + MARGIN, height, people: people.length };
}

/** break a name over two lines when it won't fit the box (about 22 characters at 12.5 px bold); a very long single word
 *  continues on the second line with a hyphen; only a name too long for two lines ends in "…" */
export function wrapName(name: string, max = 22): string[] {
  if (name.length <= max) return [name];
  const words = name.split(' ');
  let first = '';
  while (words.length && (first + ' ' + words[0]).trim().length <= max) first = (first + ' ' + words.shift()).trim();
  if (!first) { const w = words.shift()!; first = w.slice(0, max - 1) + '-'; words.unshift(w.slice(max - 1)); }
  const rest = words.join(' ');
  return rest ? [first, rest.length > max ? rest.slice(0, max - 1) + '…' : rest] : [first];
}

/** paper sizes in millimetres (long side × short side); the chart picks portrait or landscape to fit its shape */
export const PAPER: Record<string, { w: number; h: number; label: string }> = {
  A4: { w: 297, h: 210, label: 'A4' }, A3: { w: 420, h: 297, label: 'A3' }, A2: { w: 594, h: 420, label: 'A2' }, A1: { w: 841, h: 594, label: 'A1' },
};

/** the sheet for a chart: portrait when the chart is taller than wide */
export function sheet(paper: string, width: number, height: number): { w: number; h: number; portrait: boolean } {
  const p = PAPER[paper];
  return height > width ? { w: p.h, h: p.w, portrait: true } : { w: p.w, h: p.h, portrait: false };
}

/** millimetres per chart unit on that sheet (10 mm margins, 16 mm for the heading) */
export function scaleOn(paper: string, width: number, height: number): number {
  const s = sheet(paper, width, height);
  return Math.min((s.w - 20) / width, (s.h - 20 - 16) / height);
}

/** printed size of a name in mm on that paper (12.5 units tall in the chart) */
export const nameMm = (paper: string, width: number, height: number) => 12.5 * scaleOn(paper, width, height);

/** the smallest paper on which names stay readable (at least 2.2 mm tall, about 6 pt), or null when even A1 is too small */
export function suggestPaper(width: number, height: number): string | null {
  for (const k of ['A4', 'A3', 'A2', 'A1']) if (nameMm(k, width, height) >= 2.2) return k;
  return null;
}
