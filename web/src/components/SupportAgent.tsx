/**
 * Support (0072): the helper. A round button at the bottom right of every page is the one place for help: ask the helper,
 * browse every Help & FAQ answer, and follow up your issues. The helper answers from the site's Help & FAQ and the page you're on
 * (never anyone's details). When it can't sort something out it asks "Do you want to report an issue?", and a ticket goes
 * to the family's admins (or to Vatavan, for a fault in the website). Under-18s get the written help without AI.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { helpFor, searchHelp, SECTION_LABEL, type HelpSection } from '../lib/help';
import { startTour } from './Tour';
import { InstallApp } from './InstallApp';

/** the family sites have a first-visit tour; offer it again from Help topics */
const TOUR_BUTTON = true;
import { inline } from '../lib/richtext';
import { matchHelp, pageOf, pageTitle, plainAnswer, sectionFor, SOUNDS_BROKEN, suggestions } from '../lib/support';
import type { SupportTicket } from '../lib/types';
import { fullName, ago } from '../lib/format';
import { useRoute, type Route } from './common';
import { IdeasPane } from './Ideas';

type Line =
  | { who: 'me'; text: string }
  | { who: 'bot'; text: string; q?: string; report?: boolean; kind?: 'family' | 'site'; links?: { id: string; section: string; q: string }[]; rated?: boolean }
  | { who: 'report'; q: string; kind: 'family' | 'site' }
  | { who: 'sent'; text: string };

/** The helper's face: a little spark in a circle, so it reads as an assistant rather than a person. */
export function AgentIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="agent-ico">
      <path d="M16 5.5c.7 3.9 2.6 5.8 6.5 6.5-3.9.7-5.8 2.6-6.5 6.5-.7-3.9-2.6-5.8-6.5-6.5 3.9-.7 5.8-2.6 6.5-6.5Z" fill="currentColor" />
      <path d="M23.5 17.5c.35 1.9 1.3 2.85 3.2 3.2-1.9.35-2.85 1.3-3.2 3.2-.35-1.9-1.3-2.85-3.2-3.2 1.9-.35 2.85-1.3 3.2-3.2ZM9 19.5c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5Z" fill="currentColor" opacity=".75" />
    </svg>
  );
}

const KIND_LABEL = { family: 'A question for our family’s admins', site: 'Something on the website isn’t working' } as const;

