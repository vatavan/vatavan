import { useStore } from '../lib/store';
import { FAMILY } from '../lib/site';

/** Shown where a Free family meets something the Family plan adds (0067): calm, with the way forward for whoever can act. */
export function PlanGate({ what, compact = false }: { what: string; compact?: boolean }) {
  const { isAdmin } = useStore();
  return (
    <div className={`card plan-gate${compact ? ' compact' : ''}`} role="note">
      <h3 style={{ margin: 0 }}>{what} come{what.endsWith('s') ? '' : 's'} with the Family plan.</h3>
      <p className="muted" style={{ margin: '6px 0 0' }}>
        {isAdmin
          ? <>Family (₹999 a year) or Lifetime (₹4,999 once) add private notes, family events, writing help, speaking instead of typing, tree downloads and themes, with 10 GB of storage. <a href="https://vatavan.com/#billing" target="_blank" rel="noopener">See the plans</a>.</>
          : <>{FAMILY}’s website is on the Free plan. Your family’s admin can add the Family plan from vatavan.com.</>}
      </p>
    </div>
  );
}
