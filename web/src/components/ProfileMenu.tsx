import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { FAMILY, PLAN, SHARED, PLATFORM_DOMAIN } from '../lib/site';
import { PLAN_NAME, isPlan } from '../lib/plans';
import { fullName } from '../lib/format';
import { Avatar } from './common';
import { SITE_NAME, SiteAvatar } from './SiteAdmin';

type Fam = { slug: string; name: string | null; current: boolean; plan?: string };

const PlanTag = ({ plan }: { plan?: string | null }) =>
  isPlan(plan) ? <span className={`plantag ${plan}`}>{PLAN_NAME[plan]}</span> : null;

/**
 * The top-right profile button: who you are, which family's website you're in (and its plan), the other families this
 * login belongs to on Vatavan, and sign out. Each family has its own address, so switching opens that site; you may
 * need to sign in there once.
 */
export function ProfileMenu({ email, siteAdmin, go }: { email: string; siteAdmin: boolean; go: (h: string) => void }) {
  const { api, myId, family, isAdmin } = useStore();
  const [open, setOpen] = useState(false);
  const [fams, setFams] = useState<Fam[]>([]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SHARED || !api.myFamilies) return;
    let alive = true;
    api.myFamilies().then((l) => { if (alive) setFams(l); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  useEffect(() => { const shut = () => setOpen(false); addEventListener('hashchange', shut); return () => removeEventListener('hashchange', shut); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const me = myId ? family.byId.get(myId) : null;
  const who = siteAdmin ? SITE_NAME : me ? fullName(me) : email;
  const base = PLATFORM_DOMAIN;   // never the family's own domain: pbvrfamily.com must not become <slug>.com
  const others = fams.filter((f) => !f.current);
  const pick = (h: string) => { setOpen(false); go(h); };

  return (
    <div className="profmenu" ref={box}>
      <button className={`avbtn${siteAdmin ? ' site' : myId ? ' photo' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-label="Your profile and families" title={email} onClick={() => setOpen(!open)}>
        {siteAdmin ? <SiteAvatar size={32} /> : myId ? <Avatar id={myId} size={40} /> : (email[0] || '?').toUpperCase()}
      </button>
      {open && (
        <div className="profpop" role="menu">
          <div className="profwho">
            <strong>{who}</strong>
            <small>{email}</small>
          </div>
          <div className="profsec">
            <p className="profhd">You’re in</p>
            <div className="proffam current">
              <span className="famdot" aria-hidden="true">{(FAMILY[0] || '?').toUpperCase()}</span>
              <span className="famtxt"><b>{FAMILY}</b><small>{location.host}</small></span>
              <PlanTag plan={PLAN} />
            </div>
            {isAdmin && SHARED && <button role="menuitem" className="profrow" onClick={() => pick('admin/plan')}>Plan and storage</button>}
          </div>
          {SHARED && (
            <div className="profsec">
              <p className="profhd">{others.length ? 'Switch family' : 'Other families'}</p>
              {others.map((f) => (
                <a key={f.slug} role="menuitem" className="proffam" href={`https://${famHost(f, base)}/`}>
                  <span className="famdot" aria-hidden="true">{((f.name || f.slug)[0] || '?').toUpperCase()}</span>
                  <span className="famtxt"><b>{f.name || f.slug}</b><small>{famHost(f, base)}</small></span>
                  <PlanTag plan={f.plan} />
                </a>
              ))}
              {others.length > 0 && <p className="profnote">Each family has its own address. You may need to sign in there once.</p>}
              <a role="menuitem" className="profrow" href={`https://${base}/#start`} target="_blank" rel="noopener">Start another family tree</a>
            </div>
          )}
          <div className="profsec">
            {myId && !siteAdmin && <button role="menuitem" className="profrow" onClick={() => pick('p/' + myId)}>My profile</button>}
            {siteAdmin && <button role="menuitem" className="profrow" onClick={() => pick('admin')}>Admin</button>}
            <button role="menuitem" className="profrow" onClick={() => pick('privacy')}>My privacy</button>
            <button role="menuitem" className="profrow danger" onClick={() => { setOpen(false); api.signOut(); }}>Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** where a family lives: its own domain when it has one (0073: its members sign in there), else <slug>.<base> */
export const famHost = (f: { slug: string; domain?: string | null }, base: string) => (f.domain ? f.domain : `${f.slug}.${base}`);
