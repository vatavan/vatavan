import { useState } from 'react';
import { useStore } from '../lib/store';
import { firstName, fullName } from '../lib/format';
import { go } from './common';
import { EditPersonSheet } from './Sheets';
import { SuggestCorrection } from './Help';

/**
 * Home: "Is this right about you?" The tree's facts about the signed-in person, with Looks right / Fix it.
 * Relatives who ignore "join our website" usually answer a question about themselves, so invitations ask exactly
 * this (lib/invite.ts inviteMessage) and this card is the first thing they see. Kept per device in localStorage:
 * "ok" once confirmed, or a time before which it stays hidden ("Later" = a week).
 */
const KEY = (id: string) => `fam.checked.${id}`;
const WEEK = 7 * 864e5;

export function CheckDetails() {
  const { family, myId, canEditTree, amMinor } = useStore();
  const [state, setState] = useState<'ask' | 'thanks' | 'hidden'>(() => {
    if (!myId) return 'hidden';
    try { const v = localStorage.getItem(KEY(myId)); return !v || (v !== 'ok' && +v < Date.now()) ? 'ask' : 'hidden'; } catch { return 'hidden'; }
  });
  const [fix, setFix] = useState(false);
  const p = myId ? family.byId.get(myId) : null;
  if (!myId || !p || state === 'hidden') return null;
  const save = (v: string) => { try { localStorage.setItem(KEY(myId), v); } catch { /* storage off */ } };
  const ids = (m: Map<string, string[]>) => m.get(myId) || [];
  const sibs = [...new Set(ids(family.parents).flatMap((x) => family.children.get(x) || []))].filter((x) => x !== myId);
  const names = (list: string[]) => list.map((id) => (
    <a key={id} href={`#/p/${id}`} className="chk-name">{fullName(family.byId.get(id))}</a>
  ));
  const spouseWord = p.gender === 'f' ? 'Husband' : p.gender === 'm' ? 'Wife' : 'Husband or wife';
  const rows: [string, JSX.Element | string][] = [
    ['Your name', fullName(p)],
    ['Born', p.birth_year ? String(p.birth_year) : 'Not recorded yet'],
    ['Parents', ids(family.parents).length ? <>{names(ids(family.parents))}</> : 'Not recorded yet'],
  ];
  if (ids(family.spouses).length) rows.push([spouseWord, <>{names(ids(family.spouses))}</>]);
  if (ids(family.children).length) rows.push(['Children', <>{names(ids(family.children))}</>]);
  if (sibs.length) rows.push(['Brothers and sisters', <>{names(sibs)}</>]);
  const close = [...ids(family.parents), ...ids(family.spouses), ...ids(family.children)];

  if (state === 'thanks') return (
    <section className="section">
      <div className="gap-card chk-card">
        <h3 className="sec-title">Thank you.</h3>
        <p>{close.length ? 'While you’re here, check your close family’s pages too. Tap a name:' : 'You can come back to your page any time from the menu.'}</p>
        {close.length > 0 && <p className="chk-list">{names(close)}</p>}
        <div className="ctas left"><button className="tlink small nochev" onClick={() => setState('hidden')}>Close</button></div>
      </div>
    </section>
  );

  return (
    <section className="section">
      <div className="gap-card chk-card">
        <h3 className="sec-title">Is this right about you, {firstName(p)}?</h3>
        <p className="note">This is what the family tree says. It takes a minute to check.</p>
        <dl className="chk-rows">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="ctas left">
          <button className="pill small" onClick={() => { save('ok'); setState('thanks'); }}>Yes, that’s right</button>
          {canEditTree(myId) && !amMinor
            ? <button className="pill small ghost" onClick={() => setFix(true)}>Fix my details</button>
            : <button className="pill small ghost" onClick={() => go('p/' + myId)}>Something’s wrong</button>}
          <button className="tlink small nochev" onClick={() => { save(String(Date.now() + WEEK)); setState('hidden'); }}>Later</button>
        </div>
        <p className="note small">Someone missing, or a parent or child wrong? <SuggestCorrection id={myId} /></p>
      </div>
      {fix && <EditPersonSheet id={myId} onClose={() => setFix(false)} />}
    </section>
  );
}
