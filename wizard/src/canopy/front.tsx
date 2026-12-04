// vatavan.com's front page: the Overstory canopy (overstory.tsx) with Vatavan's own words.
// Loaded only on the home page; landing.js mounts it and unmounts it when the visitor moves on.
// Honest content only: no made-up quotes, client logos or case studies.
import { createRoot, type Root } from 'react-dom/client';
import * as React from 'react';
import Overstory, { Kicker, Split, type OvsPlan, type OvsService, type OvsStep, type OvsFaq } from './overstory';
import './overstory.css';
import { SIZES, ORDER } from '../plans.js';

type Opts = { start: () => void; choose: (size: string) => void; member: boolean; cta: string; traditions: [string, string, string][]; borders: [string, string][] };

const num = (s: string) => Number(s.replace(/[^\d]/g, ''));

const SERVICES: OvsService[] = [
  { title: 'Your family tree', art: 'tree', time: 'Every plan', text: 'Every generation, and the families you married into. Relatives find themselves in a tap and see how they are related to anyone.', tags: ['Every generation', 'Married-in families', '“You” highlighted', 'Print or save'] },
  { title: 'Your traditions', art: 'traditions', time: 'Every plan', text: 'Family words in your language: Chacha, Athai, Mama, Pishi. Gotra or kuldevi where your family keeps them, and a woven border from your own dress.', tags: ['Family words', 'Menus in your language', 'Woven borders', 'Every relative chooses'] },
  { title: 'Birthdays and festivals', art: 'calendar', time: 'Every plan', text: 'Birthdays, anniversaries and remembrance days, with the festivals your family keeps. A gentle reminder by email and on the phone.', tags: ['Calendar', 'Reminders', 'Family events', 'Greeting cards'] },
  { title: 'Photos and stories', art: 'photos', time: 'Every plan', text: 'Old photographs and family stories in one place, with memories from relatives. Nobody is tagged in a photo without saying yes.', tags: ['Photographs', 'Stories', 'Memories', 'Tag approval'] },
  { title: 'Private by design', art: 'privacy', time: 'Always', text: 'Only invited family can sign in. Each person decides who sees each detail. Children are protected, and each family has its own separate database.', tags: ['Invited family only', 'Per-detail privacy', 'Children protected', 'No ads, no tracking'] },
  { title: 'Easy for elders', art: 'elders', time: 'Every plan', text: 'Large text, menus in their language and a QR code to join. Sign in with Google, Microsoft, Yahoo or an email link, with no passwords to remember.', tags: ['Large text', 'Their language', 'QR code to join', 'No passwords'] },
];

const STEPS: OvsStep[] = [
  { name: 'Seed', when: 'One minute', title: 'Sign up', text: 'With Google, Microsoft, Yahoo or your email. Choose your family’s web address, like sharma.vatavan.com.' },
  { name: 'Sapling', when: 'Usually within the hour', title: 'We build your website', text: 'Your family’s own private website and database, set up by us. Nothing to install and nothing technical to do.' },
  { name: 'Branch', when: 'An evening', title: 'Add your family', text: 'Fill in our Excel sheet and upload it. We check it with you before anything is added.' },
  { name: 'Canopy', when: 'From then on', title: 'Invite everyone', text: 'Send relatives the link. They find themselves in the tree and add their own details and photographs.' },
];

const FAQ: OvsFaq[] = [
  { q: 'Who can see our family’s details?', a: 'Only relatives you invite can sign in. Each person chooses who sees each of their details: the whole family, close family, or only themselves. We never sell your data, show ads or look at your family’s details.' },
  { q: 'Do we need anything technical?', a: 'No. We build and run the website for you. You fill in a spreadsheet of your family, and relatives sign in with Google, Microsoft, Yahoo or an email link.' },
  { q: 'Which plan do we need?', a: 'Plans go by the number of living people in your tree; ancestors are free. Every plan has every feature. You can try everything free for 14 days before you choose.' },
  { q: 'Which languages and traditions?', a: 'Choose from the traditions on our front page, from Hindi and Tamil to Khasi and Goan Catholic. Every relative can pick their own, with family words, festivals and menus to match.' },
  { q: 'What if we stop paying?', a: 'Nothing is charged during the trial. If a plan ends, the website rests: your family’s records are kept and everything opens again when you renew. Before a website is closed, you can ask us for a copy of your family tree.' },
  { q: 'Can we change our web address later?', a: 'No. The address you choose is permanent. A different address is a new website with its own subscription.' },
];

function plans(member: boolean): OvsPlan[] {
  return ORDER.map((z, i) => {
    const s = SIZES[z as keyof typeof SIZES];
    return {
      name: s.name,
      price: num(s.yearly), unit: '/year', quarterly: num(s.monthly),
      text: i === 0 ? `Up to ${s.people} living people.` : `${SIZES[ORDER[i - 1] as keyof typeof SIZES].people + 1} to ${s.people} living people.`,
      features: ['Every feature', 'Your own private database', 'Ancestors free', '14 days free'],
      cta: member ? `Choose ${s.name}` : 'Start free trial', featured: z === 'medium', badge: z === 'medium' ? 'Most families' : undefined,
    };
  });
}

