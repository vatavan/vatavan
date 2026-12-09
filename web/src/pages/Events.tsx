import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { firstName, fullName } from '../lib/format';
import { eventInviteMessage, siteUrl } from '../lib/invite';
import { fromIst, headcount, icsFor, isPast, KIND_ICON, KIND_LABEL, toIst, whenText } from '../lib/events';
import { RichText } from '../lib/richtext';
import type { EventKind, FamilyEvent, Rsvp, RsvpAnswer } from '../lib/types';
import { go, Sheet } from '../components/common';
import { HelpTip } from '../components/Help';
import { PhotoPicker } from '../components/PhotoPicker';
import { Locked } from '../components/PlanGate';
import { PAID } from '../lib/site';

/** Family events with RSVP (0058): weddings, functions, ceremonies, get-togethers. */
export function Events({ openId }: { openId?: string }) {
  const { snap, amMinor } = useStore();
  const all = snap.events || [];
  // Free: one upcoming event in the family at a time (0081 free_event_slot); the Family plan has no limit
  const canPlan = PAID || !all.some((e) => !e.cancelled_at && !isPast(e));
  const [planning, setPlanning] = useState(openId === 'new' && canPlan);
  const open = openId && openId !== 'new' ? all.find((e) => e.id === openId) : undefined;
  const upcoming = all.filter((e) => !isPast(e)).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = all.filter((e) => isPast(e)).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  if (openId && openId !== 'new') {
    return open ? <EventPage e={open} /> : (
      <div className="wrap"><section className="tree-hero"><h2 className="headline">Event not found.</h2>
        <p className="subhead">It may have been removed, or it’s for other people. <a href="#/events">See all events</a></p></section></div>
    );
  }
  return (
    <div className="wrap events">
      <section className="tree-hero">
        <h2 className="headline">Events.<HelpTip sections={['events']} /></h2>
        <p className="subhead">Weddings, functions, ceremonies and get-togethers. Say if you’re coming, and see who else is.</p>
        {!amMinor && <div className="stories-acts"><Locked what="More events" unlocked={canPlan} className="pill" onUnlocked={() => setPlanning(true)}>Plan an event</Locked></div>}
        {!PAID && <p className="uphint">On Free, the family can have one upcoming event at a time. The Family plan has no limit.</p>}
      </section>
      {!upcoming.length ? <div className="gap-card"><p>Nothing planned yet. Planning a wedding, a function or a family get-together? Add it here and the family can say if they’re coming.</p></div>
        : <ul className="ev-list">{upcoming.map((e) => <EventRow key={e.id} e={e} />)}</ul>}
      {past.length > 0 && <><h3 className="sec-title" style={{ marginTop: 28 }}>Recently.</h3><ul className="ev-list past">{past.map((e) => <EventRow key={e.id} e={e} />)}</ul></>}
      {planning && <EventSheet onClose={() => { setPlanning(false); if (openId === 'new') go('events'); }} />}
    </div>
  );
}

function DateBlock({ iso }: { iso: string }) {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' });
  const mon = d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' });
  return <span className="ev-date" aria-hidden="true"><b>{day}</b><small>{mon}</small></span>;
}

function EventRow({ e }: { e: FamilyEvent }) {
  const { family } = useStore();
  return (
    <li className={`ev-row${e.cancelled_at ? ' cancelled' : ''}`}>
      <a href={`#/events/${e.id}`}>
        <DateBlock iso={e.starts_at} />
        <span className="ev-main"><b>{KIND_ICON[e.kind]} {e.title}</b>
          <small>{e.cancelled_at ? 'Cancelled · ' : ''}{whenText(e)}{e.place ? ` · ${e.place}` : ''}</small>
          <small>Planned by {e.created_person ? firstName(family.byId.get(e.created_person)) : 'the family'}{e.to_persons ? ` · for ${e.to_persons.length} people` : ''}</small></span>
      </a>
    </li>
  );
}

