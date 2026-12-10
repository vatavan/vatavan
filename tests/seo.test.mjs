// The guides on vatavan.com (wizard/src/seo): every page well formed, listed in the sitemap, linked only to real
// pages, and honest (drafts marked, nothing promising pages in other languages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guides, render, sitemap, APP_PAGES, esc } from '../wizard/src/seo/guides.mjs';
import { loadTraditions, parseCsv, readSheet, MIN_COVERAGE } from '../wizard/src/seo/kinwords.mjs';
import { GUIDE_LINKS, INSTAGRAM } from '../wizard/src/seo/links.js';

const pages = guides();
const paths = new Set(pages.map((p) => p.path));

test('every guide has a unique address, title and description of a sensible length', () => {
  assert.equal(paths.size, pages.length);
  assert.equal(new Set(pages.map((p) => p.title)).size, pages.length);
  for (const p of pages) {
    assert.ok(p.title.length <= 80, `${p.path}: title is ${p.title.length} characters`);
    assert.ok(p.desc.length >= 70 && p.desc.length <= 175, `${p.path}: description is ${p.desc.length} characters`);
    assert.ok(!/\.html$/.test(p.path), `${p.path}: addresses have no .html (Cloudflare Pages redirects those)`);
    assert.ok(p.file.endsWith('.html'));
  }
});

test('pages render with canonical, one h1, JSON-LD and the stylesheet, and no script of their own', () => {
  for (const p of pages) {
    const html = render(p);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://vatavan.com${p.path.replace(/[/]/g, '\\/')}">`));
    assert.equal(html.match(/<h1>/g).length, 1, p.path);
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1]);
    assert.ok(ld['@graph'].some((n) => n['@type'] === 'BreadcrumbList'));
    assert.ok(!/<script(?! type="application\/ld\+json")/.test(html), `${p.path} loads a script`);
    assert.ok(!/noindex/.test(html), `${p.path} must be indexable`);
  }
});

test('the sitemap lists the site pages and every guide, without .html', () => {
  const xml = sitemap(pages);
  for (const [path] of APP_PAGES) assert.ok(xml.includes(`<loc>https://vatavan.com${path}</loc>`), path);
  for (const p of pages) assert.ok(xml.includes(`<loc>https://vatavan.com${p.path}</loc>`), p.path);
  assert.ok(!/\.html<\/loc>/.test(xml));
});

test('every link on the guides, and in the footers, opens a real page', () => {
  const ok = new Set([...paths, ...APP_PAGES.map(([p]) => p), '/#signup', '/files/family-tree-template.xlsx', '/files/sample-family.xlsx', INSTAGRAM.href]);
  for (const l of GUIDE_LINKS) assert.ok(ok.has(l.href), `footer link ${l.href}`);
  for (const p of pages) {
    for (const [, href] of render(p).matchAll(/href="([^"]+)"/g)) {
      if (/^(mailto:|https:\/\/vatavan\.com)/.test(href) || /^\/(brand|guides\.css|favicon)/.test(href)) continue;
      assert.ok(ok.has(href), `${p.path} links to ${href}`);
    }
  }
});

test('honest wording: no translated pages, no GitHub links, paid features marked', () => {
  for (const p of pages) {
    const html = render(p);
    assert.ok(!/pages in (hindi|tamil)|translated pages|website in your language/i.test(html), p.path);
    assert.ok(!/github/i.test(html), `${p.path}: no GitHub links on the site`);
    if (/download a print-ready chart|GEDCOM/.test(html)) assert.match(html, /Family and Lifetime/, `${p.path}: downloads are paid`);
    if (/private letters|events with replies/i.test(html)) assert.match(html, /Family and Lifetime/, `${p.path}: letters and events are paid`);
  }
});

test('relationship pages: one for each tradition whose words are mostly there, drafts say so', () => {
  const all = loadTraditions();
  assert.ok(all.length >= 25, 'every review sheet matched to a pack');
  for (const t of all) {
    const page = pages.find((p) => p.path === `/relationship-names/${t.slug}`);
    assert.equal(!!page, t.coverage >= MIN_COVERAGE, `${t.id}: ${Math.round(t.coverage * 100)}% filled`);
    if (!page) continue;
    if (t.draft) assert.match(page.body, /first draft/);
    for (const w of t.words.filter((x) => x.roman)) assert.ok(page.body.includes(esc(w.roman)), `${t.id}: ${w.relationship}`);
  }
  assert.ok(pages.some((p) => p.path === '/relationship-names/hindi'));
  assert.ok(pages.some((p) => p.path === '/relationship-names/tamil'));
});

test('the review sheet reader handles quotes and stops at the menus', () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e"""\n1,2,3'), [['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  const s = readSheet('Row,Relationship,Who,Word,Script\n1,Father,anyone,Papa,पापा\n2,Aunt,anyone,,\n\n,Menus\n94,What the family line is called (gotra),,,Gotra\n97,Menu,,Home,होम\n');
  assert.deepEqual(s.words.map((w) => w.roman), ['Papa', '']);
  assert.equal(s.gotra, 'Gotra');
});
