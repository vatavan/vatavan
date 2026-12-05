// The front door: a banner with "Set up your family", what a family gets, every tradition, how it works, privacy.
import { h, logo } from './ui.js';
import { signedUp, me, myFamily } from './api.js';

export const TRADITIONS = [
  ['hindi', 'Hindi', 'हिन्दी'], ['punjabi', 'Punjabi', 'ਪੰਜਾਬੀ'], ['bengali', 'Bengali', 'বাংলা'], ['marathi', 'Marathi', 'मराठी'],
  ['gujarati', 'Gujarati', 'ગુજરાતી'], ['urdu', 'Urdu', 'اردو'], ['tamil', 'Tamil', 'தமிழ்'], ['tamil_iyer', 'Tamil (Iyer, Iyengar)', 'தமிழ்'], ['telugu', 'Telugu', 'తెలుగు'],
  ['kannada', 'Kannada', 'ಕನ್ನಡ'], ['malayalam', 'Malayalam', 'മലയാളം'], ['odia', 'Odia', 'ଓଡ଼ିଆ'], ['assamese', 'Assamese', 'অসমীয়া'],
  ['konkani', 'Konkani', 'कोंकणी'], ['sindhi', 'Sindhi', 'Sindhi'], ['kashmiri', 'Kashmiri', 'Koshur'], ['parsi', 'Parsi', 'પારસી'],
  ['goan_catholic', 'Goan Catholic', 'Konknni'], ['syrian_christian', 'Syrian Christian', 'നസ്രാണി'],
  ['nepali', 'Nepali', 'नेपाली'], ['manipuri', 'Manipuri', 'Meiteilon'], ['khasi', 'Khasi', 'Khasi'], ['mizo', 'Mizo', 'Mizo'],
  ['tulu', 'Tulu', 'ತುಳು'], ['kodava', 'Kodava', 'ಕೊಡವ'], ['anglo_indian', 'Anglo-Indian', ''], ['bohra', 'Bohra', ''], ['khoja', 'Khoja', 'ખોજા'],
  ['english', 'English only', ''],
];
export const BORDERS = [['phulkari', 'Phulkari'], ['bandhani', 'Bandhani'], ['paithani', 'Paithani'], ['laal-paar', 'Laal paar'], ['saree-red', 'Kanjeevaram'],
  ['sambalpuri', 'Sambalpuri'], ['mekhela', 'Mekhela'], ['kasavu', 'Kasavu'], ['kunbi', 'Kunbi'], ['kani', 'Kani'], ['ajrak', 'Ajrak'], ['gamosa', 'Gamosa']];

/** The front page: the canopy design (canopy/front.tsx, React + GSAP), loaded only here.
 *  Until it arrives (or if it can't load) a plain welcome with the same button shows. */
let front = null;
export function leaveLanding() { front?.unmount(); }
export function landingPage(go) {
  const cta = signedUp() ? (myFamily() ? 'See your website’s progress' : 'Continue') : 'Set up your family';
  const start = () => go(signedUp() ? (myFamily() ? 'ready' : 'start') : 'signup');
  const plain = h('section', { class: 'hero plainhero' },
    h('div', { class: 'hero-in' },
      h('h1', { class: 'sr' }, 'Vatavan'), logo(false, 'hero-logo'),
      h('p', { class: 'tagline' }, 'A banyan for your whole family: every generation, one tree.'),
      h('p', { class: 'sub' }, 'Vatavan builds and hosts a private website for your family: your family tree, traditions and festivals, in your own languages.'),
      h('div', { class: 'row center' }, h('button', { class: 'btn big', onclick: start }, cta)),
      signedUp() ? h('p', { class: 'muted center' }, `Welcome back${me()?.name ? ', ' + me().name.split(' ')[0] : ''}.`) : null));
  // while the canopy loads: its own first frame (the banyan photo, softly out of focus), never the old welcome;
  // the welcome's words stay for screen readers, and show only if the canopy can't load at all
  plain.classList.add('sr');
  const wait = h('div', { class: 'canopy-wait', 'aria-hidden': 'true' }, h('img', { src: '/brand/logo.webp', alt: '', class: 'canopy-wait-logo' }));
  const box = h('div', { class: 'canopy-host' }, wait, plain);
  const failed = () => { wait.remove(); plain.classList.remove('sr'); };
  const timer = setTimeout(failed, 12000);   // very slow connection: the plain welcome rather than a long wait
  import('./canopy/front.tsx').then((m) => {
    clearTimeout(timer);
    if (!box.isConnected) return;
    front = m;
    m.mount(box, { start, choose: (size) => go('billing?size=' + size), member: !!(signedUp() && myFamily()), cta, traditions: TRADITIONS, borders: BORDERS });
  }).catch(() => { clearTimeout(timer); failed(); });
  return box;
}
