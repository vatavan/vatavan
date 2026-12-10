// vatavan.com's front page: the Overstory canopy (overstory.tsx) with Vatavan's own words.
// Loaded only on the home page; landing.js mounts it and unmounts it when the visitor moves on.
// Honest content only: no made-up quotes, client logos or case studies.
import { GUIDE_LINKS, INSTAGRAM } from '../seo/links.js';
import { createRoot, type Root } from 'react-dom/client';
import { FAQ_ITEMS } from '../faq.js';
import * as React from 'react';
import Overstory, { Kicker, Split, type OvsPlan, type OvsService, type OvsStep, type OvsFaq } from './overstory';
import './overstory.css';
import { PLANS, ORDER, STORAGE_PACK } from '../plans.js';

type Opts = { start: () => void; choose: (size: string) => void; member: boolean; cta: string; traditions: [string, string, string][]; borders: [string, string][] };

const num = (s: string) => Number(s.replace(/[^\d]/g, ''));

const SERVICES: OvsService[] = [
  { title: 'Your family tree', art: 'tree', time: 'Free', text: 'Every generation, and the families you married into. Relatives find themselves in a tap and see how they are related to anyone.', tags: ['Every generation', 'Married-in families', '“You” highlighted', 'How we’re related'] },
  { title: 'Your traditions', art: 'traditions', time: 'Free', text: 'Family words in your language: Chacha, Athai, Mama, Pishi. Gotra or kuldevi where your family keeps them, and a woven border from your own dress.', tags: ['Family words', 'Festivals', 'Woven borders', 'Every relative chooses'] },
  { title: 'Birthdays and festivals', art: 'calendar', time: 'Free', text: 'Birthdays, anniversaries and remembrance days, with the festivals your family keeps. On the Family plan, each relative’s days can follow their own calendar: tithi, star, Islamic or Parsi.', tags: ['Calendar', 'Reminders', 'Own calendar', 'Festivals'] },
  { title: 'Family archive', art: 'photos', time: 'Free: 2 GB', text: 'Old photographs and the family’s history, kept safely in one private place. Nobody is named in a photograph without their consent.', tags: ['Photographs', 'Family history', 'Remembrance', 'Consent first'] },
  { title: 'Private by design', art: 'privacy', time: 'Always', text: 'Only family you invite, or approve when they ask, can get in. Each person decides who sees each detail. Children are protected, and each family’s records are walled off from every other family’s.', tags: ['Invited family only', 'Per-detail privacy', 'Children protected', 'No ads, no tracking'] },
  { title: 'Easy for elders', art: 'elders', time: 'Free', text: 'Large text, simple pages and a QR code to join. On the Family plan, AI turns what they say, in any language, into neat written words, and polishes what they type.', tags: ['Large text', 'QR code to join', 'AI voice to text', 'AI writing help'] },
];

const STEPS: OvsStep[] = [
  { name: 'Seed', when: 'One minute', title: 'Sign up', text: 'With Google, Microsoft, Yahoo or your email. Choose your family’s web address, like sharma.vatavan.com.' },
  { name: 'Sapling', when: 'In seconds', title: 'We build your website', text: 'Your family’s own private website, ready in seconds. Nothing to install and nothing technical to do.' },
  { name: 'Branch', when: 'An evening', title: 'Add your family', text: 'Start with yourself and tap + to add parents, children, brothers and sisters. Or fill in our Excel sheet and upload it; we check it with you first.' },
  { name: 'Canopy', when: 'From then on', title: 'Invite everyone', text: 'Invite relatives by email. They find themselves in the tree and complete their own records.' },
];

const FAQ: OvsFaq[] = FAQ_ITEMS;

