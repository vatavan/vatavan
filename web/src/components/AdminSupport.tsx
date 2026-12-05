/** Admin → Support (0072): issues members reported when the helper couldn't sort them out. Answer, close, or send to Vatavan. */
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { fullName, ago } from '../lib/format';
import type { SupportTicket } from '../lib/types';

export function AdminSupport({ onCount }: { onCount?: (n: number) => void }) {
  const { api, family, toast } = useStore();
  const [list, setList] = useState<SupportTicket[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const load = () => api.listTickets().then((l) => { setList(l); onCount?.(l.filter((t) => t.status === 'open').length); }).catch((e) => { toast(friendly(e)); setList([]); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <p className="emptyhint">Loading…</p>;
  const open = list.filter((t) => t.status !== 'closed');
  const shown = showAll ? list : open;
  return (
    <section>
      <div className="gap-card">
        <h3 className="sec-title" style={{ fontSize: 26 }}>Support.</h3>
        <p className="note">When the website’s helper can’t answer something, the member can report it and it lands here (you also get an email). Reply and they get your answer by email and under Support → Your issues. If it’s a fault in the website itself, tap <b>Send to Vatavan</b> and the team who run the website will look at it.</p>
      </div>
      {!shown.length && <p className="emptyhint">{list.length ? 'Nothing waiting. Everything reported has been sorted.' : 'Nothing reported yet.'}</p>}
      <ul className="tickets">{shown.map((t) => <TicketCard key={t.id} t={t} who={fullName(family.byId.get(t.person_id || '')) || 'A member'} onChange={load} />)}</ul>
      {list.length > open.length && <button type="button" className="tlink small" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide sorted issues' : `Show sorted issues (${list.length - open.length})`}</button>}
    </section>
  );
}

function TicketCard({ t, who, onChange }: { t: SupportTicket; who: string; onChange: () => void }) {
  const { api, toast } = useStore();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); setReply(''); onChange(); } catch (e) { toast(friendly(e)); } finally { setBusy(false); }
  };
  return (
    <li className={`ticket ${t.status}`}>
      <div className="ticket-top">
        <span className={`tag ${t.status}`}>{t.status === 'open' ? 'Waiting' : t.status === 'answered' ? 'Answered' : 'Sorted'}</span>
        {t.kind === 'site' && <span className="tag site">{t.escalated_at ? 'Sent to Vatavan' : 'Website problem · Vatavan told'}</span>}
        <span className="agent-small"><b>{who}</b> · {ago(t.created_at)}{t.page && <> · <a href={t.page}>the page they were on</a></>}</span>
      </div>
      <p className="ticket-q" translate="no">{t.question}</p>
      {!!t.transcript?.length && <details className="ticket-chat"><summary>What they asked the helper</summary>{t.transcript.map((x, i) => <div key={i} translate="no"><p><b>Q:</b> {x.q}</p><p className="agent-small"><b>Helper:</b> {x.a}</p></div>)}</details>}
      {t.reply && <div className="ticket-reply"><span className="agent-small">Your reply {t.replied_at ? ago(t.replied_at) : ''}</span><p translate="no">{t.reply}</p></div>}
      {t.status !== 'closed' && <>
        <textarea rows={3} className="ticket-box" placeholder={t.reply ? 'Write another reply…' : 'Write a reply…'} aria-label={`Reply to ${who}`} value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} />
        <div className="acts">
          <button className="btn" disabled={busy || reply.trim().length < 2} onClick={() => act(() => api.replyTicket(t.id, reply, false), 'Reply sent.')}>Send reply</button>
          <button className="btn" disabled={busy || reply.trim().length < 2} onClick={() => act(() => api.replyTicket(t.id, reply, true), 'Reply sent and issue closed.')}>Reply and close</button>
          {t.kind === 'family' && <button className="btn" disabled={busy} onClick={() => act(() => api.escalateTicket(t.id), 'Sent to Vatavan.')}>Send to Vatavan</button>}
          <button className="btn" disabled={busy} onClick={() => act(() => api.closeTicket(t.id), 'Issue closed.')}>Close</button>
        </div>
      </>}
    </li>
  );
}
