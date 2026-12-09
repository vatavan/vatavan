import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import type { FamilyHealth } from '../lib/api';
import { gapsNear } from '../lib/gaps';
import { PAID } from '../lib/site';
import { PlanGate } from './PlanGate';

/**
 * Admin → To do: is the family website working? Counts only (family_health(), 0078), plus what the tree itself says
 * (relatives never invited, gaps). Each number comes with the one thing that moves it.
 */
export function FamilyHealthPanel() {
  const { api, family, myId, isAdmin, fieldsOf } = useStore();
  const [h, setH] = useState<FamilyHealth | null>(null);
  useEffect(() => { if (isAdmin && PAID) api.familyHealth().then(setH).catch(() => setH(null)); }, [api, isAdmin]);
  if (isAdmin && !PAID) return <PlanGate what="Family health" compact />;   // the Family plan (0081)
  if (!isAdmin || !h) return null;
  const year = new Date().getFullYear();
  const adults = h.living_adults, notAsked = h.not_invited;
  const single = (id: string) => ['single', 'widowed'].includes(String(fieldsOf(id).marital_status?.value || ''));
  const start = myId || family.root;
  const gaps = start ? gapsNear(family, start, { year, single, limit: 500 }).length : 0;
  const stuck = h.never_signed_in + h.invites_waiting;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const tiles: [string, string, string][] = [
    ['Joined', `${h.members} of ${adults}`, `${pct(h.members, adults)}% of living adults have an account.`],
    ['This week', String(h.active_7d), `${pct(h.active_7d, h.members)}% of members visited in the last 7 days (${h.active_30d} this month).`],
    ['Stuck at sign-in', String(stuck), stuck ? 'Asked for a sign-in email or got an invitation, but never got in. Send them the “check your details” note, once.' : 'Nobody is stuck. 🎉'],
    ['Never invited', String(notAsked), notAsked ? 'Living adults with no invitation. Open their page and choose Ask on WhatsApp: no email needed.' : 'Everyone has been asked.'],
    ['Gaps in the tree', String(gaps), gaps ? 'Who someone married, or a couple’s children. Members see the gaps near them on Home.' : 'No obvious gaps.'],
  ];
  if (h.requests_waiting + h.invites_to_approve) tiles.splice(3, 0, ['Waiting for you', String(h.requests_waiting + h.invites_to_approve), 'Requests to join and invitations to approve, below.']);
  return (
    <section className="section fam-health">
      <h3 className="sec-title">Family health.</h3>
      <div className="fh-grid">
        {tiles.map(([k, v, note]) => <div key={k} className="fh-tile"><span className="fh-k">{k}</span><b className="fh-v">{v}</b><small>{note}</small></div>)}
      </div>
      <p className="note small">Counts only: nobody’s visits are shown one by one. Visits of under-18s are never recorded.</p>
    </section>
  );
}
