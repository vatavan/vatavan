import { useEffect } from 'react';
import { byDate, markSeen } from '../lib/whatsnew';
import { inline } from '../lib/richtext';

const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function IdeaPrompt({ lead }: { lead: string }) {
  return (
    <div className="rel-idea">
      <span className="rel-icon" aria-hidden="true">💡</span>
      <p><b>{lead}</b> Tell us what would help your family, and vote for what others have asked for.</p>
      <a className="pill" href="#/ideas">Suggest an idea</a>
    </div>
  );
}

/** #/whats-new — release notes for everyone, one section per day, newest first. */
export function WhatsNew() {
  useEffect(() => { markSeen(); dispatchEvent(new Event('fam-whatsnew-seen')); }, []);
  const days = byDate();
  return (
    <div className="wrap">
      <section className="hero-r reveal" style={{ paddingTop: 60 }}>
        <p className="eyebrow">What’s New!</p>
        <h2 className="headline">What’s new on our website.</h2>
        <p className="subhead">Everything added, day by day, newest first. Tap Try it to see it.</p>
      </section>
      <IdeaPrompt lead="Missing something?" />
      <ol className="releases">
        {days.map((d, i) => (
          <li key={d.date} className="release">
            <div className="rel-when">
              <time dateTime={d.date}>{day(d.date)}</time>
              {i === 0 && <span className="rel-new">Latest</span>}
              <span className="rel-count">{d.features.length === 1 ? '1 new feature' : `${d.features.length} new features`}</span>
            </div>
            {d.features.map(f => (
              <div key={f.title} className="rel-feature">
                <h3 className="rel-title">{f.title}</h3>
                <ul className="rel-notes">
                  {f.notes.map((n, j) => (
                    <li key={j}>
                      <span className="rel-icon" aria-hidden="true">{n.icon}</span>
                      <span>{inline(n.text)}{n.link && <> <a className="rel-try" href={n.link}>Try it ›</a></>}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </li>
        ))}
      </ol>
      <IdeaPrompt lead="Didn’t find what you were looking for?" />
    </div>
  );
}