/** every tradition, with its woven border: Vatavan's own section between the features and the steps */
function Traditions({ list, borders }: { list: Opts['traditions']; borders: Opts['borders'] }) {
  const shown = list.filter((t) => t[0] !== 'english');
  return (
    <section className="ovs-sec ovs-trad" data-sec="traditions" aria-labelledby="ovs-trad-h">
      <div className="ovs-wrap">
        <div className="ovs-head">
          <div>
            <Kicker n="03" text="For every Indian family" />
            <span id="ovs-trad-h"><Split text="Your family’s words, festivals and colours." className="ovs-h2" /></span>
          </div>
          <p className="ovs-lede" data-rv>{shown.length} traditions to choose from, and every relative can pick their own. Each comes with its family words, festivals and a woven border from its own dress.</p>
        </div>
        <ul className="ovs-trad-chips" data-rv>
          {shown.map(([id, name, native]) => <li key={id}>{name}{native ? <span lang="">{native}</span> : null}</li>)}
        </ul>
        <div className="ovs-trad-borders">
          {borders.map(([id, name]) => (
            <figure key={id} data-rv><img src={`/files/borders/${id}.png`} alt="" loading="lazy" width={580} height={46} /><figcaption>{name}</figcaption></figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Front({ start, choose, member, cta, traditions, borders }: Opts) {
  const count = traditions.filter((t) => t[0] !== 'english').length;
  return (
    <Overstory
      extra={<Traditions list={traditions} borders={borders} />}
      brand="Vatavan"
      logoSrc="/brand/logo.webp"
      season="banyan"
      theme="light"
      currency="₹"
      email="hello@vatavan.com"
      bookLabel={cta}
      onBook={(from) => { const m = /^plan:(.+)$/.exec(from); const z = m && ORDER.find((k) => SIZES[k as keyof typeof SIZES].name === m[1]); if (z && member) choose(z); else start(); }}
      status="14-day free trial · nothing to install"
      links={[{ label: 'What you get', href: '#services' }, { label: 'How it works', href: '#process' }, { label: 'Pricing', href: '#pricing' }, { label: 'Questions', href: '#faq' }]}
      hero={{ lead: 'One banyan for', words: ['every generation.', 'every tradition.', 'every language.', 'every cousin.'], tail: '', cue: 'Scroll to rise above the banyan',
        meaning: <><b>Vatavan</b> (<span lang="hi">वटवन</span>): <span lang="hi">वट</span> (<i>vaṭa</i>), the banyan, also <span lang="hi">वटवृक्ष</span> (<i>vaṭavṛkṣa</i>) or <span lang="hi">न्यग्रोध</span> (<i>nyagrodha</i>), and <span lang="hi">वन</span> (<i>van</i>), a forest. A forest of banyans, one for every family.</> }}
      logos={[]}
      manifesto={{ kicker: 'Why Vatavan', text: 'Every family is a banyan: roots in one village, branches across cities and countries. Vatavan gives yours one private place [team] for the tree, the stories and the festivals, in the words your elders use, seen only by your family.' }}
      stats={[
        { value: count, label: 'traditions to choose from' },
        { value: 14, suffix: ' days', label: 'free trial, nothing charged' },
        { value: 1, suffix: ' hour', label: 'usually, until your website is ready' },
        { value: 0, label: 'ads, trackers or data sales' },
      ]}
      services={{ kicker: 'What your family gets', title: 'Everything a family needs, in one private place.', text: 'Every feature comes with every plan. Vatavan is subscription software that builds and hosts a private website for one family.', items: SERVICES }}
      work={null}
      process={{ kicker: 'How it works', title: 'From seed to canopy, without a single technical step.', steps: STEPS }}
      quotes={null}
      pricing={{ kicker: 'Pricing', title: 'One price for your family’s size. Every feature in every plan.', text: 'Plans go by living people in your tree; ancestors are free. Try everything free for 14 days. Payments aren’t refundable once made.', plans: plans(member), quarterlyNote: '2 months free' }}
      faq={{ kicker: 'Questions', title: 'What families ask us first.', text: 'Anything else, write to hello@vatavan.com. A person answers every email.', items: FAQ }}
      cta={{ title: 'Plant your family’s banyan.', text: 'Fourteen days free. Usually ready within the hour. Nothing to install.', button: cta }}
      footer={{
        columns: [
          { title: 'Vatavan', links: [{ label: 'About', href: '/about.html' }, { label: 'Pricing', href: '/pricing.html' }, { label: 'Contact', href: '/contact.html' }] },
          { title: 'Policies', links: [{ label: 'Privacy', href: '/privacy.html' }, { label: 'Terms', href: '/terms.html' }, { label: 'Cancellation and refunds', href: '/refunds.html' }, { label: 'Report a security problem', href: 'mailto:security@vatavan.com' }] },
        ],
        city: 'Bengaluru', timeZone: 'Asia/Kolkata', note: 'Made under a banyan in Bengaluru.',
        blurb: 'Vatavan builds and hosts a private website for every Indian family. Your family’s details are seen only by your family.',
      }}
    />
  );
}

let root: Root | null = null;
export function mount(el: HTMLElement, opts: Opts) {
  root?.unmount();
  root = createRoot(el);
  root.render(<Front {...opts} />);
}
export function unmount() { root?.unmount(); root = null; }
