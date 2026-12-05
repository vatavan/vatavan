import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { FAMILY, PLAN, SHARED } from '../lib/site';

/** Older hosted (Vatavan) sites, until they move to the shared platform: tells admins when the free trial is ending or has
 *  ended. Shared sites and self-hosted sites answer 'active' or null, so nothing shows. Members never see it. */
type Standing = { state: 'trial' | 'active' | 'grace' | 'paused' | null; trial_ends_at?: string | null; grace_ends_at?: string | null; size?: string | null };
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const PLAN_URL = 'https://vatavan.com/#billing';

/** what the banner says, and how loud: calm during the trial, urgent in its last 3 days and after it (null = nothing to show) */
export function planMessage(s: Standing, now = Date.now()): { text: string; urgent: boolean } | null {
  if (s.state === 'trial' && s.trial_ends_at) {
    const left = Math.max(0, Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000));
    const when = left <= 1 ? 'ends tomorrow' : `has ${left} days left`;
    return { text: `Your free trial ${left === 0 ? 'ends today' : when}, until ${day(s.trial_ends_at)}. Choose a plan to keep your family’s website${left <= 3 ? '; if not, on the last day we’ll email you the family’s records and close it' : ''}.`, urgent: left <= 3 };
  }
  if (s.state === 'grace') return { text: s.trial_ends_at && !s.size
    ? `Your free trial ended on ${day(s.trial_ends_at)}. We’re emailing you the family’s records and closing the website.`
    : `Your plan has ended or a payment didn’t go through. Renew by ${day(s.grace_ends_at)} to keep the website; if not, we’ll email you the family’s records and delete it.`, urgent: true };
  if (s.state === 'paused') return { text: 'This website is closing. We’re emailing you the family’s records, then the website is deleted.', urgent: true };
  return null;
}
const HIDE = 'fam.plan.hidden';
const hiddenToday = () => { try { return localStorage.getItem(HIDE) === new Date().toDateString(); } catch { return false; } };

export function PlanBanner() {
  const { isAdmin, api } = useStore();
  const [s, setS] = useState<Standing | null>(null);
  useEffect(() => {
    if (!isAdmin || !api.planStanding) return;
    let gone = false;
    api.planStanding().then((j) => { if (!gone && j) setS(j as Standing); }).catch(() => {});
    return () => { gone = true; };
  }, [isAdmin, api]);
  const [hidden, setHidden] = useState(hiddenToday);
  const msg = isAdmin && s ? planMessage(s, Date.now()) : null;
  if (!msg || (hidden && !msg.urgent)) return null;
  const hide = () => { try { localStorage.setItem(HIDE, new Date().toDateString()); } catch { /* storage off */ } setHidden(true); };
  return (
    <div className={`twostep-banner plan-banner${msg.urgent ? ' urgent' : ''}`} role="status">
      <span>{msg.text}</span>
      <a className="pill small" href={PLAN_URL} target="_blank" rel="noopener">Choose a plan</a>
      {!msg.urgent && <button className="tlink small" onClick={hide} aria-label="Hide until tomorrow">Not now</button>}
    </div>
  );
}

/** Shared sites on the Free plan: tells admins, calmly, what Family adds and where to see it. "Not now" hides it for a week. */
const FREE_HIDE = 'fam.freeplan.hidden';
const freeHidden = () => { try { const v = Number(localStorage.getItem(FREE_HIDE)); return v > Date.now(); } catch { return false; } };
export function FreePlanBanner() {
  const { isAdmin } = useStore();
  const [hidden, setHidden] = useState(freeHidden);
  if (!SHARED || PLAN !== 'free' || !isAdmin || hidden) return null;
  const hide = () => { try { localStorage.setItem(FREE_HIDE, String(Date.now() + 7 * 86_400_000)); } catch { /* storage off */ } setHidden(true); };
  return (
    <div className="twostep-banner plan-banner free" role="status">
      <span><b>{FAMILY} is on the Free plan.</b> Family adds letters, events, AI writing help, tree downloads, colour themes and 10 GB of storage, for ₹999 a year. Everything with a lock comes with it.</span>
      <a className="pill small" href="#/admin/plan">See what Family adds</a>
      <button className="tlink small" onClick={hide} aria-label="Hide for a week">Not now</button>
    </div>
  );
}