export function SupportChat({ route, embedded = false, onTickets, onTopic }: { route: Route; embedded?: boolean; onTickets?: () => void; onTopic?: (section: string) => void }) {
  const { api, snap, amMinor, toast } = useStore();
  const role = snap.me?.role;
  const section = sectionFor(route);
  const items = useMemo(() => helpFor(role), [role]);
  const first = (snap.me?.person_id && snap.persons.find((p) => p.id === snap.me?.person_id)?.given_name) || '';
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [lines, busy]);
  const chips = suggestions(role, section);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setQ('');
    const found = matchHelp(items, question, section);
    const links = found.slice(0, 3).map((h) => ({ id: h.id, section: h.section, q: h.q }));
    const history = lines.flatMap((l, i) => (l.who === 'me' && lines[i + 1]?.who === 'bot' ? [{ q: l.text, a: (lines[i + 1] as { text: string }).text }] : [])).slice(-4);
    setLines((ls) => [...ls, { who: 'me', text: question }]);
    const broken = SOUNDS_BROKEN.test(question);
    // under 18: the written help only (no AI for children, 0034)
    if (amMinor) {
      const a = plainAnswer(found);
      setLines((ls) => [...ls, a ? { who: 'bot', text: a, q: question, links, report: broken, kind: broken ? 'site' : 'family' } : { who: 'bot', text: 'I couldn’t find that in the help.', q: question, report: true, kind: 'family' }]);
      return;
    }
    setBusy(true);
    try {
      const r = await api.askSupport({ question, page: pageOf(route), title: pageTitle(route), role: role || 'member', help: found.map((h) => ({ id: h.id, q: h.q, a: h.a })), history });
      setLines((ls) => [...ls, { who: 'bot', text: r.text, q: question, links: r.report ? [] : links, report: r.report || (broken && !found.length), kind: r.kind }]);
    } catch (e) {
      const a = plainAnswer(found);
      setLines((ls) => [...ls, a
        ? { who: 'bot', text: a, q: question, links, report: broken, kind: broken ? 'site' : 'family' }
        : { who: 'bot', text: `${friendly(e)} If it’s something only a person can sort out, report it below.`, q: question, report: true, kind: broken ? 'site' : 'family' }]);
    } finally { setBusy(false); }
  }

  function offerReport(i: number) {
    setLines((ls) => {
      const b = ls[i]; if (b?.who !== 'bot') return ls;
      const next = ls.map((l, j) => (j === i ? { ...b, rated: true } : l));
      return [...next, { who: 'report', q: b.q || '', kind: b.kind || (SOUNDS_BROKEN.test(b.q || '') ? 'site' : 'family') }];
    });
  }
  const helped = (i: number) => setLines((ls) => ls.map((l, j) => (j === i && l.who === 'bot' ? { ...l, rated: true, report: false } : l)));

  async function send(i: number, text: string, kind: 'family' | 'site') {
    try {
      const transcript = lines.flatMap((l, j) => (l.who === 'me' && lines[j + 1]?.who === 'bot' ? [{ q: l.text, a: (lines[j + 1] as { text: string }).text.slice(0, 1200) }] : [])).slice(-6);
      await api.openTicket(text, transcript, pageOf(route), kind);
      setLines((ls) => [...ls.slice(0, i), { who: 'sent', text: kind === 'site'
        ? 'Sent. Your family’s admins and the Vatavan team have it. The reply will come here, under Your issues, and by email.'
        : 'Sent to your family’s admins. Their reply will come here, under Your issues, and by email.' }, ...ls.slice(i + 1)]);
      onTickets?.();
    } catch (e) { toast(friendly(e)); }
  }

  return (
    <div className={`agent-chat${embedded ? ' embedded' : ''}`}>
      <div className="agent-lines" ref={list} aria-live="polite">
        <div className="agent-msg bot">
          <span className="agent-av"><AgentIcon size={18} /></span>
          <div className="agent-bubble">
            <p>{first ? `Hi ${first}. ` : 'Hi. '}I’m the website’s helper. Ask me how to do anything here, or tell me what’s wrong.</p>
            <p className="agent-small">I answer from this website’s help and the page you’re on. I can’t see anyone’s details. If I can’t sort it out, I’ll pass it to your family’s admins.</p>
          </div>
        </div>
        {!lines.length && <div className="agent-chips">{chips.map((h) => <button key={h.id} type="button" className="chip" onClick={() => ask(h.q)}>{h.q}</button>)}</div>}
        {lines.map((l, i) => {
          if (l.who === 'me') return <div key={i} className="agent-msg me"><div className="agent-bubble" translate="no">{l.text}</div></div>;
          if (l.who === 'sent') return <div key={i} className="agent-msg bot"><span className="agent-av"><AgentIcon size={18} /></span><div className="agent-bubble done"><p>✓ {l.text}</p>{onTickets && <button type="button" className="tlink small" onClick={onTickets}>Your issues</button>}</div></div>;
          if (l.who === 'report') return <ReportForm key={i} q={l.q} kind={l.kind} onSend={(t, k) => send(i, t, k)} onCancel={() => setLines((ls) => ls.filter((_, j) => j !== i))} />;
          return (
            <div key={i} className="agent-msg bot">
              <span className="agent-av"><AgentIcon size={18} /></span>
              <div className="agent-bubble">
                <p className="agent-answer" translate="no">{inline(l.text)}</p>
                {!!l.links?.length && <p className="agent-links">{l.links.map((x) => <a key={x.id} href={`#/help/${x.section}`} onClick={(e) => { if (onTopic) { e.preventDefault(); onTopic(x.section); } }}>{x.q}</a>)}</p>}
                {!l.rated && (l.report
                  ? <div className="agent-ask"><b>Do you want to report an issue?</b><span><button type="button" className="pill small" onClick={() => offerReport(i)}>Report an issue</button><button type="button" className="tlink small" onClick={() => helped(i)}>Not now</button></span></div>
                  : <div className="agent-ask"><span>Did that help?</span><span><button type="button" className="tlink small" onClick={() => helped(i)}>Yes</button><button type="button" className="tlink small" onClick={() => offerReport(i)}>No</button></span></div>)}
              </div>
            </div>
          );
        })}
        {busy && <div className="agent-msg bot"><span className="agent-av"><AgentIcon size={18} /></span><div className="agent-bubble"><span className="agent-typing" aria-label="The helper is writing"><i /><i /><i /></span></div></div>}
      </div>
      <form className="agent-input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <textarea rows={1} value={q} maxLength={600} placeholder="Ask a question…" aria-label="Ask the helper a question"
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q); } }} />
        <button type="submit" className="agent-send" disabled={!q.trim() || busy} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </form>
    </div>
  );
}