function plans(member: boolean): OvsPlan[] {
  const feats: Record<string, string[]> = {
    free: ['Family tree, records and calendar', 'Reminders and family notes', 'One upcoming event at a time', '2 GB of storage'],
    family: ['Everything in Free', 'Letters between two relatives', 'Events with replies, no limit', 'Days by your own calendar', 'AI writing help and AI voice to text', 'Tree downloads and themes', '10 GB of storage'],
    lifetime: ['Everything in Family, paid once', 'Your own web address, connected', 'A print-shop file of the tree', '25 GB of storage, for life'],
  };
  return ORDER.map((id) => {
    const p = PLANS[id as keyof typeof PLANS];
    return {
      name: p.name, price: num(p.price), unit: p.per === 'a year' ? '/year' : p.per === 'once' ? ' once' : '',
      text: p.blurb, features: feats[id],
      cta: id === 'free' ? (member ? 'Your family is on it' : 'Start free') : member ? `Choose ${p.name}` : `Start with ${p.name}`,
      featured: id === 'family', badge: id === 'family' ? 'Most families' : undefined,
    };
  });
}

/** every tradition, with its woven border: Vatavan's own section between the features and the steps */
const INSIDE: [string, string, string][] = [
  ['tree', 'The family tree', 'Every branch, with you highlighted. A dot shows who has joined.'],
  ['related', 'How are we related?', 'Pick any two people. See the line that joins them and the word your family uses.'],
  ['cal', 'The family calendar', 'Birthdays, remembrance days and the festivals your family keeps.'],
  ['profile', 'Every relative’s page', 'Each person decides who sees each detail.'],
  ['build', 'Build the tree by tapping', 'Start with yourself, then tap + for parents, children, brothers and sisters. Or upload a spreadsheet.'],
  ['home', 'Home for the whole family', 'Who’s coming up, family notes, photographs and how many have joined, in one place.'],
];

/** The film plays by itself, muted and on a loop, while it is on screen (and pauses when scrolled away).
 *  It stays still for anyone who asked their device for less motion; the controls are always there. */
function FilmVideo() {
  const ref = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const v = ref.current; if (!v) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    v.muted = true;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { v.preload = 'auto'; v.play().catch(() => { /* the browser said no: the play button is there */ }); }
      else v.pause();
    }, { threshold: 0.35 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return <video ref={ref} src="/brand/inside/film-v4.mp4" poster="/brand/inside/film-poster.webp" controls muted loop playsInline preload="metadata" width={1280} height={720} aria-label="A 100-second film about Vatavan, using a made-up demo family" />;
}

