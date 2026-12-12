// Setup wizard. Runs entirely in the browser: the page's CSP refuses connections to any other site,
// the family sheet is read in memory and never stored, and only the settings and ticks are kept
// (in this browser's localStorage) so a refresh doesn't lose them.
import { GUIDE_LINKS, INSTAGRAM } from './seo/links.js';
import { profileMenu } from './profile.js';
import { billingPage, checkoutPage } from './billing.js';
import { rowsToRecords } from '../../scripts/lib/sheet.mjs';
import { toSQL } from '../../scripts/lib/sql.mjs';
import { checkConfig, applyToWrangler, COMMUNITIES } from '../../scripts/lib/config.mjs';
import wranglerToml from '../../reminders/wrangler.toml?raw';
import { readSheetFile } from './read.js';
import { buildPreview, fullName } from './tree.js';
import { accountSteps, oneClickSteps } from './steps.js';
import { picture } from './pictures.js';
import { h, download, copy, logo } from './ui.js';
import { signedUp, me, step, view, retryPending, myFamily, signedIn, signOut, familyStatus } from './api.js';
import { startPage } from './start.js';
import { readyPage } from './progress.js';
import { accountPage } from './account.js';
import { stopPage } from './stop.js';
import { landingPage, leaveLanding } from './landing.js';
import { signupPage, privacyPage, termsPage, SIGNIN_ERRORS } from './signup.js';
import { adminPage } from './admin.js';
import { aboutPage, contactPage, pricingPage, refundsPage } from './pages.js';

// Never run inside another site's frame (GitHub Pages can't send frame headers): hide and break out.
if (window.top !== window.self) { document.documentElement.style.display = 'none'; try { window.top.location = window.self.location.href; } catch { /* cross-origin: stay hidden */ } }

// ---- saved state (settings and ticks only; never the family sheet) ---------------------------------------
const KEY = 'vatavan-wizard';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const saved = load();
const state = {
  s: Object.assign({ level: 'domain', community: 'hindi', mode: 'oneclick' }, saved.s || {}),   // settings form
  done: saved.done || {},                                                       // ticked account steps
  sheet: null,                                                                  // { name, rec, preview } — memory only
  adminEmail: '', adminPerson: '',
};
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ s: state.s, done: state.done })); } catch { /* private mode: fine */ } };

const LABELS = { hindi: 'Hindi', punjabi: 'Punjabi', bengali: 'Bengali', marathi: 'Marathi', gujarati: 'Gujarati', urdu: 'Urdu', tamil: 'Tamil', tamil_iyer: 'Tamil (Iyer, Iyengar)', telugu: 'Telugu', kannada: 'Kannada', malayalam: 'Malayalam', odia: 'Odia (first draft)', assamese: 'Assamese (first draft)', konkani: 'Konkani (first draft)', sindhi: 'Sindhi (first draft)', kashmiri: 'Kashmiri (first draft)', parsi: 'Parsi (first draft)', goan_catholic: 'Goan Catholic (first draft)', syrian_christian: 'Syrian Christian, Kerala (first draft)', nepali: 'Nepali', manipuri: 'Manipuri (Meitei)', khasi: 'Khasi', mizo: 'Mizo', tulu: 'Tulu', kodava: 'Kodava', anglo_indian: 'Anglo-Indian', bohra: 'Bohra', khoja: 'Khoja', english: 'English only' };

