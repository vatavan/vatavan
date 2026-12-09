import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { FAMILY, PLAN } from '../lib/site';
import { FREE_FEATURES, LIFETIME_FEATURES, PAID_FEATURES, PLAN_GB, PLAN_NAME, PLAN_PRICE, STORAGE_PACK, isPlan, type Plan } from '../lib/plans';

const BILLING = 'https://vatavan.com/#billing';
const gb = (bytes: number) => (bytes / 1073741824);
const fmt = (n: number) => (n < 0.1 ? (n * 1024).toFixed(0) + ' MB' : n.toFixed(n < 10 ? 1 : 0) + ' GB');

/** Admin → Plan (0069): which plan this family is on, what it includes, photo space used, and where to change it. */
export function AdminPlan() {
  const { api } = useStore();
  const [s, setS] = useState<{ plan: string; status: string; quota_gb: number; used_bytes: number; photos: number } | null | undefined>(undefined);
  useEffect(() => { let alive = true; (api.familyStorage ? api.familyStorage() : Promise.resolve(null)).then((r) => { if (alive) setS(r); }).catch(() => alive && setS(null)); return () => { alive = false; }; }, [api]);

  const plan: Plan = isPlan(s?.plan) ? s!.plan as Plan : PLAN || 'free';
  const paid = plan !== 'free';
  const quota = s?.quota_gb ?? PLAN_GB[plan];
  const used = s ? gb(s.used_bytes) : 0;
  const pct = quota ? Math.min(100, Math.round((used / quota) * 100)) : 0;
  const extra = Math.max(0, quota - PLAN_GB[plan]);

  return (
    <section className="adminplan">
      <div className="planhero card">
        <div>
          <p className="planeyebrow">Your plan</p>
          <h3 className="planname">{PLAN_NAME[plan]}{paid && <span className={`plantag ${plan}`}>{plan === 'lifetime' ? 'Paid once' : 'Renews yearly'}</span>}</h3>
          <p className="muted" style={{ margin: 0 }}>{FAMILY} · {PLAN_PRICE[plan]}{extra ? ` · plus ${extra} GB extra space` : ''}{s?.status === 'paused' ? ' · resting until renewed' : ''}</p>
        </div>
        <a className="pill" href={BILLING} target="_blank" rel="noopener">{paid ? 'Manage plan' : 'Upgrade'}</a>
      </div>

      <div className="card planstore">
        <div className="planstore-top">
          <h4>Photo space</h4>
          <span>{s === undefined ? '…' : s ? `${fmt(used)} of ${quota} GB used` : `${quota} GB`}</span>
        </div>
        <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Photo space used"><span style={{ width: `${pct}%` }} className={pct >= 90 ? 'full' : pct >= 75 ? 'high' : ''} /></div>
        <p className="muted small">{s ? `${s.photos} file${s.photos === 1 ? '' : 's'}. ` : ''}Need more? Add {STORAGE_PACK.gb} GB for {STORAGE_PACK.price} {STORAGE_PACK.per}{paid ? '' : ' on the Family or Lifetime plan'}.</p>
      </div>

      <div className="plancols">
        <div className="card">
          <h4>On every plan</h4>
          <ul className="ticks">{FREE_FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
        <div className={`card${paid ? '' : ' dim'}`}>
          <h4>Family and Lifetime {paid ? <span className="plantag family">Yours</span> : <span className="plantag free">Locked</span>}</h4>
          <ul className={paid ? 'ticks' : 'locks'}>{PAID_FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
          {!paid && <p className="muted small" style={{ marginTop: 12 }}>Family is ₹999 a year, or Lifetime ₹4,999 once. If a Family plan isn’t renewed, the site goes back to Free: nothing is deleted.</p>}
        </div>
        <div className={`card${plan === 'lifetime' ? '' : ' dim'}`}>
          <h4>Lifetime only {plan === 'lifetime' ? <span className="plantag lifetime">Yours</span> : <span className="plantag free">Locked</span>}</h4>
          <ul className={plan === 'lifetime' ? 'ticks' : 'locks'}>{LIFETIME_FEATURES.slice(1).map((f) => <li key={f}>{f}</li>)}</ul>
          {plan === 'lifetime' && <p className="muted small" style={{ marginTop: 12 }}>For your own web address, write to hello@vatavan.com with the address you’d like; we set it up with you.</p>}
        </div>
      </div>

      <div className="card plangift">
        <h4>Support Vatavan</h4>
        <p className="muted small">A gift to help keep Vatavan running for every family. <b>It doesn’t change your plan</b>: to switch on the features above, choose Family or Lifetime.</p>
        <a className="pill ghost small" href="https://vatavan.com/#support" target="_blank" rel="noopener">Give a gift</a>
      </div>
    </section>
  );
}
