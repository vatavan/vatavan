// Guides on vatavan.com for people searching for what Vatavan does: plain, fast HTML pages written at build time
// (vite.config.js), with no app and no script, so search engines read them as they are. Every claim here must match
// what the family sites do today (see CLAUDE.md, the claim check of Dec 2026): paid features say so, draft family
// words say so, and nothing promises pages in other languages (pages are English; family words follow each tradition).
import { PLANS, ORDER, FREE_FEATURES, PAID_FEATURES } from '../plans.js';
import { loadTraditions } from './kinwords.mjs';
import { INSTAGRAM } from './links.js';

export const SITE = 'https://vatavan.com';
/** when the guides last changed in substance (sitemap lastmod); bump it with real edits, not every build */
export const UPDATED = '2026-12-10';

export const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const price = (id) => `${PLANS[id].price}${PLANS[id].per ? ' ' + PLANS[id].per : ''}`;
const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const cta = (text = 'Set up your family, free') => `<p class="cta"><a class="btn" href="/#signup">${text}</a> <span>Free to start. Nothing to install.</span></p>`;
const shot = (name, alt) => `<figure><img src="/brand/inside/${name}.webp" alt="${esc(alt)}" width="1600" height="1000" loading="lazy"><figcaption>${esc(alt)}. A made-up family.</figcaption></figure>`;
const plansLine = () => `Free (${price('free')}) has ${FREE_FEATURES.slice(0, 4).map((f) => f.toLowerCase()).join(', ')}. Family (${price('family')}) and Lifetime (${price('lifetime')}) add ${PAID_FEATURES.slice(0, 4).map((f) => f.split(':')[0].toLowerCase()).join(', ')} and more storage.`;

