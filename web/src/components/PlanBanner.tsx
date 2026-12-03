import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { API_URL } from '../lib/site';

/** Hosted (Vatavan) sites: tells admins when the free trial is ending or has ended, with a way to choose a plan.
 *  Self-hosted sites get state null from their own helper, so nothing shows. Members never see it. */
type Standing = { state: 'trial' | 'active' | 'grace' | 'paused' | null; trial_ends_at?: string | null; grace_ends_at?: string | null };
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const PLAN_URL = 'https://vatavan.com/#billing';

export function planMessage(s: Standing, now = Date.now()): string | null {
  if (s.state === 'trial' && s.trial_ends_at) {
    const left = Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000);
    return left <= 3 ? `Your free trial ends on ${day(s.trial_ends_at)}. Choose a plan to keep your family’s website.` : null;
  }
  if (s.state === 'grace') return `Your free trial ended on ${day(s.trial_ends_at)}. Choose a plan by ${day(s.grace_ends_at)} to keep the website open for the family.`;
  if (s.state === 'paused') return 'Your free trial has ended. Choose a plan to keep the website open for the family.';
  return null;
}

export function PlanBanner() {
  const { isAdmin } = useStore();
  const [s, setS] = useState<Standing | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let gone = false;
    fetch(`${API_URL}/standing`).then((r) => r.json()).then((j) => { if (!gone) setS(j); }).catch(() => {});
    return () => { gone = true; };
  }, [isAdmin]);
  const msg = isAdmin && s ? planMessage(s) : null;
  if (!msg) return null;
  return (
    <div className={`twostep-banner${s?.state === 'trial' ? '' : ' urgent'}`} role="status">
      <span>{msg}</span>
      <a className="pill small" href={PLAN_URL} target="_blank" rel="noopener">Choose a plan</a>
    </div>
  );
}
