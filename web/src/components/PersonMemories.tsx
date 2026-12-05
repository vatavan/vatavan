import { useState } from 'react';
import { useStore } from '../lib/store';
import { firstName } from '../lib/format';
import { memoriesOf } from '../lib/stories';
import { AskSheet } from '../pages/Talk';
import { go } from './common';

/** A profile's memories (0052): Memories conversations in Talk about this person, and "Ask … a question". */
export function PersonMemories({ id }: { id: string }) {
  const { family, snap, myId, amMinor } = useStore();
  const [ask, setAsk] = useState(false);
  const p = family.byId.get(id);
  if (!p) return null;
  const list = memoriesOf(id, snap.threads);
  const canAsk = !amMinor && id !== myId && snap.joined.includes(id) && p.is_living;
  if (!list.length && !canAsk) return null;
  const first = firstName(p);
  return (
    <section className="section">
      <div className="section-head"><h3 className="sec-title">{id === myId ? 'Your memories.' : `${first}’s memories.`}</h3><a className="tlink small" href="#/talk">Family notes</a></div>
      {list.length > 0 && <div className="threadlist">{list.slice(0, 6).map((t) => (
        <button key={t.id} className="tcard" onClick={() => go('talk/' + t.id)}>
          <span className="ticon" aria-hidden="true">🎙️</span>
          <span className="tmain"><b>{t.title}</b><small>{t.reply_count ? `${t.reply_count} ${t.reply_count === 1 ? 'reply' : 'replies'}` : 'Waiting for an answer'}</small></span>
        </button>
      ))}</div>}
      {!list.length && <p className="note">Ask {first} something, and {first} can answer by speaking.</p>}
      {canAsk && <div className="stories-acts"><button className="pill small" onClick={() => setAsk(true)}>Ask {first} a question</button></div>}
      {ask && <AskSheet toPerson={id} onClose={() => setAsk(false)} />}
    </section>
  );
}