/** The settings form → site.config.json */
function config() {
  const s = state.s, free = s.level === 'free';
  const domain = (s.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const pages = (s.pagesName || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  const worker = (s.workerUrl || '').trim().replace(/\/$/, '');
  return {
    _help: 'Your family\'s settings. The setup guide (docs/SETUP.md) tells you what to put in each line. Nothing here is secret. Made with the setup wizard.',
    familyName: (s.familyName || '').trim() || 'Our Family',
    appName: (s.appName || s.familyName || '').trim().slice(0, 30) || 'Our Family',
    familyStoryHint: (s.familyStoryHint || '').trim() || 'Our family began with…',
    siteUrl: free ? (pages ? `https://${pages}.pages.dev` : '') : (domain ? `https://${domain}` : ''),
    apiUrl: free ? (worker ? (/^https?:\/\//.test(worker) ? worker : `https://${worker}`) : '') : (domain ? `https://api.${domain}` : ''),
    otherSiteUrls: [],
    emailFrom: free ? '' : (domain ? `family@${domain}` : ''),
    privacyEmail: free ? (s.privacyEmail || '').trim() : (domain ? `privacy@${domain}` : ''),
    admin: { name: (s.adminName || '').trim(), shortName: (s.adminShort || s.adminName || '').trim(), phone: (s.adminPhone || '').trim(), whatsapp: (s.adminWhatsapp || s.adminPhone || '').trim() },
    supabaseProjectUrl: (s.supabaseUrl || '').trim().replace(/\/$/, ''),
    supabasePublishableKey: (s.publishableKey || '').trim(),
    googleClientId: (s.googleClientId || '').trim(),
    vapidPublicKey: (s.vapidPublicKey || '').trim(),
    community: s.community || 'hindi',
    emailSignIn: !free,
  };
}

// ---- pages -----------------------------------------------------------------------------------------------
const PAGES = [
  { id: 'sheet', n: 1, title: 'Family sheet' },
  { id: 'settings', n: 2, title: 'Settings' },
  { id: 'database', n: 3, title: 'Database' },
  { id: 'accounts', n: 4, title: 'Accounts' },
];
const WIZARD = PAGES.map((p) => p.id);
const OTHER = { signup: 'Sign up', start: 'Your family’s website', ready: 'On its way', account: 'Your family websites', privacy: 'Privacy', terms: 'Terms', about: 'About', contact: 'Contact', pricing: 'Pricing', refunds: 'Cancellation and refunds', admin: 'Admin numbers', billing: 'Your plan', checkout: 'Checkout', support: 'Support Vatavan', notfound: 'Page not found', 'stop-reminders': 'Stop reminders' };
const ANCHORS = ['how'];   // places on the front page
export const nextPage = () => (myFamily() ? 'account' : 'start');
// Real addresses for the pages search engines and Google's sign-in review should find; everything else lives after #.
// GitHub Pages serves 404.html (this same app) for any other address, which then shows "page not found".
const PATHS = { '/': '', '/index.html': '', '/privacy.html': 'privacy', '/privacy': 'privacy', '/terms.html': 'terms', '/terms': 'terms',
  '/about.html': 'about', '/about': 'about', '/contact.html': 'contact', '/contact': 'contact', '/pricing.html': 'pricing', '/pricing': 'pricing', '/refunds.html': 'refunds', '/refunds': 'refunds' };
const atRoot = () => PATHS[location.pathname] === '';
const current = () => {
  const id = location.hash.replace(/^#\/?/, '').replace(/^billing\?.*$/, 'billing').replace(/^checkout\?.*$/, 'checkout').replace(/^stop-reminders\?.*$/, 'stop-reminders');
  if (WIZARD.includes(id) || OTHER[id]) return id;
  if (id && !ANCHORS.includes(id)) return 'notfound';
  return location.pathname in PATHS ? PATHS[location.pathname] : 'notfound';
};
let toast = '';
const go = (id, message = '') => {
  toast = message;
  if (!atRoot()) { if (message) try { sessionStorage.setItem('vatavan-toast', message); } catch { /* fine */ } location.href = '/' + (id ? '#' + id : ''); return; }
  if (current() === id) render(); else location.hash = id;
};
try { toast = sessionStorage.getItem('vatavan-toast') || ''; sessionStorage.removeItem('vatavan-toast'); } catch { /* fine */ }

// back from Google / Microsoft / Yahoo (api.vatavan.com/oauth): #signedin/<token>/<name> or #signup?e=<reason>
let signinNotice = '';
function arrive() {
  const m = location.hash.match(/^#signedin\/([0-9a-f-]{36})\/([A-Za-z0-9_-]*)$/);
  if (m) {
    let name = ''; try { name = new TextDecoder().decode(Uint8Array.from(atob(m[2].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch { /* fine */ }
    signedIn(m[1], name);
    history.replaceState(null, '', '#' + nextPage());
    toast = `Welcome${name ? ', ' + name.split(' ')[0] : ''}. You’re signed up.`;
    return;
  }
  const e = location.hash.match(/^#signup\?e=([a-z_]+)$/);
  if (e) { signinNotice = SIGNIN_ERRORS[e[1]] || 'Sign-in didn’t work. Please try again, or use your email below.'; history.replaceState(null, '', '#signup'); }
}

function render() {
  arrive();
  leaveLanding();
  const app = document.getElementById('app');
  let page = current();
  if ((WIZARD.includes(page) || ['start', 'ready', 'account', 'billing', 'support', 'checkout'].includes(page)) && !signedUp()) { history.replaceState(null, '', '#signup'); page = 'signup'; }   // sign up first
  view(page || 'home');
  const wizard = WIZARD.includes(page);
  const body = page === '' ? landingPage(go)
    : page === 'signup' ? signupPage(go, (community) => { if (community && !state.s.communitySet) { state.s.community = community; state.s.communitySet = true; save(); } }, signinNotice)
    : page === 'start' ? startPage(go)
    : page === 'ready' ? readyPage(go)
    : page === 'account' ? accountPage(go)
    : page === 'privacy' ? privacyPage(go)
    : page === 'terms' ? termsPage(go)
    : page === 'about' ? aboutPage(go)
    : page === 'contact' ? contactPage(go)
    : page === 'pricing' ? pricingPage(go)
    : page === 'refunds' ? refundsPage(go)
    : page === 'billing' ? billingPage(go)
    : page === 'support' ? billingPage(go, 'support')
    : page === 'checkout' ? checkoutPage(go)
    : page === 'admin' ? adminPage()
    : page === 'notfound' ? notFoundPage()
    : page === 'stop-reminders' ? stopPage()
    : { sheet: sheetPage, settings: settingsPage, database: databasePage, accounts: accountsPage }[page]();
  app.className = page === '' ? 'home' : 'inner';
  const home = page === '';
  app.replaceChildren(...[
    home ? null : h('header', { class: 'bar' },
      h('a', { href: '/', class: 'brandlink', 'aria-label': 'Vatavan home' }, logo(false, 'bar-logo')),
      h('nav', { class: 'barnav', 'aria-label': 'Site' },
        h('a', { href: '/pricing' }, 'Pricing'),
        h('a', { href: '/about' }, 'About'),
        ['', 'privacy', 'terms', 'notfound', 'about', 'contact', 'pricing', 'refunds'].includes(page) ? h('button', { class: 'btn small', onclick: () => go(signedUp() ? nextPage() : 'signup') }, signedUp() ? 'Continue' : 'Set up your family') : null,
        signedUp() ? profileMenu(go) : null)),
    wizard ? h('div', { class: 'wizhead' },
      h('h1', {}, 'Set up your family website.'),
      h('p', { class: 'lead' }, `Four steps${me()?.name ? ', ' + me().name.split(' ')[0] : ''}. Your family sheet is checked here, on this computer, and never sent anywhere.`),
      h('nav', { class: 'steps', 'aria-label': 'Steps' },
        PAGES.map((p) => h('a', { href: '#' + p.id, class: p.id === page ? 'on' : '', 'aria-current': p.id === page ? 'step' : null },
          h('span', { class: 'n' }, stepMark(p.id) ? '✓' : p.n), p.title)))) : null,
    toast ? h('p', { class: 'toast', role: 'status' }, toast) : null,
    home ? h('div', { class: 'homebox' }, body) : h('main', {}, body),   // the front page has its own <main>
    home ? null : h('footer', { class: 'cfoot' },
      h('div', { class: 'cfoot-in' },
        h('p', { class: 'cfoot-blurb' }, 'Vatavan builds and hosts a private website for every Indian family. Your family’s details are seen only by your family.'),
        h('div', { class: 'cfoot-cols' },
          h('div', {}, h('p', {}, 'Vatavan'), h('ul', {},
            h('li', {}, h('a', { href: '/about' }, 'About')), h('li', {}, h('a', { href: '/pricing' }, 'Pricing')), h('li', {}, h('a', { href: '/contact' }, 'Contact')),
            h('li', {}, h('a', { href: INSTAGRAM.href, rel: 'me noopener' }, INSTAGRAM.label)))),
          h('div', {}, h('p', {}, 'Guides'), h('ul', {}, ...GUIDE_LINKS.map((l) => h('li', {}, h('a', { href: l.href }, l.label))))),
          h('div', {}, h('p', {}, 'Policies'), h('ul', {},
            h('li', {}, h('a', { href: '/privacy' }, 'Privacy')), h('li', {}, h('a', { href: '/terms' }, 'Terms')),
            h('li', {}, h('a', { href: '/refunds' }, 'Cancellation and refunds')), h('li', {}, h('a', { href: 'mailto:security@vatavan.com' }, 'Report a security problem')))),
          h('div', {}, h('p', {}, 'India'), h('ul', {},
            h('li', {}, h('a', { href: 'mailto:hello@vatavan.com' }, 'hello@vatavan.com')),
            wizard ? h('li', {}, h('button', { class: 'link light', onclick: () => { if (confirm('Forget your settings and ticks on this computer?')) { localStorage.removeItem(KEY); location.reload(); } } }, 'Clear my settings on this computer')) : null)))),
      h('div', { class: 'cfoot-word', 'aria-hidden': 'true' }, 'Vatavan'),
      h('div', { class: 'cfoot-bottom' }, h('span', {}, `© ${new Date().getFullYear()} Vatavan`), h('a', { class: 'cfoot-ig', href: INSTAGRAM.href, rel: 'me noopener' }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: 'M7 2.5h10A4.5 4.5 0 0 1 21.5 7v10a4.5 4.5 0 0 1-4.5 4.5H7A4.5 4.5 0 0 1 2.5 17V7A4.5 4.5 0 0 1 7 2.5zM12 7.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4zM17.4 6.6h.01' })), `Follow ${INSTAGRAM.handle}`), h('span', {}, 'Made under a banyan in India.'))),
  ].filter(Boolean));
  toast = ''; signinNotice = '';
  document.title = page === '' ? 'Vatavan · Private family tree website for Indian families' : `${PAGES.find((p) => p.id === page)?.title || OTHER[page]} · Vatavan`;
}

function notFoundPage() {
  return h('section', { class: 'notfound' },
    h('h1', {}, 'We couldn’t find that page.'),
    h('p', { class: 'lead' }, 'The link may be old or mistyped. Everything is still here.'),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '/' }, 'Go to the home page'), h('a', { class: 'btn ghost', href: 'mailto:hello@vatavan.com' }, 'Tell us about the link')));
}

function stepMark(id) {
  if (id === 'sheet') return !!state.sheet && !state.sheet.rec.problems.length;
  if (id === 'settings') return !checkConfig(config()).blocking.length;
  if (id === 'accounts') { const steps = stepsFor(); return steps.every((s) => state.done[state.s.mode + ':' + s.id]); }
  return false;
}

// 1. Family sheet ------------------------------------------------------------------------------------------
function sheetPage() {
  const input = h('input', { type: 'file', accept: '.xlsx,.csv', class: 'hidden', onchange: (e) => e.target.files[0] && openSheet(e.target.files[0]) });
  const drop = h('label', { class: 'drop', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) openSheet(f); } },
    input, h('strong', {}, state.sheet ? `Checked: ${state.sheet.name}` : 'Drop your family sheet here'), h('span', {}, state.sheet ? 'Drop a newer copy to check it again.' : 'or click to choose it (.xlsx or .csv)'));
  return h('section', {},
    h('h2', {}, 'Your family sheet.'),
    h('p', {}, 'One row per person, with their father, mother and spouse. Start from the template; the Start here tab explains each column.'),
    h('div', { class: 'row' },
      h('a', { class: 'btn', href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Download the template'),
      h('a', { class: 'btn ghost', href: '/files/sample-family.xlsx', download: 'sample-family.xlsx' }, 'See a made-up example'),
      h('button', { class: 'btn ghost', onclick: trySample }, 'Try the wizard with the example')),
    drop,
    state.sheetError ? h('p', { class: 'bad' }, state.sheetError) : null,
    state.sheet ? sheetResult() : null,
  );
}

async function openSheet(file) {
  state.sheetError = '';
  try {
    const rec = rowsToRecords(await readSheetFile(file));
    state.sheet = { name: file.name, rec, preview: buildPreview(rec) };
    if (!rec.problems.length) step('sheet_checked');
    if (!rec.persons.some((p) => p.id === state.adminPerson)) state.adminPerson = '';
  } catch (e) { state.sheet = null; state.sheetError = e.message || String(e); }
  render();
}

async function trySample() {
  const res = await fetch('/files/sample-family.xlsx');
  openSheet(new File([await res.blob()], 'sample-family.xlsx'));
}

function sheetResult() {
  const { rec, preview } = state.sheet;
  return h('div', {},
    h('div', { class: 'stats' },
      stat(rec.persons.length, 'people'), stat(preview.generations, 'generations'), stat(rec.partners.length, 'couples'),
      stat(preview.living, 'living'), stat(preview.passed, 'passed away')),
    rec.problems.length
      ? h('div', { class: 'card bad' }, h('h3', {}, `Please fix ${rec.problems.length === 1 ? 'this' : `these ${rec.problems.length} things`} in the sheet, then drop it here again.`), h('ul', {}, rec.problems.map((p) => h('li', {}, p))))
      : h('div', { class: 'card good' }, h('h3', {}, 'The sheet looks good.'), h('p', {}, 'Next: your settings.'), h('button', { class: 'btn', onclick: () => go('settings') }, 'Continue')),
    rec.notes.length ? h('div', { class: 'card' }, h('h3', {}, 'Good to know'), h('ul', {}, rec.notes.map((p) => h('li', {}, p)))) : null,
    h('div', { class: 'card' }, h('h3', {}, 'Your tree, at a glance'),
      h('p', { class: 'muted' }, 'Tap a name to fold its family. Only names are shown; nothing from the sheet is kept after you close this page.'),
      h('ul', { class: 'tree' }, preview.roots.map(treeNode)),
      preview.loose.length ? h('div', { class: 'loose' }, h('h4', {}, `Not linked to anyone yet (${preview.loose.length})`), h('p', { class: 'muted' }, 'Fine for now, but they won\'t appear in the tree until you fill in a father, mother or spouse.'), h('p', {}, preview.loose.map(fullName).join(', '))) : null),
  );
}

const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, n), h('span', {}, label));

function treeNode(node) {
  const label = h('span', { class: 'who' },
    h('span', { class: node.person.is_living ? '' : 'late' }, fullName(node.person)),
    node.person.birth_year ? h('span', { class: 'yr' }, ` ${node.person.birth_year}`) : null,
    node.spouses.map((s) => h('span', { class: 'sp' }, ' & ', h('span', { class: s.person.is_living ? '' : 'late' }, fullName(s.person)), s.ownFamily ? h('span', { class: 'yr', title: 'Also shown with their own parents' }, ' ↗') : null)));
  if (!node.children.length) return h('li', {}, label);
  return h('li', {}, h('details', { open: node.depth < 2 }, h('summary', {}, label, h('span', { class: 'yr' }, ` · ${node.children.length}`)), h('ul', {}, node.children.map(treeNode))));
}

// 2. Settings ----------------------------------------------------------------------------------------------
function settingsPage() {
  const s = state.s, free = s.level === 'free';
  const field = (key, label, hint, attrs = {}) => h('label', { class: 'field' },
    h('span', { class: 'lbl' }, label),
    h('input', { value: s[key] || '', oninput: (e) => { s[key] = e.target.value; save(); refreshCheck(); }, autocomplete: 'off', spellcheck: 'false', ...attrs }),
    hint ? h('span', { class: 'hint' }, hint) : null);
  const checkBox = h('div', { class: 'card', id: 'check' });
  const refreshCheck = () => {
    const cfg = config(), { ok, todo, blocking } = checkConfig(cfg);
    checkBox.replaceChildren(
      h('h3', {}, blocking.length ? 'Still to fill in' : 'All set.'),
      h('ul', { class: 'checks' }, ok.map((l) => h('li', { class: 'ok' }, l)), todo.map((l) => h('li', { class: /optional/.test(l) ? 'opt' : 'todo' }, l))),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { download('site.config.json', JSON.stringify(cfg, null, 2) + '\n', 'application/json'); step('settings_saved'); } }, 'Download site.config.json'),
        h('button', { class: 'btn ghost', onclick: () => download('wrangler.toml', applyToWrangler(wranglerToml, cfg)) }, 'Download wrangler.toml')),
      h('p', { class: 'muted' }, 'Both files go into your GitHub copy (the Accounts step shows where). You can download them now and again later, once the Supabase keys are in.'));
  };
  refreshCheck();
  return h('section', {},
    h('h2', {}, 'Your settings.'),
    h('p', {}, 'Fill in what you know now. The Supabase and Google lines come later, from the Accounts step. Nothing here is secret.'),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Which setup' },
      h('button', { role: 'radio', 'aria-checked': String(!free), class: free ? '' : 'on', onclick: () => { s.level = 'domain'; save(); render(); } }, h('b', {}, 'Own domain'), h('span', {}, '₹500–900 a year. Email sign-in, reminders, weekly email.')),
      h('button', { role: 'radio', 'aria-checked': String(free), class: free ? 'on' : '', onclick: () => { s.level = 'free'; save(); render(); } }, h('b', {}, 'Free'), h('span', {}, 'A .pages.dev address, Google sign-in only, no emails.'))),
    h('div', { class: 'grid' },
      h('fieldset', {}, h('legend', {}, 'Your family'),
        field('familyName', 'Family name', 'e.g. Sharma Parivar'),
        field('appName', 'Short name for the phone', 'Up to 30 letters', { maxlength: 30 }),
        field('familyStoryHint', 'First words of your family story', 'e.g. Our family comes from…'),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Family traditions'),
          h('select', { onchange: (e) => { s.community = e.target.value; save(); refreshCheck(); } },
            COMMUNITIES.map((c) => h('option', { value: c, selected: s.community === c ? true : null }, LABELS[c] || c))),
          h('span', { class: 'hint' }, 'Family words, calendar and festivals. Each relative can still choose their own.'))),
      h('fieldset', {}, h('legend', {}, 'Address'),
        free
          ? [field('pagesName', 'Website name', 'Your address will be name.pages.dev, e.g. sharma-family'),
             field('workerUrl', 'Helper service address', 'From the Accounts step: the Worker\'s …workers.dev address'),
             field('privacyEmail', 'Where relatives write about their data', 'Your Gmail is fine', { type: 'email' })]
          : [field('domain', 'Your domain', 'e.g. sharmaparivar.in. Emails come from family@ and privacy@ this domain.')]),
      h('fieldset', {}, h('legend', {}, 'You, the admin'),
        field('adminName', 'Your full name', 'Relatives see it on the family\'s emails'),
        field('adminShort', 'What the family calls you', 'e.g. Ravi Mama'),
        field('adminPhone', 'Your mobile', 'With country code, e.g. +91 98450 12345', { type: 'tel' }),
        field('adminWhatsapp', 'Phone for reminders', 'If different', { type: 'tel' })),
      h('fieldset', {}, h('legend', {}, 'From the Accounts step'),
        field('supabaseUrl', 'Supabase Project URL', 'https://xxxx.supabase.co'),
        field('publishableKey', 'Supabase publishable key', 'Starts sb_publishable_. Never the secret key.'),
        field('googleClientId', 'Google client ID', free ? 'Needed on the free setup' : 'Optional, recommended'),
        field('vapidPublicKey', 'Phone notifications key (public)', 'Optional'))),
    checkBox,
  );
}

