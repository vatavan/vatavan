import { useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';

const KEY = 'fam.domain.asked';
/** A web address the family can own: letters, digits and hyphens, at least one dot, not a vatavan.com address. */
export function cleanDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d)) return null;
  if (d === 'vatavan.com' || d.endsWith('.vatavan.com')) return null;
  return d;
}

/** Admin → Plan, Lifetime: connect a web address the family registered and pays for itself (owner's decision, 10 Dec 2026).
 *  It opens a website ticket to Vatavan, who reply by email with the settings to change and finish the setup by hand (0073). */
export function OwnDomain() {
  const { api } = useStore();
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [asked, setAsked] = useState<string>(() => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } });

  const send = async () => {
    const d = cleanDomain(val);
    if (!d) { setErr('Type the address you registered, like ourfamily.com.'); return; }
    setBusy(true); setErr('');
    try {
      await api.openTicket(`Please connect our own web address: ${d}. We registered it ourselves and pay its renewal.`, [], '#/admin/plan', 'site');
      try { localStorage.setItem(KEY, d); } catch { /* fine */ }
      setAsked(d); setVal('');
    } catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  };

  return (
    <div className="card owndomain">
      <h4>Your own web address</h4>
      <ol className="steps-sm">
        <li><b>Register it in your family’s name</b> with any domain company (GoDaddy, Namecheap, Hostinger, Cloudflare…). You pay them its yearly renewal, usually ₹800 to ₹1,200 for a .com, and it stays yours.</li>
        <li><b>Tell us the address here.</b> We email you the two settings to change at your domain company, usually within two working days.</li>
        <li><b>We finish the rest.</b> Your site then opens at your address, and its vatavan.com address keeps working too.</li>
      </ol>
      {asked
        ? <p className="ok small">We’ve got your request for <b>{asked}</b>. Look out for our email; your reply will also show under Your issues in the sparkle button.</p>
        : <form className="owndomain-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="ourfamily.com" aria-label="Your web address" autoComplete="off" spellCheck={false} inputMode="url" />
            <button className="pill" disabled={busy || !val.trim()}>{busy ? 'Sending…' : 'Connect my web address'}</button>
          </form>}
      {err && <p className="status err">{err}</p>}
      <p className="muted small">We never buy, own or renew the address for you. If it lapses, your site simply stays at its vatavan.com address.</p>
    </div>
  );
}