function SeeInside() {
  return (
    <section className="ovs-sec ovs-inside" data-sec="inside" aria-labelledby="ovs-inside-h">
      <div className="ovs-wrap">
        <div className="ovs-head">
          <div>
            <Kicker n="03" text="See inside" />
            <span id="ovs-inside-h"><Split text="A made-up family’s website, as relatives see it." className="ovs-h2" /></span>
          </div>
          <p className="ovs-lede" data-rv>This is our demo family, the Iyers. Everyone in it is invented. Your family’s website looks like this, with your people, your traditions and your colours.</p>
        </div>
        <figure className="ovs-inside-video" data-rv>
          <FilmVideo />
          <figcaption>A 100-second film: the family tree, building it by tapping, how two people are related, 28 traditions and their family words, festivals for every faith, birthdays by your own calendar, privacy, notes and memories, events, elders and printing.</figcaption>
        </figure>
        <div className="ovs-inside-grid">
          {INSIDE.map(([id, title, text]) => (
            <figure key={id} data-rv>
              <img src={`/brand/inside/${id}.webp`} alt={`${title}: ${text}`} loading="lazy" width={1600} height={1000} />
              <figcaption><b>{title}</b> {text}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Traditions({ list, borders }: { list: Opts['traditions']; borders: Opts['borders'] }) {
  const shown = list.filter((t) => t[0] !== 'english');
  return (
    <section className="ovs-sec ovs-trad" data-sec="traditions" aria-labelledby="ovs-trad-h">
      <div className="ovs-wrap">
        <div className="ovs-head">
          <div>
            <Kicker n="04" text="For every Indian family" />
            <span id="ovs-trad-h"><Split text="Your family’s words, festivals and colours." className="ovs-h2" /></span>
          </div>
          <p className="ovs-lede" data-rv>{shown.length} traditions to choose from, and every relative can pick their own. Each comes with its family words and festivals, and almost every one with a woven border from its own dress. Newer traditions are first drafts until a native speaker has checked them.</p>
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
      extra={<><SeeInside /><Traditions list={traditions} borders={borders} /></>}
      extraCount={2}
      brand="Vatavan"
      logoSrc="/brand/logo.webp"
      season="banyan"
      theme="light"
      currency="₹"
      email="hello@vatavan.com"
      bookLabel={cta}
      onBook={(from) => { const m = /^plan:(.+)$/.exec(from); const z = m && ORDER.find((k) => PLANS[k as keyof typeof PLANS].name === m[1]); if (z && member) choose(z); else { if (z) { try { localStorage.setItem('vatavan.plan_choice', z); } catch { /* private mode */ } } start(); } }}
      status="Free to start · nothing to install"
      links={[{ label: 'See inside', href: '#inside' }, { label: 'What you get', href: '#services' }, { label: 'How it works', href: '#process' }, { label: 'Pricing', href: '#pricing' }, { label: 'Questions', href: '#faq' }]}
      hero={{ lead: 'One banyan for', words: ['every generation.', 'every tradition.', 'every festival.', 'every cousin.'], tail: '', cue: 'Scroll to rise above the banyan', logo: '/brand/logo.webp', promiseTitle: <>Your family’s own <em>private</em> website.</>, promise: 'The family tree, stories and festivals, in your traditions and your family’s own words. Free to start, ready in a minute.',
        meaning: <><b>Vatavan</b> = <span lang="hi">वट</span> (<i>vaṭa</i>), banyan + <span lang="hi">वन</span> (<i>van</i>), forest</> }}
      logos={[]}
      manifesto={{ kicker: 'Why Vatavan', text: 'Vatavan is वट (vaṭa), the banyan, and वन (van), a forest: a forest of banyans. Every family is a banyan: roots in one village, branches across cities and countries. Vatavan gives yours one private place for the tree, the stories and the festivals, in the words your elders use, seen only by your family.' }}
      stats={[
        { value: count, label: 'traditions to choose from' },
        { value: 0, prefix: '₹', label: 'to start, no card needed' },
        { value: 1, suffix: ' minute', label: 'until your website is ready' },
        { value: 0, label: 'ads, trackers or data sales' },
      ]}
      services={{ kicker: 'What your family gets', title: 'Everything a family needs, in one private place.', text: 'Free has the essentials; Family and Lifetime add more. Vatavan is subscription software that builds and hosts a private website for one family.', items: SERVICES }}
      work={null}
      process={{ kicker: 'How it works', title: 'From seed to canopy, without a single technical step.', steps: STEPS }}
      quotes={null}
      pricing={{ kicker: 'Pricing', title: 'Free to start. More when your family wants it.', text: 'Every plan is for as many relatives as you have. Payments aren’t refundable once made.', plans: plans(member), quarterlyNote: '', more: { label: 'Compare every feature, plan by plan', href: '/pricing' } }}
      faq={{ kicker: 'Questions', title: 'What families ask us first.', text: 'Anything else, write to hello@vatavan.com. A person answers every email.', items: FAQ }}
      cta={{ title: 'Plant your family’s banyan.', text: 'Free to start. Ready in a minute. Nothing to install.', button: cta }}
      footer={{
        columns: [
          { title: 'Vatavan', links: [{ label: 'About', href: '/about' }, { label: 'Pricing', href: '/pricing' }, { label: 'Contact', href: '/contact' }, INSTAGRAM] },
          { title: 'Guides', links: GUIDE_LINKS },
          { title: 'Policies', links: [{ label: 'Privacy', href: '/privacy' }, { label: 'Terms', href: '/terms' }, { label: 'Cancellation and refunds', href: '/refunds' }, { label: 'Report a security problem', href: 'mailto:security@vatavan.com' }] },
        ],
        city: 'India', timeZone: 'Asia/Kolkata', note: 'Made under a banyan in India.', social: { label: `Follow ${INSTAGRAM.handle}`, href: INSTAGRAM.href },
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
