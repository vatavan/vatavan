import { useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { firstName, fullName, lifespan } from '../lib/format';
import type { PersonInput, RelativeKind } from '../lib/types';
import { Avatar, go } from '../components/common';
import { AddRelativeSheet, PersonFields, blankPerson, checkPerson } from '../components/Sheets';
import { HelpTip } from '../components/Help';
import { GuideVideo, SheetGuide } from '../components/SheetGuide';

type Adding = { kind: RelativeKind; gender?: string } | null;

/** a new person's id, the same shape the database gives one (10 hex characters) */
export const newPersonId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');

/** what the builder offers around one person: which add buttons make sense right now */
export function buildChoices(parents: string[], spouses: string[], gender: (id: string) => string) {
  const hasFather = parents.some((p) => gender(p) === 'm');
  const hasMother = parents.some((p) => gender(p) === 'f');
  return {
    father: parents.length < 2 && !hasFather,
    mother: parents.length < 2 && !hasMother,
    sibling: parents.length > 0,
    spouse: true,
    child: true,
    otherParentFor: spouses[0] || null,
  };
}

/** #/build[/<id>] — build the tree by tapping: start with yourself, then add parents, partners, children, brothers and sisters. */
export function Build({ id }: { id?: string }) {
  const { snap, family, isAdmin, isSteward, myId } = useStore();
  const [adding, setAdding] = useState<Adding>(null);

  if (!snap.persons.length) return isAdmin ? <StartTree /> : (
    <div className="wrap narrow"><section className="hero-r reveal">
      <p className="eyebrow">Build the tree</p>
      <h2 className="headline">The tree is empty for now.</h2>
      <p className="subhead">The family admin starts the tree. Once they have, stewards can help add people here.</p>
    </section></div>
  );
  if (!isSteward) return (
    <div className="wrap narrow"><section className="hero-r reveal">
      <p className="eyebrow">Build the tree</p>
      <h2 className="headline">For the admin and stewards.</h2>
      <p className="subhead">Only the family admin and stewards add people to the tree. You can correct your own and your close family’s details on their profiles.</p>
      <div className="ctas left"><a className="pill" href="#/tree">See the tree</a></div>
    </section></div>
  );

  const focus = (id && family.byId.has(id) && id) || (myId && family.byId.has(myId) && myId) || family.root || snap.persons[0].id;
  const p = family.byId.get(focus)!;
  const parents = family.parents.get(focus) || [];
  const spouses = family.spouses.get(focus) || [];
  const kids = family.children.get(focus) || [];
  const siblings = [...new Set(parents.flatMap((x) => family.children.get(x) || []))].filter((x) => x !== focus);
  const gender = (x: string) => family.byId.get(x)?.gender || '';
  const can = buildChoices(parents, spouses, gender);
  const gens = family.maxGen ? family.maxGen + 1 : 1;
  const name = firstName(p);

  return (
    <div className="wrap build">
      <section className="hero-r reveal">
        <p className="eyebrow">Build the tree</p>
        <h2 className="headline">Build your family tree.<HelpTip sections={['admin']} /></h2>
        <p className="subhead">Tap <b>+</b> to add someone to {name}. Tap any person to move to them and keep going: up to the grandparents, down to the grandchildren.</p>
        <details className="guide-toggle"><summary>Watch how it works (30 seconds)</summary><GuideVideo which="build" /></details>
        <p className="bld-count">{snap.persons.length.toLocaleString('en-IN')} {snap.persons.length === 1 ? 'person' : 'people'} · {gens} {gens === 1 ? 'generation' : 'generations'}</p>
      </section>

      <div className="bld" aria-label={`${fullName(p)} and their close family`}>
        <BuildRow label="Parents">
          {parents.map((x) => <Card key={x} id={x} />)}
          {can.father && <Plus label="Add father" onClick={() => setAdding({ kind: 'parent', gender: 'm' })} />}
          {can.mother && <Plus label="Add mother" onClick={() => setAdding({ kind: 'parent', gender: 'f' })} />}
        </BuildRow>
        <div className="bld-line" aria-hidden="true" />
        <BuildRow label={`${name} and ${spouses.length ? (spouses.length > 1 ? 'partners' : 'partner') : 'partner'}`} mid>
          <Card id={focus} focus />
          {spouses.map((x) => <Card key={x} id={x} />)}
          <Plus label={spouses.length ? 'Add another husband or wife' : 'Add husband or wife'} onClick={() => setAdding({ kind: 'spouse', gender: p.gender === 'm' ? 'f' : p.gender === 'f' ? 'm' : '' })} />
        </BuildRow>
        <div className="bld-line" aria-hidden="true" />
        <BuildRow label="Children">
          {kids.map((x) => <Card key={x} id={x} />)}
          <Plus label="Add son" onClick={() => setAdding({ kind: 'child', gender: 'm' })} />
          <Plus label="Add daughter" onClick={() => setAdding({ kind: 'child', gender: 'f' })} />
        </BuildRow>
        <BuildRow label="Brothers and sisters">
          {siblings.map((x) => <Card key={x} id={x} />)}
          {can.sibling
            ? <><Plus label="Add brother" onClick={() => setAdding({ kind: 'sibling', gender: 'm' })} /><Plus label="Add sister" onClick={() => setAdding({ kind: 'sibling', gender: 'f' })} /></>
            : <p className="muted small bld-hint">Add {name}’s father or mother first, then brothers and sisters.</p>}
        </BuildRow>
      </div>

      <section className="section setup-card">
        <h3>When you’re done.</h3>
        <ul className="setup-links">
          <li><a href="#/tree">See the whole tree</a><span className="muted"> · everyone you’ve added, by generation</span></li>
          <li><a href={`#/p/${focus}`}>Open {name}’s profile</a><span className="muted"> · add dates, places and traditions</span></li>
          {isAdmin && <li><a href="#/setup">Back to Set up your family</a><span className="muted"> · traditions, look and invitations</span></li>}
        </ul>
      </section>

      {adding && <AddRelativeSheet id={focus} initialKind={adding.kind} initialGender={adding.gender} onClose={() => setAdding(null)} onAdded={() => setAdding(null)} />}
    </div>
  );
}

function BuildRow({ label, mid, children }: { label: string; mid?: boolean; children: React.ReactNode }) {
  return (
    <section className={`bld-row${mid ? ' mid' : ''}`}>
      <h3 className="bld-label">{label}</h3>
      <div className="bld-cards">{children}</div>
    </section>
  );
}

function Card({ id, focus }: { id: string; focus?: boolean }) {
  const { family, myId } = useStore();
  const p = family.byId.get(id); if (!p) return null;
  const life = lifespan(p);
  const body = <>
    <Avatar id={id} size={40} />
    <span className="bld-name">{fullName(p)}{id === myId && <span className="bld-you"> · you</span>}</span>
    {life && <span className="bld-life">{life}</span>}
  </>;
  return focus
    ? <div className="bld-card focus" aria-current="true">{body}</div>
    : <button type="button" className="bld-card" onClick={() => go('build/' + id)} title={`Move to ${fullName(p)}`}>{body}</button>;
}

function Plus({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="bld-plus" onClick={onClick}><span aria-hidden="true">+</span>{label}</button>;
}

/** an empty tree: the admin adds the first person, usually themselves */
function StartTree() {
  const { api, reload, toast } = useStore();
  const [v, setV] = useState<PersonInput>(blankPerson());
  const [me, setMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    const bad = checkPerson(v); if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    const id = newPersonId();
    try {
      await api.importFamily({ persons: [{
        id, given_name: v.given_name.trim(), surname: v.surname.trim(), birth_surname: v.birth_surname.trim(), gender: v.gender,
        birth_year: v.birth_year, is_living: v.is_living, death_date: v.is_living ? null : v.death_date,
        sort_key: v.birth_year ? `${v.birth_year}.500` : null,
      }], links: [], partners: [], fields: [] });
      if (me && v.is_living) await api.linkMe(id);
      await reload();
      toast(`${v.given_name.trim()} added. Now add the family around them.`);
      go('build/' + id);
    } catch (e) { setErr(friendly(e)); } finally { setBusy(false); }
  }
  return (
    <div className="wrap narrow build">
      <section className="hero-r reveal">
        <p className="eyebrow">Build the tree</p>
        <h2 className="headline">Start with one person.</h2>
        <p className="subhead">Most people start with themselves. Then you add parents, husband or wife, children, brothers and sisters, one tap at a time.</p>
        <details className="guide-toggle"><summary>Watch how it works (30 seconds)</summary><GuideVideo which="build" /></details>
      </section>
      <section className="section setup-card">
        <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <PersonFields v={v} set={setV} />
          <div className="full"><label className="toggle-inline"><input type="checkbox" checked={me && v.is_living} disabled={!v.is_living} onChange={(e) => setMe(e.target.checked)} /> This is me</label>
            <div className="note">Untick to start with someone else, such as the eldest ancestor you know.</div></div>
          <div className="full ctas left">
            <button className="pill" type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add and continue'}</button>
            {err && <span className="setup-err" role="alert">{err}</span>}
          </div>
        </form>
      </section>
      <section className="section setup-card">
        <h3>Have a big family?</h3>
        <p className="note">A spreadsheet can be quicker for dozens of people. Fill in our template and upload it on <a href="#/setup">Set up your family</a>.</p>
        <SheetGuide compact />
      </section>
    </div>
  );
}
