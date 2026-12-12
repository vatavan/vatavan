/**
 * What's New! — release notes for the whole family, newest first.
 * Plain words, one line per change, written for someone who isn't technical.
 * Add a new release at the top when something people can see or use changes.
 * (Behind-the-scenes work goes in docs/OPERATIONS.md, not here.)
 */
export interface Note { icon: string; text: string; link?: string }
export interface Release { date: string; title: string; notes: Note[] }

export const RELEASES: Release[] = [
  {
    date: '2026-12-12',
    title: 'Menus in your own language, and your own family name.',
    notes: [
      { icon: '🔤', text: 'Page names no longer show in Malayalam and Tamil for everyone. If you’d like the menus and page names in your language, open **Theme**, choose your Traditions and tick **Menus and page names in …**. It’s only on your phone or computer, and you can switch back any time.' },
      { icon: '🏡', text: 'Admins: your family’s name is now yours to set, apart from the web address. Open **Set up your family** and change it under **Family name**.', link: '#/setup' },
    ],
  },
  {
    date: '2026-12-11',
    title: 'Sign-in codes and family days on WhatsApp.',
    notes: [
      { icon: '💬', text: 'Add your WhatsApp number in **My privacy** and confirm it with the code we send. Your sign-in codes then come to WhatsApp as well as by email (the email always comes too).', link: '#/privacy' },
      { icon: '🎂', text: 'Admins can also get a short message the morning before a birthday or remembrance day. Only names and the kind of day; your number is never shown to anyone.', link: '#/privacy' },
      { icon: '📭', text: 'Admins: Admin → To do now lists relatives whose email address refused our emails, so you can check the spelling or ask for another address.', link: '#/admin' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Your own web address, on Lifetime.',
    notes: [
      { icon: '🌐', text: 'Lifetime families can now ask for their own web address, like ourfamily.com, from Admin → Plan. Register it in your family’s name with any domain company (you pay them its yearly renewal and it stays yours), tap **Connect my web address**, and we set it up.', link: '#/admin/plan' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'What’s New, day by day.',
    notes: [
      { icon: '🗓️', text: 'This page now shows everything added on each day in one place. Missing something? Tap **Suggest an idea**.', link: '#/ideas' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Add relatives straight from the tree.',
    notes: [
      { icon: '➕', text: 'Admins and stewards: tap + beside anyone on the Family tree page to add their son or daughter, husband or wife, parent, brother or sister, without opening their profile.', link: '#/tree' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Add your family by tapping.',
    notes: [
      { icon: '🌳', text: 'Admins and stewards can build the tree right on the website: start with yourself, then tap + to add parents, husband or wife, children, brothers and sisters.', link: '#/build' },
      { icon: '🎬', text: 'Two 30-second guides on Set up your family: one shows building the tree by tapping, the other filling in the spreadsheet and how its ID codes link people. Watch both and pick the way that suits you.', link: '#/setup' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Tell us what you’d like next.',
    notes: [
      { icon: '💡', text: 'Suggest an idea for the website from the menu or the Ideas tab in the sparkle button. Vote for what other families have asked for, and see what’s planned.', link: '#/ideas' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Every family’s own calendar.',
    notes: [
      { icon: '📬', text: 'The Sunday “This week in the family” email has stopped. Birthdays, remembrance days and family news still reach you in the bell, on your phone and in reminders.' },
      { icon: '🪔', text: 'Birthdays and remembrance days can now follow your own calendar: by tithi in the Hindu lunar month (with Pitru Paksha), by star for Tamil and Malayali families, by the Islamic date, or by the Parsi day and month. Choose it on each relative’s page in Edit profile.', link: '#/calendar' },
      { icon: '✝️', text: 'Catholic families can add a feast day to each relative’s page.' },
      { icon: '🌿', text: 'Home asks whether your traditions are right for you, so the family words, festivals and calendar fit your side of the family. Khasi families’ clans now follow the mother’s line.' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Plans, a little clearer.',
    notes: [
      { icon: '📅', text: 'Every family can now plan an event, even on the Free plan: one upcoming event at a time. The Family plan has no limit.', link: '#/events' },
      { icon: '✉️', text: 'On the Free plan you can now reply when a relative writes to you.', link: '#/chat' },
      { icon: '🖨️', text: 'Lifetime families can download a print-shop file of the tree, sized for A0 to A4 with a border and your family’s name, for weddings and 60th birthdays. Lifetime also comes with 25 GB for photos.', link: '#/print' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Signing in is easier.',
    notes: [
      { icon: '🔢', text: 'The sign-in email now has a code as well as a button. If the button doesn’t work, type the code on the sign-in page.' },
      { icon: '💌', text: 'If you haven’t visited for a few weeks and something is waiting for you, like a question from a relative, we’ll send one short email. Turn it off in My privacy → It’s been a while.', link: '#/privacy' },
      { icon: '📊', text: 'Admins: Admin → To do now shows how the family website is doing: who has joined, visited this week, or is stuck at sign-in.', link: '#/admin' },
    ],
  },
  {
    date: '2026-12-10',
    title: 'Easier to bring the family in.',
    notes: [
      { icon: '✅', text: 'Home now asks “Is this right about you?”: a minute to check your name, parents and children, and fix what’s wrong.', link: '#/' },
      { icon: '🌳', text: 'Share a branch of the tree as a picture: open anyone with children and choose Share this branch as a picture. Names only, never dates or photos.' },
      { icon: '📅', text: 'On a family event, Ask relatives who aren’t on the site sends a WhatsApp note with the event and a link to ask to join.', link: '#/events' },
      { icon: '💌', text: 'Invitations now ask relatives to check their details, which most people find easier to say yes to than “join a website”.' },
      { icon: '🧩', text: 'Help fill in the tree: Home shows a few things the tree doesn’t know near you, like who a cousin married. Tap I know to tell the family admin, or Ask on WhatsApp to ask someone who’d know.' },
      { icon: '📲', text: 'No email address? Open a relative’s page and choose Ask on WhatsApp: they ask to join with their own Google or email, and a steward lets them in.' },
    ],
  },
  {
    date: '2026-12-06',
    title: 'The website is in English for everyone.',
    notes: [
      { icon: '🔤', text: 'Pages are now always in English, like the menus, so everyone finds their way the same. The Hindi and Tamil page translation has been taken away.' },
      { icon: '🪷', text: 'Family words, festivals and woven borders still follow your traditions, and names, notes and letters always stay as people wrote them, in any language.' },
    ],
  },
  {
    date: '2026-12-06',
    title: 'An app icon for every tradition.',
    notes: [
      { icon: '🪔', text: 'The family website’s icon on your phone now follows your traditions: a gopuram for South Indian families, a rangoli, alpana, jali or vine for others, the banyan when none is chosen.' },
      { icon: '🎨', text: 'Admins can pick another in Set up your family → App icon: there’s also a kolam, a diya and a lotus.', link: '#/setup' },
    ],
  },
  {
    date: '2026-12-06',
    title: 'Support, with a helper that answers.',
    notes: [
      { icon: '✨', text: 'A round button with a sparkle sits at the bottom right of every page. Tap it and ask anything about the website, in your own words: the helper answers straight away from the website’s help and the page you’re on.', link: '#/support' },
      { icon: '🙋', text: 'If it can’t sort something out, it asks “Do you want to report an issue?”. Your family’s admins get it and reply by email and on the Support page; a fault in the website itself goes to the Vatavan team too.' },
      { icon: '📚', text: 'Help & FAQ has moved into the same button, under Help topics, with your issues and the tour. It’s no longer in the menu: the sparkle button is the one place for help.' },
      { icon: '🔒', text: 'The helper can’t see anyone’s details and nothing you ask it is saved.' },
    ],
  },
  {
    date: '2026-12-05',
    title: 'Better Tamil and Hindi.',
    notes: [
      { icon: '🗣️', text: 'Tamil now has two choices in Theme → Traditions: Tamil, with the words most Tamil homes use (Kanavar, Anni, Athaan), and Tamil (Iyer, Iyengar), with Aathukaarar, Manni and Athimber.' },
      { icon: '✍️', text: 'A few Tamil and Hindi menu and page words now read more naturally.' },
      { icon: '🎨', text: 'Theme is simpler: the menus are always in English, and page names always show in every script.' },
      { icon: '📖', text: 'Pages in Hindi or Tamil now cover almost every screen: Theme → Traditions, then tick Pages in हिन्दी or தமிழ் too.' },
    ],
  },
  {
    date: '2026-12-05',
    title: 'Every faith’s festivals, and craft colours.',
    notes: [
      { icon: '🪔', text: 'Choose which festivals you keep under Theme → Traditions → Which festivals you keep. Tick as many faiths and regions as your household celebrates.' },
      { icon: '📅', text: 'New in the calendar: Paryushan, Samvatsari, Das Lakshan and Kshamavani; Guru Arjan Dev and Guru Tegh Bahadur martyrdom days; Dhammachakra Pravartan Din and Ambedkar Jayanti; Zarthost No Diso; Pentecost and more Christian feasts; Shab-e-Miraj and Shab-e-Qadr.', link: '#/calendar' },
      { icon: '🎨', text: 'Five new colours named after Indian crafts: Indigo (Ajrakh), Kalamkari, Ikat, Jali sandstone and Kerala mural.' },
    ],
  },
  {
    date: '2026-12-05',
    title: 'Your picture, your families.',
    notes: [
      { icon: '👤', text: 'Tap your picture at the top right to see which family’s website you’re in, switch to another family, or sign out.' },
      { icon: '📌', text: 'On a laptop the menu now stays as a slim row of icons when it’s closed.' },
      { icon: '🪙', text: 'Admins: Admin → Plan shows your plan, what it includes and how much photo space is used.', link: '#/admin/plan' },
      { icon: '🗂️', text: 'Admins: the Admin page now has five tabs: To do, Invite, Members, Notices and Plan.', link: '#/admin' },
    ],
  },
  {
    date: '2026-12-05',
    title: 'Family notes and Letters.',
    notes: [
      { icon: '📝', text: 'Talk is now called Family notes: news, recipes, memories and questions for the whole family.', link: '#/talk' },
      { icon: '✉️', text: 'Messages are now Letters: write to one relative, privately. Nobody else can read them.', link: '#/chat' },
      { icon: '🟢', text: 'Showing when you’re online is now off unless you turn it on in My privacy.', link: '#/privacy' },
    ],
  },
  {
    date: '2026-12-05',
    title: 'A fresh, colourful look.',
    notes: [
      { icon: '🌳', text: 'A new look: warm paper, lighter type and a colour for each part of the home page. On a laptop, Home, Family tree, Calendar, Photos and Family notes sit at the top; everything else is in the Menu.' },
      { icon: '🍃', text: 'Our banyan, on Home: one leaf for every living relative. A leaf lights up when that person joins.' },
      { icon: '🌿', text: 'The family tree gives each branch its own colour, and branches open and close smoothly.', link: '#/tree' },
      { icon: '📱', text: 'On phones the tab bar floats at the bottom, and notices take one quiet line.' },
    ],
  },
  {
    date: '2026-12-04',
    title: 'Events, memories, greeting cards and a printable tree.',
    notes: [
      { icon: '📅', text: 'Events: plan a wedding, function or get-together, invite everyone or chosen people, and see who’s coming. Events show on the calendar too.', link: '#/events' },
      { icon: '🎙️', text: 'Memories in Talk: tap Ask someone a question to ask an elder about the old days. They can answer by speaking and the website writes it down. Only the words are kept, never the recording.', link: '#/talk' },
      { icon: '🪔', text: 'Greeting cards: on festival days, a card with your own border is ready to share on WhatsApp in one tap.' },
      { icon: '🖨️', text: 'Family tree → Print or save: a chart of the whole family (or one branch) on one sheet, or a list over A4 pages. Save it as a PDF from the print window.', link: '#/print' },
      { icon: '💾', text: 'Download the tree as a GEDCOM file, which MyHeritage, FamilySearch and other family-tree programs open. Living relatives show only their names unless you choose otherwise.' },
      { icon: '⚡', text: 'The website opens faster on phones: each page now loads only when you open it.' },
      { icon: '🤝', text: 'Family rules: a short page on keeping the website warm, safe and private, at the foot of every page.' },
    ],
  },
  {
    date: '2026-12-03',
    title: 'Set up your family, from the website',
    notes: [
      { icon: '🌳', text: 'Admins: **Set up your family** in the menu. Download the family sheet, fill it in and upload it: the tree is built for you after a quick check.', link: '#/setup' },
      { icon: '🎨', text: 'Admins can now choose the family’s traditions, menu language and colours for everyone. Anyone can still pick their own under Theme.' },
      { icon: '🧭', text: 'A quick tour on your first visit shows where everything is. Take it again any time from **Help & FAQ**.', link: '#/help' },
    ],
  },
  {
    date: '2026-11-26',
    title: 'Your traditions, your language.',
    notes: [
      { icon: '🎨', text: 'A new look, Vatavan: warm saffron, marigold and leaf green. Change it any time in Theme.' },
      { icon: '🌸', text: 'Faint floor art behind the pages from your traditions: kolam, rangoli, alpana, jali or a vine. Turn it off in Theme → Background art.' },
      { icon: '🌳', text: 'The generations as a banyan tree, with the founders as its roots (South Indian families keep the gopuram).', link: '#/tree' },
      { icon: '🗣️', text: 'Pages in Hindi or Tamil, as a first draft: Theme → Menus in → Pages too. Names, posts and messages always stay as written.' },
      { icon: '🕊️', text: 'Milestones for every family: naming, mundan, Amrit Sanchar, Dastar Bandi, Aqiqah, Hajj, Baptism, First Communion and more, and the family gurdwara.' },
      { icon: '🪔', text: 'New traditions, first drafts: Nepali, Manipuri, Khasi, Mizo, Tulu, Kodava, Anglo-Indian, Bohra and Khoja, with dhaka, phanek, puan and jainsem borders.' },
    ],
  },
  {
    date: '2026-11-25',
    title: 'More traditions.',
    notes: [
      { icon: '🪔', text: 'New in Theme → Traditions: Odia, Assamese, Konkani, Sindhi, Kashmiri, Parsi, Goan Catholic and Syrian Christian. They are first drafts: if a word is wrong, tell the admin.' },
      { icon: '📅', text: 'New festivals you can switch on: Raja and Rath Yatra, the three Bihus, Cheti Chand, Parsi New Year and Khordad Sal, and more church days.', link: '#/calendar' },
      { icon: '🧵', text: 'A woven border from your own traditions’ dress: phulkari, bandhani, paithani, laal paar, Sambalpuri ikat, mekhela, kunbi, kasavu and more. Pick yours in Theme; your emails carry it too.' },
    ],
  },
  {
    date: '2026-11-24',
    title: 'Welcome to your family website.',
    notes: [
      { icon: '🌳', text: 'The family tree: everyone, every generation, including the families we married into.', link: '#/tree' },
      { icon: '🔒', text: 'Your details are yours: choose Family, Close family or Only me for each one, in My privacy.', link: '#/privacy' },
      { icon: '🪔', text: 'Your traditions: pick Hindi, Punjabi, Bengali, Marathi, Gujarati, Urdu, Tamil, Telugu, Kannada or Malayalam in Theme → Traditions. Family words (Chacha, Mausi, Athai, Bava…), menus, the calendar and festivals follow.' },
      { icon: '🔗', text: 'How are we related? Pick any two people and see the connection, in plain words.', link: '#/related' },
      { icon: '📅', text: 'Calendar: birthdays, anniversaries and remembrance days, with Hindu, Sikh, Muslim, Christian, Jain and Buddhist festivals you can switch on.', link: '#/calendar' },
      { icon: '💬', text: 'Talk and Messages: family conversations, photos and private messages.', link: '#/talk' },
      { icon: '📱', text: 'Add it to your home screen and it works like an app, with notifications.' },
    ],
  },
];

export const LATEST = RELEASES[0].date;
const SEEN_KEY = 'fam.whatsnew.seen';
export function hasUnseen(): boolean {
  try { return (localStorage.getItem(SEEN_KEY) || '') < LATEST; } catch { return false; }
}
export function markSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST); } catch { /* private mode: no dot, no harm */ }
}

/** One section per day: everything added that day, in the order it was written. */
export interface Day { date: string; features: Release[] }
export function byDate(list: Release[] = RELEASES): Day[] {
  const days = new Map<string, Release[]>();
  for (const r of list) days.set(r.date, [...(days.get(r.date) || []), r]);
  return [...days].map(([date, features]) => ({ date, features })).sort((a, b) => (a.date < b.date ? 1 : -1));
}
