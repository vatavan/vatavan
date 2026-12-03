import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { API_URL } from '../lib/site';

/** Hosted (Vatavan) sites: tells admins when the free trial is ending or has ended, with a way to choose a plan.
 *  Self-hosted sites get state null from their own helper, so nothing shows. Members never see it. */
type Standing = { state: 'trial' | 'active' | 'grace' | 'paused' | null; trial_ends_at?: string | null; grace_ends_at?: string | null };
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const PLAN_URL = 'https://vatavan.com/#billing';

/** what the banner says, and how loud: calm during the trial, urgent in its last 3 days and after it (null = nothing to show) */
export function planMessage(s: Standing, now = Date.now()): { text: string; urgent: boolean } | null {
  if (s.state === 'trial' && s.trial_ends_at) {
    const left = Math.max(0, Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000));
    const when = left <= 1 ? 'ends tomorrow' : `has ${left} days left`;
    return { text: `Your free trial ${left === 0 ? 'ends today' : when}, until ${day(s.trial_ends_at)}. Choose a plan to keep your family’s website.`, urgent: left <= 3 };
  }
  if (s.state === 'grace') return { text: `Your free trial ended on ${day(s.trial_ends_at)}. Choose a plan by ${day(s.grace_ends_at)} to keep the website open for the family.`, urgent: true };
  if (s.state === 'paused') return { text: 'Your free trial has ended. Choose a plan to keep the website open for the family.', urgent: true };
  return null;
}
const HIDE = 'fam.plan.hidden';
const hiddenToday = () => { try { return localStorage.getItem(HIDE) === new Date().toDateString(); } catch { return false; } };

export function PlanBanner() {
  const { isAdmin } = useStore();
  const [s, setS] = useState<Standing | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let gone = false;
    fetch(`${API_URL}/standing`).then((r) => r.json()).then((j) => { if (!gone) setS(j); }).catch(() => {});
    return () => { gone = true; };
  }, [isAdmin]);
  const [hidden, setHidden] = useState(hiddenToday);
  const msg = isAdmin && s ? planMessage(s) : null;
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
