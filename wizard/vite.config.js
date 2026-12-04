import { defineConfig } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';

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
      const page = (file, title, desc, path) => writeFileSync(`${out}/${file}`, html
        .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
        .replace(/(<meta name="description" content=")[^"]*/, `$1${desc}`)
        .replace(/(<meta property="og:title" content=")[^"]*/, `$1${title}`)
        .replace(/(<meta property="og:url" content=")[^"]*/, `$1https://vatavan.com${path}`)
        .replace(/(<link rel="canonical" href=")[^"]*/, `$1https://vatavan.com${path}`));
      page('privacy.html', 'Privacy · Vatavan', 'What Vatavan keeps about you and your family, why, for how long, and what you can ask us to do.', '/privacy.html');
      page('about.html', 'About · Vatavan', 'Vatavan is subscription software that builds and hosts a private website for one family: family tree, records, calendar and reminders.', '/about.html');
      page('contact.html', 'Contact · Vatavan', 'How to reach Vatavan: help, billing, privacy and security.', '/contact.html');
      page('pricing.html', 'Pricing · Vatavan', 'Vatavan plans: Free, Family ₹999 a year, Lifetime ₹9,999 once. Every feature in every plan.', '/pricing.html');
      page('refunds.html', 'Cancellation and refunds · Vatavan', 'How to cancel a Vatavan plan. Payments are non-refundable; your web address is permanent.', '/refunds.html');
      page('terms.html', 'Terms · Vatavan', 'The terms for Vatavan, subscription software that builds and hosts a private website for your family.', '/terms.html');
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