// 3. Database ----------------------------------------------------------------------------------------------
function databasePage() {
  const sheet = state.sheet;
  const ready = sheet && !sheet.rec.problems.length;
  const makeBtn = h('button', { class: 'btn', onclick: () => step('seed_made') || download('seed.sql', toSQL(sheet.rec, { adminEmail: state.adminEmail.trim(), adminPerson: state.adminPerson }).replace('Generated from a Family Echo export', 'Generated from your family spreadsheet by the setup wizard')) }, 'Download seed.sql');
  const sync = () => { makeBtn.disabled = !(ready && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((state.adminEmail || '').trim()) && state.adminPerson); };
  sync();
  return h('section', {},
    h('h2', {}, 'Your database files.'),
    h('p', {}, 'Two files you paste into Supabase\'s SQL editor, once each. The Accounts step says when.'),
    h('div', { class: 'card' },
      h('h3', {}, '1. The setup (same for every family)'),
      h('p', {}, 'All the tables and privacy rules.'),
      h('a', { class: 'btn', href: '/files/setup.sql', download: 'setup.sql' }, 'Download setup.sql')),
    h('div', { class: 'card' },
      h('h3', {}, '2. Your family'),
      !ready ? h('p', { class: 'bad' }, sheet ? 'First fix the sheet (step 1).' : 'First check your family sheet (step 1).', ' ', h('button', { class: 'link', onclick: () => go('sheet') }, 'Go to step 1')) : [
        h('p', {}, 'Your tree, plus an invitation for you as the admin. Phone numbers, emails and addresses are never included: each relative adds their own after they join.'),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Your Gmail (your admin sign-in)'),
          h('input', { type: 'email', value: state.adminEmail, autocomplete: 'off', oninput: (e) => { state.adminEmail = e.target.value; sync(); } })),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Which one is you?'),
          h('select', { onchange: (e) => { state.adminPerson = e.target.value; sync(); } },
            h('option', { value: '' }, 'Choose yourself'),
            sheet.rec.persons.filter((p) => p.is_living).map((p) => h('option', { value: p.id, selected: p.id === state.adminPerson ? true : null }, `${fullName(p)}${p.birth_year ? ` (${p.birth_year})` : ''} · ${p.id}`)))),
        makeBtn,
        h('p', { class: 'warn' }, 'seed.sql holds your family\'s names. Paste it into Supabase, then delete it. Never upload it to GitHub.'),
      ]),
  );
}

