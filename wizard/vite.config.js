import { defineConfig } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { PLANS, ORDER, FREE_FEATURES, PAID_FEATURES } from './src/plans.js';
import { FAQ_ITEMS } from './src/faq.js';
import { compareHtml } from './src/compare.js';
import { mkdirSync } from 'node:fs';
import { guides, render, sitemap } from './src/seo/guides.mjs';
import { INSTAGRAM } from './src/seo/links.js';

// The template, the sample family and the one-paste database setup are served from the wizard itself,
// so the page never needs to fetch anything from another site (its CSP forbids it).
const FILES = {
  'family-tree-template.xlsx': '../templates/family-tree-template.xlsx',
  'sample-family.xlsx': '../templates/sample-family.xlsx',
  'setup.sql': '../supabase/setup.sql',
  // border samples for the front page, drawn by the family site (web/public/email)
  ...Object.fromEntries(['phulkari', 'bandhani', 'paithani', 'laal-paar', 'saree-red', 'sambalpuri', 'mekhela', 'kasavu', 'kunbi', 'kani', 'ajrak', 'gamosa']
    .map((id) => [`borders/${id}.png`, `../web/public/email/${id}.png`])),
};

export default defineConfig({
  base: '/',
  server: { fs: { allow: ['..'] } },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  plugins: [{
    name: 'vatavan-files',
    generateBundle() {
      for (const [fileName, path] of Object.entries(FILES))
        this.emitFile({ type: 'asset', fileName: `files/${fileName}`, source: readFileSync(new URL(path, import.meta.url)) });
    },
    // privacy.html and terms.html: the same app with its own title, description and address, so search engines and
    // Google's sign-in review find real pages; 404.html: GitHub Pages serves it for any unknown address
    writeBundle(opts) {
      const out = opts.dir || 'dist';
      const html = readFileSync(`${out}/index.html`, 'utf8');
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const price = (id) => `${PLANS[id].name} ${PLANS[id].price}${PLANS[id].per ? ' ' + PLANS[id].per : ''}`;
      // Plain HTML of each page inside #app, for search engines, link previews and anyone without JavaScript.
      // The app replaces it as soon as it starts (main.js); it only shows if the app hasn't started after a second.
      const nav = '<p><a href="/">Home</a> · <a href="/guides">Guides</a> · <a href="/pricing">Pricing</a> · <a href="/about">About</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/refunds">Refunds</a></p>';
      const plansHtml = ORDER.map((id) => `<h3>${esc(price(id))}</h3><p>${esc(PLANS[id].blurb)}</p>`).join('')
        + `<h3>Free includes</h3><ul>${FREE_FEATURES.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`
        + `<h3>Family and Lifetime add</h3><ul>${PAID_FEATURES.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
      const faqHtml = `<h2>Questions</h2>${FAQ_ITEMS.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}`;
      const STATIC = {
        '/': `<h1>One banyan for every generation.</h1><p>Vatavan builds and hosts a private website for your family: your family tree across generations, each person’s records, a family calendar of birthdays, anniversaries and the festivals you keep, reminders by email, and a private place for photographs and stories. Only the relatives you invite, or approve when they ask, can get in.</p><p>For every Indian family: 28 traditions with their own family words and festivals, from Hindi and Tamil to Khasi and Goan Catholic. Ready in a minute, nothing to install.</p><p><a href="/#signup">Set up your family, free</a></p><p>Guides: <a href="/family-tree-maker">family tree maker for Indian families</a> · <a href="/private-family-website">private family website</a> · <a href="/family-tree-template">free family tree template (Excel)</a> · <a href="/relationship-names/">relationship names in Indian languages</a> · <a href="/festival-calendar">festival calendar</a>.</p><h2>See inside</h2><p>A made-up family’s website: the family tree, how two people are related, the calendar and each relative’s page.</p><p><img src="/brand/inside/tree.webp" alt="The family tree of a made-up family" width="800" height="500"></p><h2>Pricing</h2>${plansHtml}${faqHtml}`,
        '/pricing.html': `<h1>Pricing.</h1><p>Every plan is for as many relatives as you have. Payments aren’t refundable once made.</p>${plansHtml}<h2>Compare the plans</h2>${compareHtml()}`,
        '/about.html': '<h1>About Vatavan.</h1><p>Vatavan is subscription software (software as a service) that builds and hosts a private website for one family: its family tree, records, calendar and reminders, at an address like sharma.vatavan.com. Families sign up, add their family from a spreadsheet and invite their relatives. Vatavan is run from India; each family owns what it puts on its website.</p>',
        '/contact.html': '<h1>Contact us.</h1><p>Questions, help and billing: <a href="mailto:hello@vatavan.com">hello@vatavan.com</a>. Privacy requests: <a href="mailto:privacy@vatavan.com">privacy@vatavan.com</a>. Security: <a href="mailto:security@vatavan.com">security@vatavan.com</a>. We usually reply within one working day.</p><p>Instagram: <a href="' + INSTAGRAM.href + '" rel="me noopener">' + INSTAGRAM.handle + '</a></p>',
        '/privacy.html': '<h1>Privacy.</h1><p>What Vatavan keeps about you and your family, why, for how long, where it is stored, and what you can ask us to do. We never sell data, show ads or look at your family’s details. Write to <a href="mailto:privacy@vatavan.com">privacy@vatavan.com</a>.</p>',
        '/terms.html': '<h1>Terms of service.</h1><p>The agreement between Vatavan and the person who sets up a website for their family: the plans (Free, Family yearly, Lifetime once), cancellation, the permanent web address, what you agree to, your family’s content, and leaving.</p>',
        '/refunds.html': '<h1>Cancellation and refunds.</h1><p>Vatavan is free to start. Stop renewing at any time; the website goes back to Free and nothing is deleted. Payments are non-refundable once made, except a mistaken or duplicate charge. Your web address is permanent.</p>',
      };
      const ORG = { '@type': 'Organization', '@id': 'https://vatavan.com/#org', name: 'Vatavan', url: 'https://vatavan.com/', logo: 'https://vatavan.com/brand/icon-512.png', email: 'hello@vatavan.com', areaServed: 'IN', sameAs: [INSTAGRAM.href] };
      const LD = {
        '/': [ORG, { '@type': 'WebSite', '@id': 'https://vatavan.com/#site', url: 'https://vatavan.com/', name: 'Vatavan', inLanguage: 'en-IN', publisher: { '@id': 'https://vatavan.com/#org' } },
          { '@type': 'SoftwareApplication', name: 'Vatavan', applicationCategory: 'LifestyleApplication', operatingSystem: 'Web, Android, iOS', url: 'https://vatavan.com/',
            description: 'A private family website: family tree, records, calendar, festivals and reminders, with family words for 28 Indian traditions.',
            screenshot: ['home', 'tree', 'related', 'cal', 'profile', 'build'].map((n) => `https://vatavan.com/brand/inside/${n}.webp`), publisher: { '@id': 'https://vatavan.com/#org' },
            offers: ORDER.map((id) => ({ '@type': 'Offer', name: PLANS[id].name, price: PLANS[id].price.replace(/[^\d]/g, '') || '0', priceCurrency: 'INR', url: 'https://vatavan.com/pricing.html' })) },
          { '@type': 'VideoObject', name: 'Vatavan: a private website for your family', description: 'The family tree built by tapping, relationships in your family’s own words, 28 traditions with their family words, festivals for every faith, birthdays by each person’s own calendar, per-person privacy, family notes, events, help for elders and a printable tree, shown with a made-up family.',
            thumbnailUrl: 'https://vatavan.com/brand/inside/film-poster.webp', contentUrl: 'https://vatavan.com/brand/inside/film-v4.mp4', uploadDate: '2026-12-10T00:00:00+05:30', duration: 'PT1M41S' },
          { '@type': 'FAQPage', mainEntity: FAQ_ITEMS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }],
      };
      const fill = (src, path) => {
        let t = src.replace('<div id="app"></div>', `<div id="app"><div class="pre">${STATIC[path] || ''}${nav}</div></div>`);
        // inline JSON-LD is data, not script, so the CSP (script-src 'self') leaves it alone
        if (LD[path]) t = t.replace('</head>', `  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': LD[path] }).replace(/</g, '\\u003c')}</script>\n</head>`);
        return t;
      };
      writeFileSync(`${out}/index.html`, fill(html, '/'));
      const page = (file, title, desc, path) => writeFileSync(`${out}/${file}`, fill(html, path)
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(desc)}`)
        .replace(/(<meta property="og:title" content=")[^"]*/, `$1${title}`)
        .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${title}`)
        .replace(/(<meta property="og:url" content=")[^"]*/, `$1https://vatavan.com${path.replace(/\.html$/, '')}`)
        .replace(/(<link rel="canonical" href=")[^"]*/, `$1https://vatavan.com${path.replace(/\.html$/, '')}`));
      page('privacy.html', 'Privacy · Vatavan', 'What Vatavan keeps about you and your family, why, for how long, and what you can ask us to do.', '/privacy.html');
      page('about.html', 'About · Vatavan', 'Vatavan is subscription software that builds and hosts a private website for one family: family tree, records, calendar and reminders.', '/about.html');
      page('contact.html', 'Contact · Vatavan', 'How to reach Vatavan: help, billing, privacy and security.', '/contact.html');
      page('pricing.html', 'Pricing · Vatavan', `Vatavan plans: ${ORDER.map(price).join(', ')}. For as many relatives as you have.`, '/pricing.html');
      page('refunds.html', 'Cancellation and refunds · Vatavan', 'How to cancel a Vatavan plan. Payments are non-refundable; your web address is permanent.', '/refunds.html');
      page('terms.html', 'Terms · Vatavan', 'The terms for Vatavan, subscription software that builds and hosts a private website for your family.', '/terms.html');
      // the guides: plain pages for people searching for what Vatavan does, and the sitemap listing everything
      const all = guides();
      for (const g of all) {
        mkdirSync(`${out}/${g.file}`.replace(/\/[^/]+$/, ''), { recursive: true });
        writeFileSync(`${out}/${g.file}`, render(g));
      }
      writeFileSync(`${out}/sitemap.xml`, sitemap(all));
      writeFileSync(`${out}/404.html`, html.replace(/<title>[^<]*<\/title>/, '<title>Page not found · Vatavan</title>')
        .replace('<meta name="viewport"', '<meta name="robots" content="noindex">\n  <meta name="viewport"'));
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/files\/([\w./-]+)$/.exec(req.url || '');
        if (!m || !FILES[m[1]]) return next();
        res.end(readFileSync(new URL(FILES[m[1]], import.meta.url)));
      });
    },
  }],
});
