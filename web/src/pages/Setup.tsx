import { useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { fullName } from '../lib/format';
import { checkSheet, importPayload, type SheetRecords } from '../lib/sheet';
import { PACK_LIST, PACKS, familyCommunity, isCommunity, type CommunityId, type FestivalGroup } from '../lib/community';
import { FestivalPicker } from '../components/FestivalPicker';
import { MENUS } from '../lib/community/menus';
import { COLOURS, STYLES, THEME_LABEL, type Theme } from '../lib/types';
import { familyTheme } from '../lib/theme';
import { HelpTip } from '../components/Help';
import { GuideVideos, SheetGuide } from '../components/SheetGuide';
import { revealIn } from '../lib/scroll';
import { DOMAIN, FAMILY, SHARED } from '../lib/site';
import { APP_ICON_LINE, APP_ICON_NAME, appIconFor, iconsFor, traditionIcon, type AppIcon } from '../lib/appicon';

const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** #/setup — the admin's starting place: the family sheet, who you are, traditions, menus and look, then the rest. */
export function Setup() {
  const { api, snap, family, isAdmin, myId, reload, toast } = useStore();
  if (!isAdmin) return (
    <div className="wrap narrow"><section className="hero-r reveal">
      <p className="eyebrow">Set up your family</p>
      <h2 className="headline">For the family admin.</h2>
      <p className="subhead">Only an admin can set up the family. If something needs changing, ask them in Family notes or Letters.</p>
    </section></div>
  );
  const people = snap.persons.length;
  const joinedOthers = snap.joined.some((p) => p !== myId);
  const info = snap.info;
  const steps = [
    { done: people > 0, label: 'Family tree' },
    { done: !!myId && family.byId.has(myId), label: 'Who you are' },
    { done: !!info?.community, label: 'Traditions' },
    { done: !!info?.theme, label: 'Look' },
    { done: !!info?.about?.trim(), label: 'Family story' },
    { done: snap.invited.length > 0 || joinedOthers, label: 'Invite relatives' },
  ];
  const left = steps.filter((s) => !s.done).length;
  return (
    <div className="wrap narrow setup">
      <section className="hero-r reveal">
        <p className="eyebrow">Set up your family</p>
        <h2 className="headline">{left ? 'Let’s set up your family.' : 'Your family is set up.'}<HelpTip sections={['admin']} /></h2>
        <p className="subhead">{left ? `${plural(left, 'step')} to go. Do them in any order, and come back any time.` : 'Everything here can still be changed later.'}</p>
        <ol className="setup-steps" aria-label="Progress">
          {steps.map((s) => <li key={s.label} className={s.done ? 'done' : ''}><span aria-hidden="true">{s.done ? '✓' : ''}</span>{s.label}</li>)}
        </ol>
      </section>
      <TreeImport people={people} locked={joinedOthers} onDone={reload} />
      {people > 0 && <WhoAmI />}
      {SHARED && <FamilyName />}
      <Look />
      <section className="section setup-card">
        <h3>The rest.</h3>
        <ul className="setup-links">
          <li><a href="#/">Write the family story and add photos</a><span className="muted"> · on Home, under Story</span></li>
          <li><a href="#/admin/invite">Invite relatives</a><span className="muted"> · by email or WhatsApp; they claim their own profile</span></li>
          <li><a href="#/privacy">Turn on 2-step sign-in</a><span className="muted"> · needed for admin tools after 7 days</span></li>
          <li><a href="#/tree">Look at the tree</a><span className="muted"> · add or correct anyone on their profile</span></li>
        </ul>
      </section>
    </div>
  );

}

function TreeImport({ people, locked, onDone }: { people: number; locked: boolean; onDone: () => Promise<void> }) {
  const { api, toast } = useStore();
  const [rec, setRec] = useState<SheetRecords | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(''); setRec(null); setName(f.name); setBusy(true);
    try { setRec(await checkSheet(f)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const add = async () => {
    if (!rec) return;
    setBusy(true); setErr('');
    try {
      const r = await api.importFamily(importPayload(rec));
      await onDone();
      setRec(null);
      toast(`Added ${plural(r.people, 'person', 'people')} to the tree.`);
    } catch (e) { setErr(friendly(e)); } finally { setBusy(false); }
  };
  return (
    <section className="section setup-card">
      <h3>Your family tree.</h3>
      {people > 0 && <p className="note">The tree has {plural(people, 'person', 'people')}.{locked ? ' Relatives have joined, so add or correct people on their profiles now.' : ' You can upload the sheet again to correct it; it adds and updates, and never removes anyone.'}</p>}
      <div className="setup-ways">
        <a className="setup-way" href="#/build"><b>Build it here</b><span>Start with yourself, then tap + to add parents, husband or wife, children, brothers and sisters.</span></a>
        {!locked && <button type="button" className="setup-way" onClick={() => revealIn(document.getElementById('sheet'))}><b>Use a spreadsheet</b><span>Quicker for a big family. Fill in our template and upload it below.</span></button>}
      </div>
      <p className="note">Not sure which suits you? Each guide takes 30 seconds.</p>
      <GuideVideos />
      {!locked && <div id="sheet">
        <ol className="setup-how">
          <li>Download the sheet and fill it in: one row per person, with their father, mother and husband or wife. The spreadsheet guide above shows how.
            <SheetGuide video={false} /></li>
          <li>Leave out phone numbers, emails and addresses. Each person adds their own after they join and agree.</li>
          <li>Upload it here. We check it first and show you what we found before anything is added.</li>
        </ol>
        <label className="dropzone">
          <input ref={input} type="file" accept=".xlsx,.csv" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
          <span>{busy && !rec ? 'Reading the sheet…' : name ? `Choose another sheet (${name})` : 'Choose your family sheet (.xlsx or .csv)'}</span>
        </label>
        <p className="muted small">The file stays on this device. Only the people and family links in it are saved to your family’s private website.</p>
      </div>}
      {err && <p className="setup-err" role="alert">{err}</p>}
      {rec && (
        <div className="sheetcheck" aria-live="polite">
          <p><b>{plural(rec.persons.length, 'person', 'people')}</b>, {plural(rec.links.length, 'parent link')}, {plural(rec.partners.length, 'couple')} and {plural(rec.fields.length, 'detail')}.</p>
          {rec.problems.length > 0 && <>
            <p className="setup-err">Please fix {rec.problems.length === 1 ? 'this' : `these ${rec.problems.length} things`} in the sheet, then upload it again:</p>
            <ul className="problems">{rec.problems.slice(0, 30).map((p) => <li key={p}>{p}</li>)}</ul>
            {rec.problems.length > 30 && <p className="muted">…and {rec.problems.length - 30} more.</p>}
          </>}
          {rec.notes.length > 0 && <details><summary>Good to know ({rec.notes.length})</summary><ul>{rec.notes.map((n) => <li key={n}>{n}</li>)}</ul></details>}
          {!rec.problems.length && <div className="ctas left">
            <button className="pill" disabled={busy} onClick={add}>{busy ? 'Adding…' : `Add ${plural(rec.persons.length, 'person', 'people')} to the tree`}</button>
            <button className="tlink" disabled={busy} onClick={() => setRec(null)}>Cancel</button>
          </div>}
        </div>
      )}
    </section>
  );
}

function WhoAmI() {
  const { api, snap, family, myId, reload, toast } = useStore();
  const linked = !!myId && family.byId.has(myId);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const joined = useMemo(() => new Set(snap.joined), [snap.joined]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return snap.persons.filter((p) => p.is_living && !joined.has(p.id) && fullName(p).toLowerCase().includes(t)).slice(0, 8);
  }, [q, joined, snap.persons]);
  const pick = async (id: string) => {
    setBusy(true);
    try { await api.linkMe(id); await reload(); toast('Done. You’re in the tree now.'); } catch (e) { toast(friendly(e)); } finally { setBusy(false); }
  };
  return (
    <section className="section setup-card">
      <h3>Which one is you?</h3>
      {linked ? <p className="note">You’re <a href={`#/p/${myId}`}>{fullName(family.byId.get(myId!))}</a> in the tree. Relationship words (who is whose aunt, cousin…) are shown from your place.</p> : <>
        <p className="note">If you’re in the tree, find yourself so the site can show how everyone is related to you. Skip this if you’re setting it up for someone else.</p>
        <input className="input" type="search" placeholder="Type your name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Your name" />
        {hits.length > 0 && <ul className="pickpeople">{hits.map((p) => (
          <li key={p.id}><button className="btn" disabled={busy} onClick={() => pick(p.id)}>{fullName(p)}{p.birth_year ? ` · ${p.birth_year}` : ''}</button></li>
        ))}</ul>}
        {q.trim().length >= 2 && !hits.length && <p className="muted small">No one by that name who hasn’t joined yet.</p>}
      </>}
    </section>
  );
}

/** The family's name, apart from its web address (0089): the site's title, the sender of its emails, the app's name. */
function FamilyName() {
  const { api, toast } = useStore();
  const [name, setName] = useState(FAMILY);
  const [saved, setSaved] = useState(FAMILY);
  const [busy, setBusy] = useState(false);
  const tidy = name.trim().replace(/\s+/g, ' ');
  const save = async () => {
    setBusy(true);
    try {
      const n = await api.setFamilyName(tidy);
      setName(n); setSaved(n);
      toast('Saved. Everyone sees the new name within a minute (reload the page to see it here).');
    } catch (e) { toast(friendly(e)); } finally { setBusy(false); }
  };
  return (
    <section className="section setup-card">
      <h3>Family name.</h3>
      <p className="note">What your family calls itself. It’s the name at the top of the site, on emails and under the app icon. Your web address, {DOMAIN}, stays as it is.</p>
      <label className="field"><span>Family name</span>
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="For example, Kizhakkencherry Gramam" />
        <small>2 to 60 letters.</small>
      </label>
      <button className="btn" disabled={busy || tidy.length < 2 || tidy === saved} onClick={save}>{busy ? 'Saving…' : 'Save name'}</button>
    </section>
  );
}

function Look() {
  const { api, snap, reload, toast } = useStore();
  const info = snap.info;
  const [community, setCommunity] = useState<CommunityId>(isCommunity(info?.community) ? info!.community as CommunityId : familyCommunity());
  const [menus, setMenus] = useState<boolean>(!!info?.menu_lang && info.menu_lang !== 'en');
  const [theme, setTheme] = useState<Theme>((info?.theme as Theme) || familyTheme());
  const packFest = (c: CommunityId) => PACKS[c].festivals as FestivalGroup[];
  const [fest, setFest] = useState<FestivalGroup[]>((info?.festivals?.length ? info.festivals : packFest(community)) as FestivalGroup[]);
  const [festTouched, setFestTouched] = useState(!!info?.festivals?.length);
  // the app icon follows the traditions until the admin picks one (0076)
  const [icon, setIcon] = useState<AppIcon>(appIconFor(community, info?.app_icon));
  const [busy, setBusy] = useState(false);
  const pack = PACKS[community];
  const hasMenus = pack.lang !== 'en' && pack.lang in MENUS;
  const save = async () => {
    setBusy(true);
    try {
      await api.saveFamilyInfo({ community, theme, menu_lang: hasMenus && menus ? pack.lang : null, festivals: festTouched && fest.length ? fest : null, app_icon: icon === traditionIcon(community) ? null : icon });
      await reload();
      toast('Saved. Everyone who hasn’t chosen their own sees this.');
    } catch (e) { toast(friendly(e)); } finally { setBusy(false); }
  };
  return (
    <section className="section setup-card">
      <h3>Traditions, language and look.</h3>
      <p className="note">The family’s defaults. Married-in relatives and anyone else can still pick their own under Theme in the menu.</p>
      <label className="field"><span>Traditions</span>
        <select className="input" value={community} onChange={(e) => { const c = e.target.value as CommunityId; setCommunity(c); if (!festTouched) setFest(packFest(c)); if (icon === traditionIcon(community)) setIcon(traditionIcon(c)); }}>
          {PACK_LIST.map((p) => <option key={p.id} value={p.id}>{p.id === 'english' || p.native === p.name ? p.name : `${p.name} · ${p.native}`}{p.draft ? ' (first draft)' : ''}</option>)}
        </select>
        <small>Family words ({pack.labels.gothram.toLowerCase() !== 'gothram' ? pack.labels.gothram : 'gothram'}, aunts and uncles…), the calendar and festivals follow this.</small>
      </label>
      <p className="themelabel">Which festivals does your family keep?</p>
      <p className="note small">Tick all that apply: many families keep more than one. This decides what the calendar, greeting cards and reminders show. It doesn’t record anyone’s faith, and each person can change it for themselves under Theme.</p>
      <FestivalPicker value={fest} onChange={(v) => { setFest(v); setFestTouched(true); }} />
      <p className="themelabel">Colour</p>
      <div className="swatches" role="radiogroup" aria-label="Colour">
        {COLOURS.map((t) => <button key={t} role="radio" aria-checked={theme === t} title={THEME_LABEL[t]} aria-label={THEME_LABEL[t]}
          className={`swatch sw-${t}${theme === t ? ' on' : ''}`} onClick={() => setTheme(t)} />)}
      </div>
      <p className="themelabel">Style</p>
      <div className="styles" role="radiogroup" aria-label="Style">
        {STYLES.map((t) => <button key={t} role="radio" aria-checked={theme === t} className={`stylecard st-${t}${theme === t ? ' on' : ''}`} onClick={() => setTheme(t)}>
          <i aria-hidden="true" /><span>{THEME_LABEL[t]}</span></button>)}
      </div>
      <p className="themelabel">App icon</p>
      <p className="note small">What everyone’s phone shows when they add the family website to the home screen. The first ones suit your traditions; pick any.</p>
      <div className="appicons" role="radiogroup" aria-label="App icon">
        {iconsFor(community).map((s) => (
          <button key={s} role="radio" aria-checked={icon === s} className={`appicon${icon === s ? ' on' : ''}`} onClick={() => setIcon(s)} title={APP_ICON_LINE[s]}>
            <img src={`/icons/${s}/icon-192.png`} alt="" width="56" height="56" loading="lazy" />
            <span>{APP_ICON_NAME[s]}{s === traditionIcon(community) ? <small>Your traditions’</small> : null}</span>
          </button>
        ))}
      </div>
      <p className="note small">{APP_ICON_LINE[icon]}. Phones that already have the app show the new icon once it’s added to the home screen again.</p>
      <div className="ctas left"><button className="pill" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save for the family'}</button></div>
    </section>
  );
}