function EventPage({ e }: { e: FamilyEvent }) {
  const { api, family, myId, isAdmin, amMinor, snap, fileUrl, reload, toast } = useStore();
  const [rs, setRs] = useState<Rsvp[] | null>(null);
  const [edit, setEdit] = useState(false);
  const [pick, setPick] = useState(false);
  const mineEvent = e.created_by === snap.me?.user_id;
  const load = () => api.listRsvps(e.id).then(setRs, () => setRs([]));
  useEffect(() => { load(); }, [e.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const me = rs?.find((r) => r.person_id === myId);
  const count = headcount(rs || []);
  const past = isPast(e);
  const url = `${siteUrl()}/#/events/${e.id}`;
  const photos = snap.photos.filter((p) => p.event_id === e.id);
  const byAnswer = (a: RsvpAnswer) => (rs || []).filter((r) => r.answer === a);

  function addToCalendar() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([icsFor(e, url)], { type: 'text/calendar' }));
    a.download = `${e.title.replace(/[^\w\s-]/g, '').trim().slice(0, 40) || 'event'}.ics`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function cancel() {
    if (!confirm('Cancel this event? Everyone invited will see that it’s cancelled.')) return;
    try { await api.saveEvent({ ...e, cancelled_at: new Date().toISOString() }); await reload(); toast('Cancelled.'); } catch (x) { toast(friendly(x)); }
  }
  async function remove() {
    if (!confirm('Delete this event and everyone’s answers? This can’t be undone.')) return;
    try { await api.deleteEvent(e.id); await reload(); go('events'); toast('Deleted.'); } catch (x) { toast(friendly(x)); }
  }
  async function addPhoto(id: string) {
    try { await api.updatePhoto(id, { event_id: e.id }); await reload(); toast('Added to the event.'); }
    catch { toast('Only whoever shared a photo can add it to an event. Upload your own with Upload new.'); }
  }
  const head = `${KIND_ICON[e.kind]} ${e.title}\n${whenText(e)}${e.place ? `\n${e.place}` : ''}`;
  const wa = `https://wa.me/?text=${encodeURIComponent(`${head}\n\nDetails and RSVP on our family website: ${url}`)}`;
  // a family event is the best reason to bring in relatives who aren't on the site yet
  const waJoin = `https://wa.me/?text=${encodeURIComponent(eventInviteMessage(head, url))}`;

  return (
    <div className="wrap events ev-page">
      <section className="tree-hero">
        <p className="eyebrowless">{KIND_ICON[e.kind]} {KIND_LABEL[e.kind]}{e.created_person ? ` · planned by ${fullName(family.byId.get(e.created_person))}` : ''}</p>
        <h2 className="headline">{e.title}{/[.!?]$/.test(e.title) ? '' : '.'}</h2>
        {e.cancelled_at && <p className="status err">This event was cancelled.</p>}
        <p className="subhead">{whenText(e)}</p>
        {e.place && <p className="ev-place">📍 {e.place}{e.map_url && <> · <a href={e.map_url} target="_blank" rel="noopener noreferrer">Map</a></>}</p>}
        {e.rsvp_by && !past && <p className="note">Please answer by {new Date(e.rsvp_by + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.</p>}
      </section>

      {!e.cancelled_at && !past && !amMinor && <RsvpBox e={e} mine={me} onSaved={load} />}

      {e.details && <section className="section"><div className="gap-card"><RichText text={e.details} /></div></section>}

      <section className="section">
        <h3 className="sec-title">Who’s coming.</h3>
        {rs === null ? <p className="note">Loading…</p> : !rs.length ? <p className="note">No answers yet.</p> : (
          <>
            <p className="ev-count"><b>{count.adults + count.kids}</b> coming ({count.adults} {count.adults === 1 ? 'adult' : 'adults'}{count.kids ? `, ${count.kids} ${count.kids === 1 ? 'child' : 'children'}` : ''}) · {count.maybe} maybe · {count.no} can’t come</p>
            {(['yes', 'maybe', 'no'] as RsvpAnswer[]).map((a) => byAnswer(a).length > 0 && (
              <div key={a} className="ev-who"><h4>{a === 'yes' ? 'Coming' : a === 'maybe' ? 'Maybe' : 'Can’t come'}</h4>
                <ul>{byAnswer(a).map((r) => (
                  <li key={r.user_id}><a href={r.person_id ? `#/p/${r.person_id}` : undefined}>{r.person_id ? fullName(family.byId.get(r.person_id)) : 'A member'}</a>
                    {a === 'yes' && (r.adults + r.kids > 1) && <small> +{r.adults + r.kids - 1}</small>}{r.note && <small> · “{r.note}”</small>}</li>
                ))}</ul></div>
            ))}
          </>
        )}
      </section>

      <div className="stories-acts">
        <button className="pill small ghost" onClick={addToCalendar}>Add to my calendar</button>
        <a className="pill small ghost" href={wa} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
        {!e.cancelled_at && !past && <a className="pill small ghost" href={waJoin} target="_blank" rel="noopener noreferrer">Ask relatives who aren’t on the site</a>}
        {(mineEvent || isAdmin) && !e.cancelled_at && <button className="pill small ghost" onClick={() => setEdit(true)}>Edit</button>}
        {(mineEvent || isAdmin) && !e.cancelled_at && !past && <button className="tlink small nochev danger" onClick={cancel}>Cancel event</button>}
        {(mineEvent || isAdmin) && <button className="tlink small nochev danger" onClick={remove}>Delete</button>}
      </div>
      <p className="note small">Both WhatsApp buttons send only the title, date, place and links. Only family can open the event; relatives who aren’t on the site yet can ask to join, and someone in the family lets them in.</p>

      {(photos.length > 0 || past) && (
        <section className="section">
          <h3 className="sec-title">Photos from the day.</h3>
          {photos.length > 0 && <div className="ev-photos">{photos.map((p) => (
            <a key={p.id} href={`#/photos/${p.id}`}>{fileUrl(p.path) ? <img src={fileUrl(p.path)} alt={p.caption || 'Photo'} loading="lazy" /> : <span className="ph" />}</a>
          ))}</div>}
          {!amMinor && <button className="pill small" onClick={() => setPick(true)}>Add photos</button>}
        </section>
      )}
      <p><a className="tlink" href="#/events">All events</a></p>
      {edit && <EventSheet event={e} onClose={() => setEdit(false)} />}
      {pick && <PhotoPicker onPick={(id) => { setPick(false); addPhoto(id); }} onClose={() => setPick(false)} />}
    </div>
  );
}

function RsvpBox({ e, mine, onSaved }: { e: FamilyEvent; mine?: Rsvp; onSaved: () => void }) {
  const { api, toast } = useStore();
  const [answer, setAnswer] = useState<RsvpAnswer | null>(mine?.answer || null);
  const [adults, setAdults] = useState(mine?.adults || 1);
  const [kids, setKids] = useState(mine?.kids || 0);
  const [note, setNote] = useState(mine?.note || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (mine) { setAnswer(mine.answer); setAdults(mine.adults || 1); setKids(mine.kids); setNote(mine.note); } }, [mine]);
  async function save(a: RsvpAnswer = answer!) {
    setBusy(true);
    try { await api.rsvp(e.id, a, adults, kids, note); setAnswer(a); onSaved(); toast(a === 'yes' ? 'Lovely. See you there.' : a === 'maybe' ? 'Saved as maybe.' : 'Thanks for letting them know.'); }
    catch (x) { toast(friendly(x)); } finally { setBusy(false); }
  }
  const stepper = (label: string, v: number, set: (n: number) => void, min: number) => (
    <div className="stepper"><span>{label}</span>
      <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={v <= min} onClick={() => set(v - 1)}>−</button>
      <b aria-live="polite">{v}</b>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={v >= 30} onClick={() => set(v + 1)}>+</button></div>
  );
  return (
    <section className="section">
      <div className="gap-card rsvp">
        <h3 className="sec-title" style={{ fontSize: 24 }}>{mine ? 'Your answer.' : 'Are you coming?'}</h3>
        <div className="seg rsvp-seg" role="radiogroup" aria-label="Your answer">
          {(['yes', 'maybe', 'no'] as RsvpAnswer[]).map((a) => (
            <button key={a} role="radio" aria-checked={answer === a} className={answer === a ? 'on' : ''} disabled={busy}
              onClick={() => (a === 'no' ? save('no') : setAnswer(a))}>{a === 'yes' ? 'Coming' : a === 'maybe' ? 'Maybe' : 'Can’t come'}</button>
          ))}
        </div>
        {(answer === 'yes' || answer === 'maybe') && (
          <>
            <div className="steppers">{stepper('Adults', adults, setAdults, 1)}{stepper('Children', kids, setKids, 0)}</div>
            <label className="field"><span>A note for the host (optional)</span><input value={note} maxLength={200} onChange={(x) => setNote(x.target.value)} placeholder="Arriving the evening before" /></label>
            <button className="btn primary" disabled={busy} onClick={() => save()}>{mine ? 'Update my answer' : 'Send my answer'}</button>
          </>
        )}
      </div>
    </section>
  );
}

/** Plan or edit an event. Invite everyone, or choose people (anyone in the tree). */
export function EventSheet({ event, onClose }: { event?: FamilyEvent; onClose: () => void }) {
  const { api, family, myId, reload, toast } = useStore();
  const st = event ? toIst(event.starts_at) : { date: '', time: '' };
  const en = event?.ends_at ? toIst(event.ends_at) : { date: '', time: '' };
  const [title, setTitle] = useState(event?.title || '');
  const [kind, setKind] = useState<EventKind>(event?.kind || 'function');
  const [date, setDate] = useState(st.date);
  const [time, setTime] = useState(event?.all_day ? '' : st.time);
  const [endDate, setEndDate] = useState(en.date);
  const [endTime, setEndTime] = useState(event?.all_day ? '' : en.time);
  const [place, setPlace] = useState(event?.place || '');
  const [map, setMap] = useState(event?.map_url || '');
  const [details, setDetails] = useState(event?.details || '');
  const [rsvpBy, setRsvpBy] = useState(event?.rsvp_by || '');
  const [who, setWho] = useState<'all' | 'some'>(event?.to_persons ? 'some' : 'all');
  const [picked, setPicked] = useState<string[]>(event?.to_persons || []);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => [...family.byId.values()].filter((p) => p.is_living && p.id !== myId)
    .filter((p) => fullName(p).toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => fullName(a).localeCompare(fullName(b))).slice(0, 60), [family, myId, q]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  async function save() {
    setErr('');
    if (title.trim().length < 2) { setErr('Give the event a name.'); return; }
    if (!date) { setErr('Pick the date.'); return; }
    if (map && !/^https:\/\//.test(map.trim())) { setErr('The map link should start with https://'); return; }
    if (who === 'some' && !picked.length) { setErr('Choose who is invited, or pick Everyone.'); return; }
    const starts_at = fromIst(date, time || undefined);
    const ends_at = endDate || endTime ? fromIst(endDate || date, endTime || (time ? undefined : '23:59')) : null;
    if (ends_at && ends_at < starts_at) { setErr('It ends before it starts. Check the end date and time.'); return; }
    setBusy(true);
    try {
      const id = await api.saveEvent({ id: event?.id, title, kind, starts_at, ends_at, all_day: !time, place, map_url: map.trim() || null, details, rsvp_by: rsvpBy || null, to_persons: who === 'some' ? picked : null });
      await reload(); toast(event ? 'Saved.' : 'Planned. Everyone invited gets a notification.'); onClose(); if (!event) go(`events/${id}`);
    } catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  }
  return (
    <Sheet title={event ? 'Edit event.' : 'Plan an event.'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : event ? 'Save' : 'Plan it'}</button></>}>
      <label className="field"><span>What is it?</span><input value={title} maxLength={120} onChange={(x) => setTitle(x.target.value)} placeholder="Ravi and Meera’s wedding" autoFocus /></label>
      <label className="field"><span>Kind</span><select value={kind} onChange={(x) => setKind(x.target.value as EventKind)}>
        {(Object.keys(KIND_LABEL) as EventKind[]).map((k) => <option key={k} value={k}>{KIND_ICON[k]} {KIND_LABEL[k]}</option>)}</select></label>
      <div className="field-row">
        <label className="field"><span>Date</span><input type="date" value={date} onChange={(x) => setDate(x.target.value)} /></label>
        <label className="field"><span>Time (optional)</span><input type="time" value={time} onChange={(x) => setTime(x.target.value)} /></label>
      </div>
      <div className="field-row">
        <label className="field"><span>Ends (optional)</span><input type="date" value={endDate} min={date} onChange={(x) => setEndDate(x.target.value)} /></label>
        <label className="field"><span>End time</span><input type="time" value={endTime} onChange={(x) => setEndTime(x.target.value)} /></label>
      </div>
      <label className="field"><span>Place</span><input value={place} maxLength={200} onChange={(x) => setPlace(x.target.value)} placeholder="Hall or home, and the town" /></label>
      <label className="field"><span>Map link (optional)</span><input value={map} maxLength={500} onChange={(x) => setMap(x.target.value)} placeholder="https://maps.app.goo.gl/…" inputMode="url" /></label>
      <label className="field"><span>Details (optional)</span><textarea rows={4} value={details} maxLength={4000} onChange={(x) => setDetails(x.target.value)} placeholder="Timings, food, what to wear, who to call if you’re lost." /></label>
      <label className="field"><span>Please answer by (optional)</span><input type="date" value={rsvpBy} max={date || undefined} onChange={(x) => setRsvpBy(x.target.value)} /></label>
      <div className="field"><span>Who’s invited</span>
        <div className="seg" role="group" aria-label="Who’s invited">
          <button type="button" aria-pressed={who === 'all'} onClick={() => setWho('all')}>Everyone</button>
          <button type="button" aria-pressed={who === 'some'} onClick={() => setWho('some')}>Choose people</button>
        </div>
      </div>
      {who === 'some' && (
        <div className="ne-pick">
          <input type="search" value={q} onChange={(x) => setQ(x.target.value)} placeholder="Find someone" aria-label="Find someone" />
          <div className="ne-list" role="group" aria-label="People">
            {people.map((p) => <label key={p.id} className={picked.includes(p.id) ? 'on' : ''}><input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />{fullName(p)}</label>)}
          </div>
          <p className="note small">{picked.length} chosen. Only those who have joined can see it and answer; you’re always included.</p>
        </div>
      )}
      {err && <p className="status err">{err}</p>}
    </Sheet>
  );
}