// 4. Accounts ----------------------------------------------------------------------------------------------
const stepsFor = () => (state.s.mode === 'hand' ? accountSteps : oneClickSteps)(config());

function accountsPage() {
  const steps = stepsFor(), mode = state.s.mode;
  const key = (st) => mode + ':' + st.id;   // ticks are kept per path
  const done = steps.filter((st) => state.done[key(st)]).length;
  const firstOpen = steps.findIndex((x) => !state.done[key(x)]);
  return h('section', {},
    h('h2', {}, 'Your accounts, one at a time.'),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'How to set up' },
      h('button', { role: 'radio', 'aria-checked': String(mode !== 'hand'), class: mode !== 'hand' ? 'on' : '', onclick: () => { state.s.mode = 'oneclick'; step('oneclick_chosen'); save(); render(); } }, h('b', {}, 'One-click'), h('span', {}, 'About 20 minutes. Copy a few keys into GitHub, press a button.')),
      h('button', { role: 'radio', 'aria-checked': String(mode === 'hand'), class: mode === 'hand' ? 'on' : '', onclick: () => { state.s.mode = 'hand'; step('byhand_chosen'); save(); render(); } }, h('b', {}, 'By hand'), h('span', {}, 'An afternoon. Every setting yourself, in each dashboard.'))),
    h('p', {}, 'Tick each one off; your ticks stay on this computer.'),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': steps.length, 'aria-valuenow': done }, h('div', { class: 'fill', 'data-w': Math.round((done / steps.length) * 100) })),
    h('p', { class: 'muted' }, `${done} of ${steps.length} done`),
    steps.map((st, i) => h('details', { class: 'acct' + (state.done[key(st)] ? ' done' : ''), open: i === firstOpen ? true : null },
      h('summary', {}, h('span', { class: 'n' }, state.done[key(st)] ? '✓' : i + 1), h('span', {}, h('b', {}, st.title), h('span', { class: 'site' }, st.site))),
      h('p', { class: 'muted' }, st.why),
      (() => { const pic = picture(st.id, (() => { try { return new URL(config().siteUrl).host; } catch { return undefined; } })()); return pic ? h('figure', { class: 'picture' }, pic, h('figcaption', {}, 'Where to click. A drawing: the real page may look a little different.')) : null; })(),
      h('ol', {}, st.items.map((it) => h('li', {},
        typeof it === 'string' ? it
          : it.copy ? [it.text, ' ', h('code', {}, it.copy), ' ', h('button', { class: 'copy', onclick: (e) => copy(it.copy, e.target) }, 'Copy')]
          : [it.text, ' ', h('button', { class: 'link', onclick: () => go(it.go) }, `Open ${PAGES.find((p) => p.id === it.go).title}`)]))),
      h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: !!state.done[key(st)], onchange: (e) => { state.done[key(st)] = e.target.checked; save(); step('accounts_started'); if (steps.every((x) => state.done[key(x)])) step('accounts_done'); render(); } }), 'Done'))),
    h('p', { class: 'muted' }, 'A button has moved since this was written? Look for the nearest match, or ask in the project\'s Discussions on GitHub.'),
  );
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
render();
// signed in on this browser but its family's site was asked for elsewhere (or moved to this sign-up): find it, so Continue goes there
if (signedUp() && !myFamily()) familyStatus().then((r) => {
  if (!r?.slug) return;
  if (current() === 'start') history.replaceState(null, '', '#ready');
  render();
});
retryPending();
// progress bar width without inline styles (CSP: style-src 'self')
new MutationObserver(() => document.querySelectorAll('.fill[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; })).observe(document.getElementById('app'), { childList: true, subtree: true });
document.querySelectorAll('.fill[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; });
