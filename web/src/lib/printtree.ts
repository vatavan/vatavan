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

/** a print shop's bigger sheets (only for the print-shop file) */
export const SHOP_PAPER: Record<string, { w: number; h: number; label: string }> = { ...PAPER, A0: { w: 1189, h: 841, label: 'A0' } };

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The Lifetime plan's print-shop file (0081): one vector SVG at the exact paper size in millimetres with 3 mm bleed on
 * every side, a woven-style double border, the family's name as a heading and the chart scaled to fill the sheet. Any
 * print shop can open, scale and print it for a wedding or a 60th birthday. Same people and wording as the printed chart.
 */
export function printShopSvg(layout: PLayout, o: { family: string; title: string; paper: string; footer: string; accent?: string }): string {
  const BLEED = 3;
  const p = SHOP_PAPER[o.paper] || SHOP_PAPER.A1;
  const portrait = layout.height > layout.width;
  const W = (portrait ? p.h : p.w) + BLEED * 2, H = (portrait ? p.w : p.h) + BLEED * 2;
  const accent = o.accent || '#b2401c';
  const m = BLEED + Math.max(12, p.h * 0.03);            // inside the trim, a margin that grows with the sheet
  const head = Math.max(18, p.h * 0.07);                  // heading band
  const foot = Math.max(8, p.h * 0.02);
  const area = { x: m, y: m + head, w: W - m * 2, h: H - m * 2 - head - foot };
  const s = Math.min(area.w / layout.width, area.h / layout.height);
  const cw = layout.width * s, ch = layout.height * s;
  const cx = area.x + (area.w - cw) / 2, cy = area.y + (area.h - ch) / 2;
  const big = head * 0.42, small = head * 0.2;
  const edges = layout.edges.map((e) => `<path d="${esc(e.path)}"/>`).join('');
  const nodes = layout.nodes.map((n) => `<g><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="7" fill="#fff" stroke="${n.depth === 1 ? accent : '#b8b8be'}" stroke-width="${n.depth === 1 ? 1.6 : 1}"/>${
    n.lines.map((l, i) => `<text x="${n.x + n.w / 2}" y="${n.y + 21 + i * 15}" text-anchor="middle" font-size="${l.bold ? 12.5 : 11}" font-weight="${l.bold ? 600 : 400}" fill="${l.quiet ? '#6e6e73' : '#1d1d1f'}">${esc(l.text)}</text>`).join('')}</g>`).join('');
  const f = (x: number) => +x.toFixed(2);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}" font-family="'Noto Sans', 'Noto Sans Tamil', 'Segoe UI', Roboto, Arial, sans-serif">
<title>${esc(o.family)} · ${esc(o.title)} (${o.paper}, ${portrait ? 'portrait' : 'landscape'}, 3 mm bleed)</title>
<rect width="${f(W)}" height="${f(H)}" fill="#fbf6ec"/>
<rect x="${f(BLEED + 5)}" y="${f(BLEED + 5)}" width="${f(W - BLEED * 2 - 10)}" height="${f(H - BLEED * 2 - 10)}" fill="none" stroke="${accent}" stroke-width="${f(Math.max(1, p.h * 0.0025))}"/>
<rect x="${f(BLEED + 7.5)}" y="${f(BLEED + 7.5)}" width="${f(W - BLEED * 2 - 15)}" height="${f(H - BLEED * 2 - 15)}" fill="none" stroke="#d99a2b" stroke-width="${f(Math.max(0.4, p.h * 0.001))}" stroke-dasharray="${f(p.h * 0.006)} ${f(p.h * 0.003)}"/>
<text x="${f(W / 2)}" y="${f(m + big)}" text-anchor="middle" font-size="${f(big)}" font-weight="600" fill="#1d1d1f">${esc(o.family)}</text>
<text x="${f(W / 2)}" y="${f(m + big + small * 1.9)}" text-anchor="middle" font-size="${f(small)}" fill="${accent}" letter-spacing="${f(small * 0.08)}">${esc(o.title.toUpperCase())}</text>
<svg x="${f(cx)}" y="${f(cy)}" width="${f(cw)}" height="${f(ch)}" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="xMidYMid meet">
<g fill="none" stroke="#b8b8be" stroke-width="1.2">${edges}</g>${nodes}
</svg>
<text x="${f(W / 2)}" y="${f(H - m + foot * 0.2)}" text-anchor="middle" font-size="${f(foot * 0.45)}" fill="#6e6e73">${esc(o.footer)}</text>
</svg>
`;
}
