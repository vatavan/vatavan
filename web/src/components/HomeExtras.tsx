import { useStore } from '../lib/store';
import { firstName } from '../lib/format';
import { isPast, KIND_ICON, whenText } from '../lib/events';
import { questionsFor } from '../lib/stories';

/** Home: questions waiting for you (Memories in Talk, 0052). */
export function QuestionsNudge() {
  const { snap, family, myId, amMinor } = useStore();
  const waiting = questionsFor(myId, snap.threads, snap.recentPosts, snap.repliedThreads);
  if (!waiting.length || amMinor) return null;
  const t = waiting[0];
  return (
    <section className="section">
      <a className="greet-tile" href={`#/talk/${t.id}`}>
        <span className="greet-icon" aria-hidden="true">🎙️</span>
        <span><b>{t.author_person ? firstName(family.byId.get(t.author_person)) : 'Someone'} asked you: “{t.title}”</b>
          <small>{waiting.length > 1 ? `${waiting.length} questions are waiting. ` : ''}Answer by speaking when you have a moment.</small></span>
      </a>
    </section>
  );
}

/** Home: the next family events, with a link to answer. */
export function EventsSoon() {
  const { snap } = useStore();
  const soon = (snap.events || []).filter((e) => !e.cancelled_at && !isPast(e)).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 3);
  if (!soon.length) return null;
  return (
    <section className="section">
      <div className="section-head"><h3 className="sec-title">Coming events. <a className="tlink small" href="#/events">All events</a></h3></div>
      <ul className="ev-list">{soon.map((e) => (
        <li key={e.id} className="ev-row"><a href={`#/events/${e.id}`}><span className="ev-main"><b>{KIND_ICON[e.kind]} {e.title}</b><small>{whenText(e)}{e.place ? ` · ${e.place}` : ''}</small></span></a></li>
      ))}</ul>
    </section>
  );
}
