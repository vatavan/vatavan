import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { LIMITS, SIZE_NAME, outgrown, sizeFor, type Size } from '../lib/plans';
type Fit = Size | 'bigger';

/** Hosted (Vatavan) sites: tells admins when the free trial is ending or has ended, with a way to choose a plan.
 *  Self-hosted sites get state null from their own helper, so nothing shows. Members never see it. */
type Standing = { state: 'trial' | 'active' | 'grace' | 'paused' | null; trial_ends_at?: string | null; grace_ends_at?: string | null; size?: Size | null };
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const PLAN_URL = 'https://vatavan.com/#billing';

/** link to the plan page, with the size that fits (only the word, never the count) */
export const planUrl = (size?: Fit | null) => (size && size !== 'bigger' ? `${PLAN_URL}?size=${size}` : PLAN_URL);

/** what the banner says, and how loud: calm during the trial, urgent in its last 3 days and after it (null = nothing to show).
 *  `living` = living people in the tree, counted here in the browser. */
export function planMessage(s: Standing, now = Date.now(), living = 0): { text: string; urgent: boolean; size: Fit | null } | null {
  const fits = sizeFor(living);
  const fitsText = fits === 'bigger' ? ` With ${living} living people, write to hello@vatavan.com for a plan.` : ` With ${living} living people, your family fits ${SIZE_NAME[fits]}.`;
  if (s.state === 'trial' && s.trial_ends_at) {
    const left = Math.max(0, Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000));
    const when = left <= 1 ? 'ends tomorrow' : `has ${left} days left`;
    return { text: `Your free trial ${left === 0 ? 'ends today' : when}, until ${day(s.trial_ends_at)}.${living ? fitsText : ''} Choose a plan to keep your family’s website${left <= 3 ? '; if not, on the last day we’ll email you the family’s records and close it' : ''}.`, urgent: left <= 3, size: fits };
  }
  if (s.state === 'active') {
    const need = outgrown(s.size, living);
    if (!need) return null;
    return { text: need === 'bigger'
      ? `Your family has grown past the Clan plan (${LIMITS.clan} living people; you have ${living}). Write to hello@vatavan.com and we’ll find the right plan. Nothing changes until then.`
      : `Your family has grown past the ${SIZE_NAME[s.size!]} plan (${LIMITS[s.size!]} living people; you have ${living}). Choose ${SIZE_NAME[need]} before your next renewal. Nothing changes until then.`, urgent: false, size: need };
  }
  if (s.state === 'grace') return { text: s.trial_ends_at && !s.size
    ? `Your free trial ended on ${day(s.trial_ends_at)}. We’re emailing you the family’s records and closing the website.`
    : `Your plan has ended or a payment didn’t go through. Renew by ${day(s.grace_ends_at)} to keep the website open for the family.`, urgent: true, size: s.size ?? fits };
  if (s.state === 'paused') return { text: s.size ? 'Your plan has ended. Renew to keep the website open for the family.' : 'Your free trial has ended. Choose a plan to keep the website open for the family.', urgent: true, size: s.size ?? fits };
  return null;
}
const HIDE = 'fam.plan.hidden';
const hiddenToday = () => { try { return localStorage.getItem(HIDE) === new Date().toDateString(); } catch { return false; } };

export function PlanBanner() {
  const { isAdmin, snap, api } = useStore();
  const living = snap.persons.filter((p) => p.is_living).length;
  const [s, setS] = useState<Standing | null>(null);
  useEffect(() => {
    if (!isAdmin || !api.planStanding) return;
    let gone = false;
    api.planStanding().then((j) => { if (!gone && j) setS(j as Standing); }).catch(() => {});
    return () => { gone = true; };
  }, [isAdmin, api]);
  const [hidden, setHidden] = useState(hiddenToday);
  const msg = isAdmin && s ? planMessage(s, Date.now(), living) : null;
  if (!msg || (hidden && !msg.urgent)) return null;
  const hide = () => { try { localStorage.setItem(HIDE, new Date().toDateString()); } catch { /* storage off */ } setHidden(true); };
  return (
    <div className={`twostep-banner plan-banner${msg.urgent ? ' urgent' : ''}`} role="status">
      <span>{msg.text}</span>
      <a className="pill small" href={planUrl(msg.size)} target="_blank" rel="noopener">{msg.size && msg.size !== 'bigger' && s?.state === 'active' ? `Choose ${SIZE_NAME[msg.size]}` : 'Choose a plan'}</a>
      {!msg.urgent && <button className="tlink small" onClick={hide} aria-label="Hide until tomorrow">Not now</button>}
    </div>
  );
}
