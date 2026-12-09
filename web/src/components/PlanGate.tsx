import { useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { FAMILY, PAID } from '../lib/site';
import { Sheet } from './common';

const PLANS_URL = 'https://vatavan.com/#billing';

/** What each locked feature does, in one line, for the upgrade card. */
const FEATURES: Record<string, { title: string; pitch: string }> = {
  letters: { title: 'Letters', pitch: 'Write privately to one relative. Only the two of you can read it.' },
  events: { title: 'Family events', pitch: 'Free plans one upcoming event at a time. The Family plan has no limit: weddings, birthdays and get‑togethers side by side.' },
  starDays: { title: 'Days by your own calendar', pitch: 'Birthdays and remembrance days the way each family keeps them: by tithi with Pitru Paksha, by star, by the Islamic or Parsi date, with feast days. On the calendar and in Coming up, with each day’s date in your own calendar.' },
  slides: { title: 'Family photo slideshow', pitch: 'Up to 12 old family photos moving gently across the Home page. Free shows one.' },
  health: { title: 'Family health', pitch: 'See who has signed in, who is active and who still needs an invitation, so you know whom to ask next.' },
  print: { title: 'Print or save the tree', pitch: 'Print a wall chart, or download the whole tree as a file.' },
  writing: { title: 'AI writing help', pitch: 'Fix grammar, or make what you wrote clearer, shorter or warmer.' },
  voice: { title: 'AI voice to text', pitch: 'Speak in any language and get it written down in English.' },
  themes: { title: 'Colour themes', pitch: 'Pick the colours and style your family sees.' },
};
const KEY: Record<string, keyof typeof FEATURES> = {
  'Letters to relatives': 'letters', 'New letters': 'letters', Letters: 'letters', 'Family events': 'events',
  'Tree downloads and print-ready charts': 'print', 'Writing help': 'writing', 'Speaking instead of typing': 'voice', 'Colour themes': 'themes',
  'Days by your own calendar': 'starDays', 'Family photo slideshow': 'slides', 'Family health': 'health', 'More events': 'events',
};
const ALSO = ['Letters', 'Family events', 'Days by your own calendar', 'AI writing help', 'AI voice to text', 'Print or save the tree', 'Colour themes', '10 GB for photos'];
const feature = (what: string) => FEATURES[KEY[what] || ''] || { title: what, pitch: '' };

const LockMark = ({ small = false }: { small?: boolean }) => (
  <span className={`lockmark${small ? ' small' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /><path d="M12 14.5v2.5" /></svg>
  </span>
);

/** The small lock beside anything the Family plan adds (0067), on Free sites only. */
export const Lock = ({ title = 'Family plan', unlocked = PAID }: { title?: string; unlocked?: boolean }) =>
  unlocked ? null : <span className="lock" role="img" aria-label={`${title}: comes with the Family plan`} title={`${title}: comes with the Family plan (₹999 a year)`}><LockMark small /></span>;

/** The upgrade card: what this feature does, what else the plan adds, the price, and the way forward for whoever can act. */
function PlanCard({ what, actions = true }: { what: string; actions?: boolean }) {
  const { isAdmin } = useStore();
  const f = feature(what);
  return (
    <div className="plancard" role="note">
      <LockMark />
      <p className="plancard-eyebrow">Family plan</p>
      <h3 className="plancard-title">{f.title}.</h3>
      {f.pitch && <p className="plancard-pitch">{f.pitch}</p>}
      <ul className="plancard-also" aria-label="The Family plan adds">
        {ALSO.filter((a) => a !== f.title).map((a) => <li key={a}>{a}</li>)}
      </ul>
      <p className="plancard-price"><b>₹999</b> a year <span aria-hidden="true">·</span> or <b>₹4,999</b> once for life</p>
      {actions && (isAdmin
        ? <a className="pill" href={PLANS_URL} target="_blank" rel="noopener">See plans</a>
        : <p className="plancard-ask">{FAMILY} is on the Free plan. Ask your family’s admin to upgrade.</p>)}
    </div>
  );
}

/** A short line where a locked feature would be: never a wall of text. */
export function PlanGate({ what, compact = false }: { what: string; compact?: boolean }) {
  const { isAdmin } = useStore();
  if (!compact) return <PlanCard what={what} />;
  const f = feature(what);
  return (
    <div className="planline" role="note">
      <LockMark small />
      <span><b>{f.title}</b> come{f.title.endsWith('s') ? '' : 's'} with the Family plan.</span>
      {isAdmin
        ? <a href={PLANS_URL} target="_blank" rel="noopener">See plans</a>
        : <span className="muted">Ask your admin.</span>}
    </div>
  );
}

/** A feature button that, on Free, shows a lock and opens the upgrade card instead. */
export function Locked({ what, children, className, onUnlocked, unlocked = PAID }: { what: string; children: ReactNode; className?: string; onUnlocked: () => void; unlocked?: boolean }) {
  const [open, setOpen] = useState(false);
  const { isAdmin } = useStore();
  const close = () => setOpen(false);
  return (<>
    <button type="button" className={`${className || ''}${unlocked ? '' : ' locked'}`} onClick={() => (unlocked ? onUnlocked() : setOpen(true))} aria-haspopup={unlocked ? undefined : 'dialog'}>
      {children}<Lock title={what} unlocked={unlocked} />
    </button>
    {open && <Sheet plain title={`${feature(what).title}: Family plan`} onClose={close}
      footer={isAdmin
        ? <><button className="pill ghost" onClick={close}>Not now</button><a className="pill" href={PLANS_URL} target="_blank" rel="noopener" onClick={close}>See plans</a></>
        : <button className="pill" onClick={close}>OK</button>}>
      <PlanCard what={what} actions={!isAdmin} />
    </Sheet>}
  </>);
}

/** On Free, a locked feature's own button: looks like the real one, opens the card. */
export function LockedNote({ what, label, className }: { what: string; label: ReactNode; className?: string }) {
  return <Locked what={what} className={className} onUnlocked={() => {}}>{label}</Locked>;
}

/** A whole page the Family plan adds: shown softly blurred behind the upgrade card, so Free families see what they'd get. */
export function BlurGate({ what, children }: { what: string; children: ReactNode }) {
  if (PAID) return <>{children}</>;
  return (
    <div className="blurgate">
      <div className="blurgate-page" aria-hidden="true" {...{ inert: '' }}>{children}</div>
      <div className="blurgate-note"><PlanCard what={what} /></div>
    </div>
  );
}
