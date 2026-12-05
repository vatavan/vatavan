import { useState } from 'react';
import { startTour } from '../components/Tour';
import { MyTickets, SupportChat } from '../components/SupportAgent';
import { useStore } from '../lib/store';
import { revealIn } from '../lib/scroll';

/** Support (#/support): the helper full size, your issues, and the way to Help & FAQ (0072). */
export function Support() {
  const { isAdmin } = useStore();
  const [tick, setTick] = useState(0);
  return (
    <div className="wrap support-page">
      <section className="hero-r reveal" style={{ paddingTop: 60 }}>
        <p className="eyebrow">Support</p>
        <h2 className="headline">How can we help?</h2>
        <p className="subhead">Ask the helper anything about the website. If it can’t sort it out, report the issue and your family’s admins will answer.</p>
        <p className="support-links"><a className="pill small" href="#/help">Browse Help & FAQ</a><button className="tlink small" onClick={startTour}>Take the tour</button>{isAdmin && <a className="tlink small" href="#/admin/support">Issues from the family</a>}</p>
      </section>
      <section className="section"><SupportChat route={{ page: 'support' }} embedded onTickets={() => { setTick((t) => t + 1); window.setTimeout(() => revealIn(document.getElementById('your-issues')), 80); }} /></section>
      <section className="section" id="your-issues">
        <div className="section-head"><h3 className="sec-title">Your issues.</h3></div>
        <MyTickets tick={tick} />
      </section>
    </div>
  );
}
