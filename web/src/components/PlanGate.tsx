import { useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { FAMILY, PAID } from '../lib/site';
import { Sheet } from './common';

/** The lock shown beside anything the Family plan adds (0067), on Free sites only. */
export const Lock = ({ title = 'Family plan' }: { title?: string }) =>
  PAID ? null : <span className="lock" role="img" aria-label={`Locked: ${title}`} title={title}>🔒</span>;

/** Why it's locked and how to unlock it: calm, with the way forward for whoever can act. */
export function PlanGate({ what, compact = false }: { what: string; compact?: boolean }) {
  const { isAdmin } = useStore();
  return (
    <div className={`card plan-gate${compact ? ' compact' : ''}`} role="note">
      <h3 style={{ margin: 0 }}><span aria-hidden="true">🔒 </span>{what} come{what.endsWith('s') ? '' : 's'} with the Family plan.</h3>
      <p className="muted" style={{ margin: '6px 0 0' }}>
        {isAdmin
          ? <>Family (₹999 a year) or Lifetime (₹4,999 once) unlock private notes, family events, writing help, speaking instead of typing, tree downloads and colour themes, with 10 GB of storage. <a href="https://vatavan.com/#billing" target="_blank" rel="noopener">Upgrade on vatavan.com</a>.</>
          : <>{FAMILY}’s website is on the Free plan. Ask your family’s admin to upgrade on vatavan.com.</>}
      </p>
    </div>
  );
}

/** A feature button that, on Free, shows a lock and opens the upgrade note instead. */
export function Locked({ what, children, className, onUnlocked }: { what: string; children: ReactNode; className?: string; onUnlocked: () => void }) {
  const [open, setOpen] = useState(false);
  return (<>
    <button type="button" className={`${className || ''}${PAID ? '' : ' locked'}`} onClick={() => (PAID ? onUnlocked() : setOpen(true))} aria-haspopup={PAID ? undefined : 'dialog'}>
      {children}<Lock title={what} />
    </button>
    {open && <Sheet title="Unlock with the Family plan." onClose={() => setOpen(false)} footer={<button className="pill" onClick={() => setOpen(false)}>OK</button>}><PlanGate what={what} /></Sheet>}
  </>);
}

/** On Free, a locked feature's own button: looks like the real one, opens the note. */
export function LockedNote({ what, label, className }: { what: string; label: ReactNode; className?: string }) {
  return <Locked what={what} className={className} onUnlocked={() => {}}>{label}</Locked>;
}

/** A whole page the Family plan adds: shown softly blurred behind the upgrade note, so Free families see what they'd get. */
export function BlurGate({ what, children }: { what: string; children: ReactNode }) {
  if (PAID) return <>{children}</>;
  return (
    <div className="blurgate">
      <div className="blurgate-page" aria-hidden="true" {...{ inert: "" }}>{children}</div>
      <div className="blurgate-note"><PlanGate what={what} /></div>
    </div>
  );
}