// ---- relationship names: one page per tradition whose words are mostly filled in -------------------------------
const GROUPS = [
  ['Parents and grandparents', (r) => /^(Father|Mother)$/.test(r) || /^(Father|Mother)'s (father|mother|grandfather|grandmother)$/.test(r)],
  ['Children and grandchildren', (r) => /^(Son|Daughter)$/.test(r) || /^(Son|Daughter)'s (son|daughter)$/.test(r) || /^Great-grand/.test(r)],
  ['Brothers and sisters', (r) => /^(Elder|Younger) (brother|sister)('s (wife|husband))?$/.test(r)],
  ['Uncles and aunts', (r) => /^(Father|Mother)'s (elder|younger) (brother|sister)/.test(r) || /parent's (brother|sister)$/.test(r)],
  ['Cousins', (r) => /'s (brother|sister)'s (son|daughter) \(/.test(r)],
  ['Nephews and nieces', (r) => /^(Brother|Sister)'s (son|daughter)$/.test(r)],
  ['Husband, wife and in-laws', () => true],
];
const rtl = (lang) => ['ur'].includes(lang);
const SCRIPT = { hi: 'Devanagari', mr: 'Devanagari', kok: 'Devanagari', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', bn: 'Bengali', as: 'Assamese', gu: 'Gujarati', pa: 'Gurmukhi', ur: 'Urdu', or: 'Odia' };
const script = (t) => SCRIPT[t.lang] || 'its own';
function kinTable(t, words) {
  return `<table><thead><tr><th scope="col">Relationship</th><th scope="col">Word</th><th scope="col">In ${esc(script(t))} script</th></tr></thead><tbody>${words.map((w) =>
    `<tr><td>${esc(w.relationship)}${w.speaker !== 'anyone' ? ` <span class="who">said by ${esc(w.speaker)}</span>` : ''}</td><td>${esc(w.roman)}</td>`
    + `<td lang="${esc(t.lang)}"${rtl(t.lang) ? ' dir="rtl"' : ''}>${esc(w.native && w.native !== w.roman ? w.native : '')}</td></tr>`).join('')}</tbody></table>`;
}
function kinPage(t, all) {
  const words = t.words.filter((w) => w.roman);
  const groups = []; const left = [...words];
  for (const [title, test] of GROUPS) {
    const g = left.filter((w) => test(w.relationship));
    for (const w of g) left.splice(left.indexOf(w), 1);
    if (g.length) groups.push([title, g]);
  }
  const pick = (rel) => words.find((w) => w.relationship === rel)?.roman;
  const examples = [['Father’s elder brother', pick('Father\'s elder brother')], ['Mother’s brother', pick('Mother\'s elder brother')], ['Father’s sister', pick('Father\'s elder sister')], ['Mother’s sister', pick('Mother\'s younger sister')]]
    .filter(([, w]) => w);
  const name = t.name.replace(' (Iyer, Iyengar)', ' Iyer and Iyengar');
  const short = t.name.replace(/ \(.*/, '');
  const others = all.filter((o) => o.published && o.id !== t.id);
  return {
    path: `/relationship-names/${t.slug}`, file: `relationship-names/${t.slug}.html`,
    title: `${name.replace(' (Kerala)', '')} relationship names: what to call every relative`,
    desc: `${words.length} ${short} words for every relative, in English letters and ${script(t)} script: ${examples.slice(0, 2).map(([r, w]) => `${r.toLowerCase()} (${w})`).join(', ')} and more.`,
    crumbs: [['Relationship names', '/relationship-names/'], [name, null]],
    h1: `${name} relationship names.`,
    lead: `What to call every relative in ${name}: parents and grandparents, uncles and aunts on each side, cousins, in-laws and more, with who says each word where it matters.`,
    body: (t.draft ? `<p class="note">These words are a first draft and are still being checked by people who speak ${esc(t.name)} at home. Words change from region to region and family to family; if yours differ, tell us at <a href="mailto:hello@vatavan.com">hello@vatavan.com</a>.</p>`
      : `<p class="note">These are the words Vatavan’s family websites use for ${esc(name)} families. Words change from region to region and family to family, and we are asking people who speak ${esc(t.name.replace(/ \(.*/, ''))} at home to check them; if your family says something different, tell us at <a href="mailto:hello@vatavan.com">hello@vatavan.com</a>.</p>`)
      + (examples.length ? `<p>Indian languages name relatives far more precisely than English: “uncle” can be ${examples.map(([r, w]) => `<b>${esc(w)}</b> (${esc(r.toLowerCase())})`).join(', ')}. The tables below give each word in English letters and in its own script.</p>` : '')
      + groups.map(([title, g]) => `<h2>${title}</h2>${kinTable(t, g)}`).join('')
      + `<h2>Family words on your own family tree.</h2><p>On a Vatavan family website, every relative’s page says who they are to you in your family’s own words, worked out from the tree: open your father’s cousin and it names the relationship, in English and in ${esc(name)}. The words follow the tradition each family chooses; the website itself is in English.</p>`
      + shot('related', 'How two relatives are related, in the family’s own words') + cta('Make your family tree, free')
      + `<h2>Other traditions.</h2><p>${others.map((o) => `<a href="/relationship-names/${o.slug}">${esc(o.name)}</a>`).join(' · ')} · <a href="/relationship-names/">All traditions</a></p>`,
    faq: [
      [`What is father’s elder brother called in ${name}?`, pick('Father\'s elder brother') ? `${pick('Father\'s elder brother')}.` : null],
      [`What is mother’s brother called in ${name}?`, pick('Mother\'s elder brother') ? `${pick('Mother\'s elder brother')}.` : null],
      [`What is husband’s mother called in ${name}?`, pick('Husband\'s mother') ? `${pick('Husband\'s mother')}.` : null],
    ].filter(([, a]) => a),
  };
}

// ---- the guides --------------------------------------------------------------------------------------------------
export function guides() {
  const all = loadTraditions();
  const pub = all.filter((t) => t.published);
  const kin = pub.map((t) => kinPage(t, all));
  const pages = [
    {
      path: '/family-tree-maker', file: 'family-tree-maker.html',
      title: 'Family tree maker for Indian families · Vatavan',
      desc: 'Make your family tree online with every generation, both sides of the family and your family’s own words for each relative. Private to your family. Free to start.',
      crumbs: [['Guides', '/guides'], ['Family tree maker', null]],
      h1: 'A family tree maker made for Indian families.',
      lead: 'Big families, both sides, every generation, and a word for every relative. Vatavan makes your family tree into a private website your whole family can sign in to and keep up to date together.',
      body: `<h2>Why Indian family trees are different.</h2><p>An Indian family is rarely just parents and children. There are grandparents on both sides, a father’s elder and younger brothers, a mother’s sisters, cousins who are called brother and sister, and the families each marriage brings in. Most family tree makers are built for small Western families and call all of them “uncle” or “cousin”. Vatavan is built the other way round.</p>`
        + list(['<b>Every generation.</b> Founders at the top, down to the newest baby, with as many branches as your family has.',
          '<b>Both sides.</b> The families that married in are part of the tree, reached through the marriage, with no limit on how far out you go.',
          '<b>Your family’s words.</b> Each relative’s page says who they are to you, worked out from the tree, in one of 28 Indian traditions’ family words (see <a href="/relationship-names/">relationship names</a>).',
          '<b>How are we related?</b> Pick any two people and see the path between them, in plain words.',
          '<b>Together.</b> Relatives sign in, check their own details and fill in what’s missing. Close family can correct each other’s names and dates; a few trusted people add new branches.'])
        + shot('tree', 'A family tree with every generation')
        + `<h2>Build it by tapping.</h2><p>Start with yourself, then tap + to add your parents, husband or wife, children, brothers and sisters. Tap anyone to move to them and keep going, branch by branch. A 30-second video on the website shows how.</p>` + shot('build', 'Building a family tree by tapping + beside each person') + `<h2>Or start from what you already have.</h2><p>If your family tree lives in a notebook, a WhatsApp forward or a spreadsheet, you don’t have to type it in again. Download the free <a href="/family-tree-template">family tree template</a>, fill in one row per person, and the family website reads it in one go: names, parents, husband or wife, birth years, gotra, native place. It checks the sheet and tells you in plain words what to fix before anything is added.</p>`
        + `<h2>More than a chart.</h2>${list(['A <a href="/festival-calendar">family calendar</a> of birthdays, anniversaries, remembrance days and the festivals your family keeps, with reminders by email.',
          'Each person’s own page: where they live, what they do, their <a href="/gotra-family-records">gotra and native place</a>, with privacy they choose for every detail.',
          'Family notes for stories and memories, and photographs only the family sees.',
          'Large text and simple links so elders can join; parents approve what children under 18 add.'])}`
        + `<h2>What it costs.</h2><p>${plansLine()} See <a href="/pricing">pricing</a>.</p>` + cta('Make your family tree, free'),
      faq: [
        ['Is Vatavan free?', `Yes, the Free plan is ${price('free')} and has the family tree, profiles, calendar and reminders, and family notes. Family (${price('family')}) and Lifetime (${price('lifetime')}) add more features and storage.`],
        ['How many people can be on the tree?', 'As many relatives as your family has, on every plan.'],
        ['Who can see our family tree?', 'Only the relatives you invite, or approve when they ask to join. It is not on the open internet and search engines cannot see it.'],
        ['Can I print the family tree?', 'Yes. Family and Lifetime can download a print-ready chart and a GEDCOM file of the tree.'],
      ],
    },
    {
      path: '/private-family-website', file: 'private-family-website.html',
      title: 'Private family website for Indian families · Vatavan',
      desc: 'A private website for your family at your own address: family tree, records, calendar, photographs and notes, seen only by the relatives you let in. Free to start.',
      crumbs: [['Guides', '/guides'], ['Private family website', null]],
      h1: 'A private website for your family.',
      lead: 'Not a group chat, not a social network. One quiet place that belongs to your family, at an address like sharma.vatavan.com, that only your relatives can open.',
      body: `<h2>Why a family website, not a group.</h2><p>Family groups are good for “happy birthday” and bad for anything you want to keep. Photographs get lost in the scroll, the family tree is a forwarded image nobody can correct, and nobody remembers whose anniversary is next week. A family website keeps those things in one place, in order, for the years ahead.</p>`
        + `<h2>Private by design.</h2>${list(['<b>Only family gets in.</b> Relatives sign in with Google, Microsoft, Yahoo or a code sent to their email. Someone you haven’t invited can ask to join, and a family admin decides.',
          '<b>Each person controls their details.</b> Every detail has its own setting: the whole family, close family, or only me. A living person’s details are shown only after they agree.',
          '<b>Children are protected.</b> No phone numbers or addresses for anyone under 18, and a parent approves what a child adds.',
          '<b>Photographs stay private.</b> Stored privately and shown only to signed-in relatives; a relative can decline a photo they are tagged in.',
          '<b>No ads, no selling.</b> Vatavan is paid for by families’ plans. We never sell data, show ads or look at your family’s details.'])}`
        + shot('home', 'The home page of a family website')
        + `<h2>What’s on it.</h2>${list(['Your <a href="/family-tree-maker">family tree</a>, with every relative’s own page.',
          'A <a href="/festival-calendar">calendar</a> of birthdays, anniversaries and festivals, with email reminders and a weekly family email.',
          'Family notes: stories, memories, questions for elders, and photographs in the notes.',
          'Family events with replies (one at a time on Free, no limit on Family and Lifetime), and private letters between two relatives (Family and Lifetime; anyone can reply on Free).',
          'Help for elders: larger text, and a link or QR code that sets the website up on their phone.'])}`
        + `<p>It works on any phone or computer and can be added to the home screen like an app. There is nothing to install and nothing technical to set up: Vatavan builds the website and keeps it running.</p>`
        + `<h2>What it costs.</h2><p>${plansLine()} See <a href="/pricing">pricing</a>.</p>` + cta(),
      faq: [
        ['Can search engines find our family website?', 'No. Family websites ask search engines not to list them, and nothing on them can be seen without signing in.'],
        ['Who owns what we put on it?', 'Your family does. Family and Lifetime can download the family tree at any time, and if the website is ever closed, its records are emailed to the family admin first.'],
        ['Do relatives need to install an app?', 'No. It opens in the phone’s browser and can be added to the home screen.'],
      ],
    },
    {
      path: '/family-tree-template', file: 'family-tree-template.html',
      title: 'Free family tree template in Excel · Vatavan',
      desc: 'Download a free family tree template for Excel or Google Sheets: one row per person, with columns for parents, husband or wife, birth year, gotra and native place.',
      crumbs: [['Guides', '/guides'], ['Family tree template', null]],
      h1: 'A free family tree template for Excel.',
      lead: 'One row per person. Works in Excel, Google Sheets and LibreOffice. Free to download and use, with or without Vatavan.',
      body: `<p class="cta"><a class="btn" href="/files/family-tree-template.xlsx" download>Download the template (.xlsx)</a> <a href="/files/sample-family.xlsx" download>See a filled-in example</a></p>`
        + `<h2>How to fill it in.</h2>${list(['<b>One row for each person</b>, living or passed away. Give each a short code (A1, A2…) in the first column.',
          '<b>Father and Mother:</b> write the parent’s code, or their name if it is unique.',
          '<b>Husband or wife:</b> the code of the person they married, and the wedding date if you know it.',
          '<b>Dates:</b> a full date, a month and year, or just a year. Leave out what you don’t know.',
          '<b>Living:</b> yes or no, and the year of passing for those who have died.',
          '<b>Optional:</b> maiden name, known as, birth place, native place, city, work, gotra, family deity and notes.'])}`
        + `<p>Phone numbers, emails and addresses are left out on purpose: each relative adds their own once they join and agree, so nobody’s contact details are shared without asking. The sample file is a made-up family, so you can see how the columns fit together.</p>`
        + `<h2>Turn the sheet into a family website.</h2><p>On a Vatavan family website, the family admin opens <b>Set up your family</b>, picks the filled-in sheet, and the website checks every row and says in plain words what to fix (a missing parent, a date that doesn’t make sense, two people with the same code). The sheet is read in your browser; nothing is added until you say so. Then the <a href="/family-tree-maker">family tree</a>, everyone’s pages and the calendar of birthdays are ready, and you can invite your relatives. No sheet? Build the tree on the website instead: start with yourself and tap + to add each relative.</p>`
        + shot('tree', 'A family tree made from the template') + cta('Make a family website from your sheet'),
      faq: [
        ['Is the family tree template free?', 'Yes, free to download and use however you like.'],
        ['Does it work in Google Sheets?', 'Yes. Open Google Sheets, choose File, Import, and upload the .xlsx file.'],
        ['What if I only know birth years?', 'That’s fine. A year on its own works, and you can leave dates empty.'],
      ],
    },
    {
      path: '/gotra-family-records', file: 'gotra-family-records.html',
      title: 'Record your family’s gotra, family deity and native place · Vatavan',
      desc: 'Keep your family’s gotra, kuladevata or kuladeivam, native place and life events on a private family tree, with the right words for your tradition.',
      crumbs: [['Guides', '/guides'], ['Gotra and family records', null]],
      h1: 'Your family’s gotra, family deity and native place, kept safely.',
      lead: 'The details elders know by heart and children are rarely told: the gotra, the family deity, the village the family came from. Write them down once, on your family tree, for everyone who comes after.',
      body: `<h2>Recorded the way your tradition says it.</h2><p>Every tradition names these things differently, so Vatavan uses your family’s own labels:</p>`
        + `<table><thead><tr><th scope="col">Tradition</th><th scope="col">Family line</th><th scope="col">Family deity or place</th></tr></thead><tbody>`
        + all.filter((t) => t.gotra || t.deity).map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.gotra)}</td><td>${esc(t.deity)}</td></tr>`).join('') + `</tbody></table>`
        + `<h2>Worked out across the family.</h2><p>You don’t have to enter the gotra for every person. A person’s own record comes first; otherwise sons and unmarried daughters carry their father’s, and a married woman carries her husband’s, as most families reckon it. Where it isn’t known, the website says “Not recorded yet” rather than guessing.</p>`
        + `<h2>Life events and milestones.</h2><p>Each person’s page can hold the milestones your tradition keeps: a naming ceremony, first rice and first haircut; Amrit Sanchar and Dastar Bandi; Aqiqah, Bismillah and Hajj; Baptism, First Communion and Confirmation; and engagement and wedding dates. Native place, gotra and milestones are seen by the family; a horoscope is kept for the person alone unless they choose otherwise.</p>`
        + shot('profile', 'A relative’s page with their family details')
        + `<p>Start with the free <a href="/family-tree-template">family tree template</a>: it has columns for gotra, family deity and native place.</p>` + cta(),
      faq: [
        ['Who can see our gotra?', 'Only signed-in relatives on your family’s private website. Each person can change who sees each of their details.'],
        ['Does Vatavan work for families without a gotra?', 'Yes. Every tradition has its own labels, such as family house, clan, parish or family line, and these details are optional.'],
      ],
    },
    {
      path: '/tithi-birthday-reminders', file: 'tithi-birthday-reminders.html',
      title: 'Birthday, anniversary, star birthday and shraddha reminders · Vatavan',
      desc: 'Never miss a family birthday, wedding anniversary or remembrance day. Star (nakshatra) birthdays for Tamil and Malayalam families, shraddha by tithi, and email reminders.',
      crumbs: [['Guides', '/guides'], ['Family reminders', null]],
      h1: 'Every family date, remembered for you.',
      lead: 'Birthdays, wedding anniversaries, the day a grandparent passed, the star birthday and the shraddha by tithi. A family calendar that works them out from your family tree and reminds you.',
      body: `<h2>Worked out from the tree.</h2><p>Once a birth date, a wedding date or a date of passing is on someone’s page, it appears on the family calendar every year. Nobody has to keep a separate list.</p>`
        + list(['<b>Birthdays and anniversaries</b>, with who each person is to you and a button to send a wish.',
          '<b>Remembrance days</b> for those who have passed, with how many years it has been.',
          '<b>Star birthdays</b> (janma nakshatram) for Tamil and Malayalam families, worked out each year from the Indian calendar.',
          '<b>Shraddha by tithi:</b> record the tithi and month once, and the calendar finds the day each year, with Pitru Paksha.',
          '<b>Days by your own calendar</b> (Family plan): each relative’s birthday and remembrance day can follow the tithi, the star, the Islamic date or the Parsi day and month instead of the English date. Catholic families can add a feast day.',
          '<b>Festivals your family keeps</b>, from every faith and region (see the <a href="/festival-calendar">festival calendar</a>).'])
        + shot('cal', 'A family calendar with birthdays and festivals')
        + `<h2>Reminders that reach you.</h2>${list(['A <b>daily email to the family admin</b> about the day’s occasions, with a button to send the wish on WhatsApp.',
          '<b>Phone notifications</b> for birthdays and festivals once the website is added to the home screen.'])}`
        + `<h2>Privacy for dates.</h2><p>A living person’s birth date shows only to the people they choose, and ages are never sent in emails. A wedding anniversary of a living couple shows only once they agree.</p>` + cta(),
      faq: [
        ['Does it work out the tithi for shraddha?', 'Yes. Record the tithi and lunar month, and the calendar finds the matching day each year.'],
        ['Are star birthdays included for every tradition?', 'Star (nakshatra) birthdays are shown for Tamil and Malayalam families, who keep them. On the Family plan any relative’s days can follow their own calendar: tithi, star, Islamic or Parsi. Otherwise birthdays follow the English date.'],
      ],
    },
    {
      path: '/festival-calendar', file: 'festival-calendar.html',
      title: 'A family festival calendar for every Indian tradition · Vatavan',
      desc: 'A private family calendar with the festivals your family keeps: Hindu, Sikh, Muslim, Christian, Jain, Buddhist and Parsi, plus regional days, beside your family’s birthdays.',
      crumbs: [['Guides', '/guides'], ['Festival calendar', null]],
      h1: 'The festivals your family keeps, on your family’s own calendar.',
      lead: 'Choose the festivals your family keeps, by faith and by region, several at once for mixed families. They sit on the calendar beside your family’s birthdays and anniversaries.',
      body: `<h2>By faith.</h2>${list([
        '<b>Hindu:</b> Diwali, Holi, Navaratri and Durga Puja, Ganesh Chaturthi, Raksha Bandhan, Maha Shivaratri, Krishna Jayanthi, Makar Sankranti and many more, with dates worked out from the Indian calendar.',
        '<b>Sikh:</b> Vaisakhi, Guru Nanak Gurpurab, Guru Gobind Singh Jayanti, Bandi Chhor Divas, Hola Mohalla and the martyrdom days.',
        '<b>Muslim:</b> Eid al-Fitr, Eid al-Adha, Muharram, Milad-un-Nabi, Shab-e-Barat and Shab-e-Qadr, by the Hijri calendar.',
        '<b>Christian:</b> Christmas, Easter, Good Friday, Palm Sunday, Ash Wednesday, Pentecost and feast days.',
        '<b>Jain:</b> Mahavir Jayanti, Paryushan, Samvatsari, Kshamavani and Mahavir Nirvan.',
        '<b>Buddhist:</b> Buddha Purnima and Dhammachakra Pravartan Din.',
        '<b>Parsi:</b> Navroz, the Parsi New Year and Khordad Sal.'])}`
        + `<h2>By region.</h2>${list(['<b>Tamil:</b> Thai Pongal, Tamil New Year, Karthigai Deepam, Aadi Perukku.',
          '<b>Kerala:</b> Onam and Vishu. <b>Bengal:</b> Durga Puja, Kali Puja, Pohela Boishakh.',
          '<b>Punjab:</b> Lohri and Vaisakhi. <b>Maharashtra:</b> Gudi Padwa. <b>Gujarat:</b> the Gujarati New Year.',
          '<b>Telugu and Kannada:</b> Ugadi. <b>Odisha:</b> Raja Sankranti, Rath Yatra. <b>Assam:</b> the three Bihus.',
          '<b>Sindhi:</b> Cheti Chand. <b>Goa:</b> the Feast of St Francis Xavier and São João.'])}`
        + `<p>Plus the days every Indian family shares: Republic Day, Independence Day and Gandhi Jayanti. The dates are tested against published calendars.</p>`
        + shot('cal', 'The family calendar with festivals')
        + `<h2>Chosen per family, and per person.</h2><p>The family admin picks the family’s festivals once; anyone can change their own choice. Nobody is labelled by religion: the website records festivals, never a person’s faith. Greeting cards for each festival use the borders and art of the member’s own traditions.</p>` + cta(),
      faq: [
        ['Can a mixed family keep festivals from two traditions?', 'Yes. Choose as many faiths and regions as your family keeps.'],
        ['Are festival dates worked out each year?', 'Yes, from the Indian lunar and solar calendars, the Hijri calendar and the Christian calendar, and checked against published dates.'],
      ],
    },
    {
      path: '/relationship-names/', file: 'relationship-names/index.html',
      title: 'Relationship names in Indian languages: what to call every relative',
      desc: `Chacha or mama, athai or chithi: what to call every relative in ${pub.length} Indian traditions, from Hindi, Tamil and Bengali to Punjabi, Telugu and Urdu, in English letters and script.`,
      crumbs: [['Relationship names', null]],
      h1: 'What to call every relative, in your family’s language.',
      lead: 'English has “uncle” for half a dozen people. Indian languages have a word for each: your father’s elder brother, your mother’s brother, your father’s sister’s husband. Pick your tradition.',
      body: `<ul class="grid">${pub.map((t) => `<li><a href="/relationship-names/${t.slug}"><b>${esc(t.name.replace(' (Iyer, Iyengar)', ' Iyer and Iyengar'))}</b> <span lang="${esc(t.lang)}"${rtl(t.lang) ? ' dir="rtl"' : ''}>${esc(t.native)}</span></a></li>`).join('')}</ul>`
        + `<p>Each page lists about ninety relationships, in English letters and in the language’s own script, with who says each word where a man and a woman use different words. They are the words Vatavan’s family websites use, and they change from region to region; corrections are welcome at <a href="mailto:hello@vatavan.com">hello@vatavan.com</a>.</p>`
        + `<h2>More traditions on the family websites.</h2><p>Family websites also offer first drafts for ${all.filter((t) => !t.published).map((t) => esc(t.name)).join(', ')}. Their pages will appear here once the words have been checked.</p>`
        + `<h2>On your own family tree.</h2><p>A Vatavan family website works the word out for you: open any relative and it says who they are to you, from the tree, in your tradition’s words.</p>` + cta('Make your family tree, free'),
      faq: [],
    },
    ...kin,
  ];
  pages.push({
    path: '/guides', file: 'guides.html',
    title: 'Guides for keeping your family’s history · Vatavan',
    desc: 'Guides on making an Indian family tree, keeping a private family website, family words for every relative, gotra records, family reminders and festival calendars.',
    crumbs: [['Guides', null]],
    h1: 'Guides.',
    lead: 'How to keep your family’s tree, records and dates together, and what to call everyone in it.',
    body: `<ul class="cards">${pages.filter((p) => !p.path.startsWith('/relationship-names/') || p.path === '/relationship-names/')
      .map((p) => `<li><a href="${p.path}"><b>${esc(p.h1.replace(/\.$/, ''))}</b><span>${esc(p.desc)}</span></a></li>`).join('')}</ul>` + cta(),
    faq: [],
  });
  return pages;
}

// ---- HTML --------------------------------------------------------------------------------------------------------
const NAV = `<nav aria-label="Site"><a href="/guides">Guides</a><a href="/pricing">Pricing</a><a href="/about">About</a><a class="btn small" href="/#signup">Set up your family</a></nav>`;
export function render(p) {
  const url = SITE + p.path;
  const crumbs = [['Home', '/'], ...p.crumbs];
  const ld = [
    { '@type': 'WebPage', '@id': url, url, name: p.title, description: p.desc, inLanguage: 'en-IN', dateModified: UPDATED, isPartOf: { '@id': `${SITE}/#site` }, publisher: { '@id': `${SITE}/#org` } },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(href ? { item: SITE + href } : {}) })) },
    ...(p.faq.length ? [{ '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : []),
  ];
  const faq = p.faq.length ? `<h2>Questions.</h2>${p.faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}` : '';
  return `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; upgrade-insecure-requests">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#DE5C2A">
  <title>${esc(p.title)}</title>
  <meta name="description" content="${esc(p.desc)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Vatavan">
  <meta property="og:locale" content="en_IN">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(p.title)}">
  <meta property="og:description" content="${esc(p.desc)}">
  <meta property="og:image" content="${SITE}/brand/og-banyan.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
  <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png?v=2">
  <link rel="stylesheet" href="/guides.css">
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replace(/</g, '\\u003c')}</script>
</head>
<body>
<header class="g-bar"><a href="/" aria-label="Vatavan home"><img src="/brand/logo-sm.webp" alt="Vatavan" width="120" height="62"></a>${NAV}</header>
<main class="g-main">
<nav class="crumbs" aria-label="You are here">${crumbs.map(([n, h]) => (h ? `<a href="${h}">${esc(n)}</a>` : `<span aria-current="page">${esc(n)}</span>`)).join(' <span aria-hidden="true">›</span> ')}</nav>
<h1>${esc(p.h1)}</h1>
<p class="lead">${esc(p.lead)}</p>
${p.body}
${faq}
</main>
<footer class="g-foot"><p>Vatavan builds and hosts a private website for every Indian family. Your family’s details are seen only by your family.</p>
<p><a href="/guides">Guides</a> · <a href="/relationship-names/">Relationship names</a> · <a href="/pricing">Pricing</a> · <a href="/about">About</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="${INSTAGRAM.href}" rel="me noopener">${INSTAGRAM.label}</a></p>
<p class="small">© ${UPDATED.slice(0, 4)} Vatavan · Made under a banyan in India.</p></footer>
</body>
</html>
`;
}

/** the site's own pages (app) plus every guide, for sitemap.xml */
export const APP_PAGES = [['/', '1.0'], ['/pricing', '0.8'], ['/about', '0.6'], ['/contact', '0.4'], ['/privacy', '0.4'], ['/terms', '0.4'], ['/refunds', '0.4']];
export function sitemap(pages) {
  const urls = [...APP_PAGES.map(([path, pr]) => [path, pr]), ...pages.map((p) => [p.path, p.path.startsWith('/relationship-names/') && p.path !== '/relationship-names/' ? '0.6' : '0.7'])];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([path, pr]) =>
    `  <url><loc>${SITE}${path}</loc><lastmod>${UPDATED}</lastmod><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`;
}
