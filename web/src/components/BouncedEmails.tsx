import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { fullName } from '../lib/format';

type Row = { kind: 'member' | 'invitation'; person_id: string | null; hard: boolean; reason: string; bounced_at: string };

/**
 * Admin → To do (0087): emails that didn't arrive. Shows who (by name) and roughly why, never the address itself;
 * the admin checks the spelling on the invitation or asks the relative for another address.
 */
export function BouncedEmails() {
  const { api, family, isAdmin } = useStore();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { if (isAdmin && api.familyBounces) api.familyBounces().then(setRows).catch(() => setRows([])); }, [api, isAdmin]);
  if (!rows.length) return null;
  const name = (id: string | null) => { const p = id ? family.byId.get(id) : null; return p ? fullName(p) : 'Someone'; };
  return (
    <section className="section bounced">
      <div className="section-head"><h3 className="sec-title">Emails that didn’t arrive.</h3></div>
      <div className="gap-card">
        <p>These relatives’ email addresses refused our emails, so they may not have their invitation or sign-in code. Check the spelling on their invitation, or ask them for another address.</p>
        <ul className="bounce-list">
          {rows.map((r, i) => (
            <li key={i}>
              <b>{name(r.person_id)}</b>
              <span>{r.kind === 'invitation' ? 'Invitation' : 'Signed-in member'} · {r.hard ? 'the address doesn’t accept email' : 'their mailbox couldn’t take it for now'}{r.reason ? ` (${r.reason})` : ''} · {new Date(r.bounced_at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
