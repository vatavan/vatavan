import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Sheet, go } from './common';
import { SheetGuide } from './SheetGuide';

const LATER = 'fam.welcome.later';
const DAY = 24 * 3600 * 1000;

/** should the welcome sheet show now? (an admin, an empty tree, not put off in the last day) */
export function welcomeDue(isAdmin: boolean, people: number, laterAt: number | null, now = Date.now()) {
  return isAdmin && people === 0 && !(laterAt && now - laterAt < DAY);
}

const laterAt = () => { try { const v = localStorage.getItem(LATER); return v ? +v : null; } catch { return null; } };

/** First thing a new family admin sees: their website is ready, now add the family. Two ways: tap to build, or a spreadsheet. */
export function WelcomeBuild() {
  const { isAdmin, snap } = useStore();
  const [open, setOpen] = useState(false);
  const [video, setVideo] = useState(false);
  const due = welcomeDue(isAdmin, snap.persons.length, laterAt());

  useEffect(() => {
    if (!due) { setOpen(false); return; }
    // wait until nothing else is open (consent, the tour, another sheet), then show
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (!document.querySelector('.modal.on, .tour')) { setOpen(true); clearInterval(t); }
      else if (tries > 20) clearInterval(t);
    }, 1500);
    return () => clearInterval(t);
  }, [due]);

  if (!open) return null;
  const later = () => { try { localStorage.setItem(LATER, String(Date.now())); } catch { /* private mode: it shows again next visit */ } setOpen(false); };
  const pick = (to: string) => { setOpen(false); go(to); };
  return (
    <Sheet title="Your website is ready." sub="Now add your family. Choose the way that suits you; you can mix both." onClose={later}
      footer={<button className="btn" onClick={later}>Remind me later</button>}>
      <div className="welcome-ways">
        <button type="button" className="setup-way" onClick={() => pick('build')}>
          <b>Build it here</b>
          <span>Start with yourself, then tap + to add parents, husband or wife, children, brothers and sisters. Good for getting started in minutes.</span>
        </button>
        <button type="button" className="setup-way" onClick={() => pick('setup')}>
          <b>Use a spreadsheet</b>
          <span>Fill in our template on your computer and upload it. Quicker for a big family.</span>
        </button>
      </div>
      {video ? <SheetGuide compact /> : <button type="button" className="tlink" onClick={() => setVideo(true)}>Watch the 30-second spreadsheet guide</button>}
    </Sheet>
  );
}