function ReportForm({ q, kind, onSend, onCancel }: { q: string; kind: 'family' | 'site'; onSend: (text: string, kind: 'family' | 'site') => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(q);
  const [k, setK] = useState(kind);
  const [busy, setBusy] = useState(false);
  return (
    <div className="agent-msg bot">
      <span className="agent-av"><AgentIcon size={18} /></span>
      <form className="agent-bubble agent-report" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSend(text, k); setBusy(false); }}>
        <b>Report an issue.</b>
        <label className="agent-small" htmlFor="agent-report-text">What happened, or what do you need? Add anything that helps.</label>
        <textarea id="agent-report-text" rows={3} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
        <fieldset>
          <legend className="agent-small">It’s…</legend>
          {(['family', 'site'] as const).map((x) => (
            <label key={x} className="agent-radio"><input type="radio" name="agent-kind" checked={k === x} onChange={() => setK(x)} /> {KIND_LABEL[x]}</label>
          ))}
        </fieldset>
        <p className="agent-small">{k === 'site' ? 'Your family’s admins and the Vatavan team, who run the website, will see what you write here and which page you were on.' : 'Only your family’s admins will see it.'}</p>
        <span className="agent-row"><button type="submit" className="pill small" disabled={busy || text.trim().length < 3}>{busy ? 'Sending…' : 'Send'}</button><button type="button" className="tlink small" onClick={onCancel}>Cancel</button></span>
      </form>
    </div>
  );
}

export type SupportTab = 'ask' | 'topics' | 'issues' | 'ideas';

/**
 * The round button and the helper: the one place for help (Dec 2026, no menu link). Three tabs: Ask (the chat), Help topics
 * (every Help & FAQ answer, searchable) and Your issues. Old addresses (#/help[/<section>], #/support) open it on the right
 * tab and put you back on the page you were on. The panel stays mounted after the first open, so the chat survives closing it.
 */
export function SupportButton() {
  const route = useRoute();
  const { snap } = useStore();
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const [tab, setTab] = useState<SupportTab>('ask');
  const [section, setSection] = useState<string | undefined>();
  const [tick, setTick] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const lastHash = useRef('#/');
  const keepOpen = useRef(false);   // the next route change is our own return to the page you were on
  const show = (t: SupportTab, s?: string) => { setTab(t); setSection(s); setOpen(true); setUsed(true); };
  useEffect(() => {
    if (route.page === 'help' || route.page === 'support' || route.page === 'ideas') {
      show(route.page === 'help' ? 'topics' : route.page === 'ideas' ? 'ideas' : 'issues', route.page === 'help' ? route.section : undefined);
      keepOpen.current = true;
      location.replace(lastHash.current);   // stay on the page you were on
      return;
    }
    lastHash.current = location.hash || '#/';
    if (keepOpen.current) { keepOpen.current = false; return; }
    setOpen(false);
  }, [route]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', k);
    if (tab === 'ask') panel.current?.querySelector<HTMLTextAreaElement>('.agent-input textarea')?.focus();
    return () => removeEventListener('keydown', k);
  }, [open, tab]);
  if (!snap.me || route.page === 'chat') return null;
  return (
    <>
      {used && (
        <div className="agent-panel" role="dialog" aria-label="Support" ref={panel} hidden={!open}>
          <div className="agent-head">
            <span className="agent-av big"><AgentIcon size={22} /></span>
            <div><b>Support</b><span className="agent-small">Ask, browse help, follow up an issue or suggest an idea</span></div>
            <button type="button" className="helpx" aria-label="Close the helper" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="agent-tabs" role="tablist">
            {([['ask', 'Ask'], ['topics', 'Help topics'], ['issues', 'Your issues'], ['ideas', 'Ideas']] as [SupportTab, string][]).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setSection(undefined); }}>{l}</button>
            ))}
          </div>
          <div className="agent-pane" hidden={tab !== 'ask'}>
            <SupportChat route={route} onTickets={() => { setTick((t) => t + 1); setTab('issues'); }} onTopic={(s) => show('topics', s)} />
          </div>
          {tab === 'topics' && <HelpTopics section={section} onAsk={() => setTab('ask')} onClose={() => setOpen(false)} />}
          {tab === 'issues' && <div className="agent-pane agent-scroll"><MyTickets tick={tick} /></div>}
          {tab === 'ideas' && <IdeasPane />}
        </div>
      )}
      <button type="button" className={`agent-fab${open ? ' on' : ''}`} aria-expanded={open} aria-label={open ? 'Close Support' : 'Support: ask, help topics, your issues, ideas'} title="Support" onClick={() => (open ? setOpen(false) : show(tab))}>
        {open ? <span aria-hidden="true" className="agent-x">×</span> : <AgentIcon size={28} />}
      </button>
    </>
  );
}

