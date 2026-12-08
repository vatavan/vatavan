// The family words for each tradition, read at build time from the review sheets (docs/review/*.csv),
// which web/src/lib/community/review.ts writes from the community packs (web's review.test.ts fails when they're stale).
// So the public "relationship names" pages show exactly the words the family sites use. Node only (build and tests).
import { readFileSync, readdirSync } from 'node:fs';

/** A small CSV reader: quotes, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** The relationship rows of one sheet (the part before the menus), and the two labels for the family line and deity. */
export function readSheet(text) {
  const rows = parseCsv(text).slice(1);
  const words = [];
  let gotra = '', deity = '';
  let inWords = true;
  for (const r of rows) {
    if (!r.some((c) => c.trim())) { inWords = false; continue; }
    if (inWords && /^\d+$/.test(r[0])) {
      words.push({ relationship: r[1].trim(), speaker: r[2].trim(), roman: (r[3] || '').trim(), native: (r[4] || '').trim() });
    } else if (/family line is called/.test(r[1] || '')) gotra = (r[4] || '').trim();
    else if (/family deity is called/.test(r[1] || '')) deity = (r[4] || '').trim();
  }
  return { words, gotra, deity };
}

/** name, native name, language code and draft flag of every pack, from packs.ts (a test checks every sheet is matched) */
export function readPacks(source) {
  const packs = {};
  // each pack starts with `id: '…', name: '…', native: '…', lang: '…'`, on one line or the line after `key: {`
  const re = /id: '(\w+)', name: '([^']+)', native: '([^']*)', lang: '([^']+)'/g;
  const found = [...source.matchAll(re)];
  found.forEach((m, k) => {
    const body = source.slice(m.index, k + 1 < found.length ? found[k + 1].index : m.index + 2000);
    packs[m[1]] = { id: m[1], name: m[2], native: m[3], lang: m[4], draft: /draft: true/.test(body) };
  });
  return packs;
}

/** a page is published only when the words are mostly there: drafts with many gaps would be thin, and not much use */
export const MIN_COVERAGE = 0.75;

export function loadTraditions(root = new URL('../../../', import.meta.url)) {
  const packs = readPacks(readFileSync(new URL('web/src/lib/community/packs.ts', root), 'utf8'));
  const dir = new URL('docs/review/', root);
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.csv')).sort()) {
    const id = f.replace(/\.csv$/, '');
    const pack = packs[id];
    if (!pack) throw new Error(`docs/review/${f} has no pack in packs.ts`);
    const sheet = readSheet(readFileSync(new URL(f, dir), 'utf8'));
    const filled = sheet.words.filter((w) => w.roman).length;
    const coverage = sheet.words.length ? filled / sheet.words.length : 0;
    out.push({ ...pack, ...sheet, slug: id.replace(/_/g, '-'), coverage, published: coverage >= MIN_COVERAGE });
  }
  return out;
}
