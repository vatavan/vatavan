/**
 * The ideas board (0084), the Ideas tab of the sparkle help button and #/ideas. A member tells Vatavan what they'd like
 * next; only the Vatavan team sees their words. Vatavan rewrites the ideas it takes up so they name no one and puts them
 * on the board every family sees, where members vote. "Your suggestions" shows what happened to your own, with any note
 * back from Vatavan. Under-18s see the board but don't send or vote (a parent can).
 */
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import type { BoardIdea, IdeaCategory, IdeasBoard } from '../lib/types';
import { ago } from '../lib/format';

export const IDEA_CATEGORIES: [IdeaCategory, string][] = [
  ['tree', 'Family tree'], ['calendar', 'Calendar and reminders'], ['photos', 'Photos'], ['notes', 'Notes and letters'],
  ['privacy', 'Privacy'], ['looks', 'How it looks'], ['other', 'Something else'],
];
const BOARD: [BoardIdea['status'], string][] = [['planned', 'Planned'], ['considering', 'Considering'], ['done', 'Done']];
const MINE: Record<string, string> = { new: 'Sent to Vatavan', considering: 'On the board', planned: 'Planned', done: 'Done', declined: 'Not for now' };

export function IdeasPane() {
  const { api, toast, amMinor } = useStore();
  const [board, setBoard] = useState<IdeasBoard | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [cat, setCat] = useState<IdeaCategory>('other');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const load = () => api.ideasBoard().then(setBoard).catch(() => setBoard({ ideas: [], mine: [] }));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    if (title.trim().length < 3) { toast('Give your idea a short title.'); return; }
    setBusy(true);
    try { await api.suggestIdea(title.trim(), body.trim(), cat); setTitle(''); setBody(''); setCat('other'); setSent(true); load(); }
    catch (e) { toast(friendly(e)); }
    finally { setBusy(false); }
  };
  const vote = async (i: BoardIdea) => {
    try {
      const n = await api.voteIdea(i.id, !i.voted);
      setBoard((b) => b && { ...b, ideas: b.ideas.map((x) => (x.id === i.id ? { ...x, voted: !i.voted, votes: n } : x)) });
    } catch (e) { toast(friendly(e)); }
  };

  return (
    <div className="agent-pane agent-scroll ideas-pane">
      {amMinor ? (
        <p className="agent-small">Have an idea? Ask a parent to send it for you. You can still see what families have asked for below.</p>
      ) : (
        <section className="idea-form" aria-label="Suggest an idea">
          <h4>What would make this website better for your family?</h4>
          <p className="agent-small">Only the Vatavan team sees what you write. Ideas we take up go on the board below in our own words, without names, for every family to vote on.</p>
          {sent && <p className="idea-sent" role="status">Thank you! Your idea has gone to Vatavan. You’ll see what happens to it under <b>Your suggestions</b>.</p>}
          <label className="idea-l">Your idea
            <input type="text" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setSent(false); }} placeholder="e.g. Remind me of birthdays on WhatsApp" />
          </label>
          <label className="idea-l">More detail (optional)
            <textarea rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What would you use it for?" />
          </label>
          <label className="idea-l">About
            <select value={cat} onChange={(e) => setCat(e.target.value as IdeaCategory)}>
              {IDEA_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <button type="button" className="btn primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send idea'}</button>
        </section>
      )}

      {!!board?.mine.length && (
        <section aria-label="Your suggestions">
          <h4>Your suggestions</h4>
          <ul className="idea-mine">{board.mine.map((m) => (
            <li key={m.id}><span className={`tag ${m.status}`}>{MINE[m.status]}</span> <span translate="no">{m.title}</span> <span className="agent-small">{ago(m.created_at)}</span>
              {m.reply && <p className="idea-reply"><b>Vatavan:</b> <span translate="no">{m.reply}</span></p>}</li>
          ))}</ul>
        </section>
      )}

      <section aria-label="What families have asked for">
        <h4>What families have asked for</h4>
        {!board && <p className="emptyhint">Loading…</p>}
        {board && !board.ideas.length && <p className="emptyhint">Nothing on the board yet. Be the first to suggest something.</p>}
        {board && BOARD.map(([s, label]) => {
          const list = board.ideas.filter((i) => i.status === s);
          if (!list.length) return null;
          return (
            <div key={s} className="idea-group">
              <p className="idea-glabel">{label}</p>
              <ul className="idea-board">{list.map((i) => (
                <li key={i.id}>
                  {s === 'done' ? <span className="idea-votes done" aria-label={`${i.votes} votes`}>✓</span> : (
                    <button type="button" className={`idea-votes${i.voted ? ' on' : ''}`} aria-pressed={i.voted} disabled={amMinor}
                      aria-label={`${i.voted ? 'Take back your vote' : 'Vote'} for ${i.title}, ${i.votes} vote${i.votes === 1 ? '' : 's'}`} onClick={() => vote(i)}>
                      <span aria-hidden="true">▲</span>{i.votes}
                    </button>
                  )}
                  <div><b>{i.title}</b>{i.body && <p className="agent-small">{i.body}</p>}</div>
                </li>
              ))}</ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
