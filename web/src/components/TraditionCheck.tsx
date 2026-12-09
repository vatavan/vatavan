import { useState } from 'react';
import { useStore } from '../lib/store';
import { PACKS, choseCommunity, setCommunity, usePack, type CommunityId } from '../lib/community';
import { calName, defaultOwnCal } from '../lib/owndays';

const LATER = 'fam.tradition.later';
const until = () => { try { return +(localStorage.getItem(LATER) || 0); } catch { return 0; } };

/**
 * Home: keep asking until the traditions are right (0082). India is many traditions, often in one family, and the
 * traditions decide the family words, festivals, art and which calendar birthdays and remembrance are kept by.
 * An admin is asked for the family's own traditions until they're set; every member is asked to confirm theirs on
 * this device. "Not now" waits a few days, then asks again. Nothing here asks about caste or community membership.
 */
export function TraditionCheck() {
  const { snap, isAdmin } = useStore();
  const pack = usePack();
  const [hidden, setHidden] = useState(() => until() > Date.now());
  const [picking, setPicking] = useState(false);
  if (hidden) return null;
  const later = (days: number) => { try { localStorage.setItem(LATER, String(Date.now() + days * 86400000)); } catch { /* storage off */ } setHidden(true); };
  if (isAdmin && !snap.info?.community) return (
    <section className="gap-card trad-check">
      <h3>Which traditions does your family keep?</h3>
      <p>They decide the family words, festivals, borders and art, and which calendar birthdays and remembrance days are kept by (tithi, star, Islamic, Parsi or the date). Mixed families can choose several festival groups.</p>
      <div className="ctas left"><a className="pill" href="#/setup">Choose the traditions</a><button className="pill ghost" onClick={() => later(3)}>Not now</button></div>
    </section>
  );
  if (choseCommunity()) return null;
  const packs = Object.values(PACKS).sort((a, b) => Number(!!a.draft) - Number(!!b.draft) || a.name.localeCompare(b.name));
  const pick = (id: CommunityId) => { setCommunity(id); setHidden(true); };
  return (
    <section className="gap-card trad-check">
      <h3>Is {pack.name} right for you?</h3>
      <p>Your side of the family may keep other traditions. Choosing yours sets the words you call relatives by, the festivals on your calendar and the art you see. Days are kept by the {calName(defaultOwnCal(pack.id))} unless a relative’s page says otherwise.</p>
      {picking ? (
        <div className="ctas left">
          <select className="vis" defaultValue={pack.id} aria-label="Your traditions" onChange={(e) => pick(e.target.value as CommunityId)}>
            {packs.map((p) => <option key={p.id} value={p.id}>{p.name}{p.draft ? ' (first draft)' : ''}</option>)}
          </select>
        </div>
      ) : (
        <div className="ctas left">
          <button className="pill" onClick={() => pick(pack.id as CommunityId)}>Yes, that’s right</button>
          <button className="pill ghost" onClick={() => setPicking(true)}>Choose another</button>
          <button className="tlink small" onClick={() => later(7)}>Not now</button>
        </div>
      )}
    </section>
  );
}