const TOPIC_ORDER: HelpSection[] = ['support', 'start', 'profile', 'corrections', 'privacy', 'family', 'tree', 'related', 'calendar', 'talk', 'chat', 'photos', 'events', 'invite', 'signin', 'phone', 'stewards', 'admin'];

/** Every Help & FAQ answer the member's role may see, searchable, grouped by part of the site (the old Help page). */
function HelpTopics({ section, onAsk, onClose }: { section?: string; onAsk: () => void; onClose: () => void }) {
  const { snap } = useStore();
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const all = useMemo(() => helpFor(snap.me?.role), [snap.me?.role]);
  const found = searchHelp(all, q);
  const groups = TOPIC_ORDER.map((s) => [s, found.filter((h) => h.section === s)] as const).filter(([, l]) => l.length);
  useEffect(() => {
    if (!section) return;
    const el = box.current?.querySelector<HTMLElement>(`#topic-${section}`);
    if (el && box.current) box.current.scrollTop = el.offsetTop - 8;
  }, [section]);
  return (
    <div className="agent-pane agent-topics">
      <input className="agent-search" type="search" placeholder="Search help, e.g. “change my name”" aria-label="Search help" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="agent-scroll" ref={box}>
        {groups.map(([s, items]) => (
          <section key={s} id={`topic-${s}`} className="agent-topic">
            <h4>{SECTION_LABEL[s]}</h4>
            {items.map((h) => (
              <details key={h.id} open={!!q || openId === h.id || (section === s && items.length === 1)} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) setOpenId(h.id); }}>
                <summary>{h.q}</summary>
                <p>{inline(h.a)}</p>
              </details>
            ))}
          </section>
        ))}
        {!groups.length && <p className="emptyhint">No answers for “{q}”.</p>}
        <p className="agent-small agent-topics-foot"><a className="tlink small" href="#/whats-new" onClick={onClose}>What’s New!</a></p>
        <InstallApp onDone={onClose} />
        <p className="agent-small agent-topics-foot">Didn’t find it? <button type="button" className="tlink small" onClick={onAsk}>Ask the helper</button>{TOUR_BUTTON && <> · <button type="button" className="tlink small" onClick={() => { onClose(); startTour(); }}>Take the tour</button></>}</p>
      </div>
    </div>
  );
}

const STATUS = { open: 'Waiting for an answer', answered: 'Answered', closed: 'Sorted' } as const;

/** Your issues: what you reported and the admins' replies. */
export function MyTickets({ tick }: { tick: number }) {
  const { api, snap, family, toast, isAdmin } = useStore();
  const [list, setList] = useState<SupportTicket[] | null>(null);
  const load = () => api.listTickets().then((l) => setList(l.filter((t) => t.created_by === snap.me?.user_id))).catch(() => setList([]));
  useEffect(() => { load(); }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const admin = isAdmin ? <p className="agent-small"><a href="#/admin/support">Issues from the family</a> (Admin → Support)</p> : null;
  if (!list) return <p className="emptyhint">Loading…</p>;
  if (!list.length) return <>{admin}<p className="emptyhint">Nothing reported yet. When the helper can’t sort something out, report it and the answer will show here.</p></>;
  return (
    <>{admin}<ul className="tickets">{list.map((t) => (
      <li key={t.id} className={`ticket ${t.status}`}>
        <div className="ticket-top"><span className={`tag ${t.status}`}>{STATUS[t.status]}</span>{t.kind === 'site' && <span className="tag site">Sent to Vatavan</span>}<span className="agent-small">{ago(t.created_at)}</span></div>
        <p className="ticket-q" translate="no">{t.question}</p>
        {t.reply && <div className="ticket-reply"><b>{fullName(family.byId.get(t.replied_by_person || '')) || 'Your admins'}</b> <span className="agent-small">{t.replied_at ? ago(t.replied_at) : ''}</span><p translate="no">{t.reply}</p></div>}
        {t.status !== 'closed' && <button type="button" className="tlink small" onClick={async () => { try { await api.closeTicket(t.id); load(); } catch (e) { toast(friendly(e)); } }}>It’s sorted, close it</button>}
      </li>
    ))}</ul></>
  );
}
