// Every capability, plan by plan: the comparison chart on #pricing, /pricing, #billing and linked from the front page.
// Must match what the family sites enforce (web/src/lib/site.ts PAID and LIFETIME, migrations 0067 and 0081, PlanGate): tests/compare.test.mjs
// keeps it in step with PAID_FEATURES and the plans' storage. true = included, false = not, a string = what you get.
import { PLANS, STORAGE_PACK } from './plans.js';
import { h } from './ui.js';

const pack = `${STORAGE_PACK.price} ${STORAGE_PACK.per} per ${STORAGE_PACK.gb} GB`;
export const COMPARE = [
  { group: 'Your family tree', rows: [
    ['Family tree with every generation and both sides', true, true, true],
    ['As many relatives as your family has', true, true, true],
    ['Each relative’s page, with privacy for every detail', true, true, true],
    ['Relationship names in your tradition’s words (28 traditions)', true, true, true],
    ['How are we related? for any two people', true, true, true],
    ['Gotra, kuladeivam, native place, nakshatra and life events', true, true, true],
    ['Start from an Excel sheet', true, true, true],
    ['Share a branch as a picture', true, true, true],
    ['Print-ready family tree chart and GEDCOM download', false, true, true],
    ['Print-shop file of the tree for weddings and 60th birthdays', false, false, true],
  ] },
  { group: 'Calendar and reminders', rows: [
    ['Family calendar: birthdays, anniversaries, remembrance days, festivals', true, true, true],
    ['Each relative’s own calendar, nakshatra, tithi and feast day kept on their page', true, true, true],
    ['Days by your own calendar: tithi, star, Islamic or Parsi birthdays and remembrance, Pitru Paksha, feast days', false, true, true],
    ['Each day’s date in your own calendar, with nakshatra and tithi', false, true, true],
    ['Email reminders, the Sunday family email and phone notifications', true, true, true],
    ['Festival greeting cards in your tradition’s colours', true, true, true],
  ] },
  { group: 'Stories, photos and staying in touch', rows: [
    ['Family notes, memories and Ask an elder a question', true, true, true],
    ['Photos only family sees, with tag approval', true, true, true],
    ['Family events with replies (who’s coming)', 'One at a time', 'No limit', 'No limit'],
    ['Letters: private notes between two relatives', 'Reply when written to', 'Write and reply', 'Write and reply'],
    ['Family photo slideshow on the Home page', 'One photo', 'Up to 12', 'Up to 12'],
    ['AI voice to text: speak in any language, get it written in English', false, true, true],
    ['AI writing help: fix grammar, make it clearer, shorter or warmer', false, true, true],
  ] },
  { group: 'Bringing the family in', rows: [
    ['Invite by email or WhatsApp, and requests to join', true, true, true],
    ['Is this right about you? and Help fill in the tree', true, true, true],
    ['Elders: large text and a QR code to set up their phone', true, true, true],
    ['Children under 18, with a parent’s approval', true, true, true],
    ['Woven borders and floor art of your traditions', true, true, true],
    ['Family health for the admin: who has joined and whom to ask next', false, true, true],
    ['Colour themes', false, true, true],
  ] },
  { group: 'Storage and price', rows: [
    ['Photo storage', `${PLANS.free.gb} GB`, `${PLANS.family.gb} GB`, `${PLANS.lifetime.gb} GB`],
    ['More storage when you need it', false, pack, pack],
    ['Your own web address (like yourfamily.com): you register and renew it, we connect it', false, false, true],
    ['Your own private website, backups and security updates', true, true, true],
    ['Help in the website and by email', true, true, true],
    ['Price', PLANS.free.price, `${PLANS.family.price} ${PLANS.family.per}`, `${PLANS.lifetime.price} ${PLANS.lifetime.per}`],
  ] },
];
export const COMPARE_NOTE = 'If a Family plan isn’t renewed, nothing is deleted: letters, events and photos already there stay readable on Free. Prices are in Indian rupees; no GST or other tax is added.';

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cell = (v) => (v === true ? '<span class="cmp-yes" aria-label="Included">✓</span>' : v === false ? '<span class="cmp-no" aria-label="Not included">—</span>' : esc(v));

/** the chart as HTML, for the pages written at build time (vite.config.js) */
export function compareHtml() {
  const head = `<thead><tr><th scope="col">What you get</th>${['free', 'family', 'lifetime'].map((id) => `<th scope="col">${esc(PLANS[id].name)}</th>`).join('')}</tr></thead>`;
  const body = COMPARE.map((g) => `<tbody><tr class="cmp-group"><th scope="rowgroup" colspan="4">${esc(g.group)}</th></tr>${g.rows.map(([f, ...v]) => `<tr><th scope="row">${esc(f)}</th>${v.map((x) => `<td>${cell(x)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('');
  return `<div class="cmp-wrap" id="compare"><table class="compare"><colgroup><col class="cmp-feat"><col class="cmp-plan"><col class="cmp-plan"><col class="cmp-plan"></colgroup>${head}${body}</table></div><p class="small muted">${esc(COMPARE_NOTE)}</p>`;
}

/** the chart as elements, for the app's pages */
export function compareTable() {
  const c = (v) => (v === true ? h('span', { class: 'cmp-yes', 'aria-label': 'Included' }, '✓') : v === false ? h('span', { class: 'cmp-no', 'aria-label': 'Not included' }, '—') : v);
  const ids = ['free', 'family', 'lifetime'];
  return h('div', {},
    h('div', { class: 'cmp-wrap', id: 'compare' },
      h('table', { class: 'compare' },
        h('colgroup', {}, h('col', { class: 'cmp-feat' }), ...ids.map(() => h('col', { class: 'cmp-plan' }))),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'What you get'), ...ids.map((id) => h('th', { scope: 'col' }, PLANS[id].name)))),
        ...COMPARE.map((g) => h('tbody', {},
          h('tr', { class: 'cmp-group' }, h('th', { scope: 'rowgroup', colspan: '4' }, g.group)),
          ...g.rows.map(([f, ...v]) => h('tr', {}, h('th', { scope: 'row' }, f), ...v.map((x) => h('td', {}, c(x))))))))),
    h('p', { class: 'small muted' }, COMPARE_NOTE));
}
