import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';

/**
 * Family days on WhatsApp (0086), admins only: one short message from Vatavan's WhatsApp number at 7 am the day before
 * family days. The admin adds their own number; nobody else can see it, and it is used for nothing else.
 */
export function WhatsAppDays() {
  const { api, isAdmin, isMinor, myId, toast } = useStore();
  const [mine, setMine] = useState<{ phone: string; agreed_at: string } | null | undefined>(undefined);
  const [phone, setPhone] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const show = isAdmin && !!api.waMine && !(myId && isMinor(myId));
  useEffect(() => { if (show) api.waMine!().then(setMine).catch(() => setMine(null)); }, [show, api]);
  if (!show || mine === undefined) return null;

  async function save() {
    setBusy(true);
    try { const masked = await api.waSet!(phone); setMine({ phone: masked, agreed_at: new Date().toISOString() }); setPhone(''); setAgree(false); toast('Done. You’ll get family days on WhatsApp.'); }
    catch (x) { toast(friendly(x)); } finally { setBusy(false); }
  }
  async function stop() {
    setBusy(true);
    try { await api.waClear!(); setMine(null); toast('WhatsApp messages stopped. Your number is deleted.'); }
    catch (x) { toast(friendly(x)); } finally { setBusy(false); }
  }

  return (
    <section className="section">
      <div className="section-head"><h3 className="sec-title">Family days on WhatsApp.</h3></div>
      <div className="gap-card wa-days">
        <p>A short message from Vatavan the morning before a birthday or remembrance day, with a link to the calendar. Only names and the kind of day: never years, private birth dates or remembrance days by tithi or star (those stay in your email). For admins of this family website.</p>
        {mine ? (
          <>
            <p className="wa-on"><b>On for {mine.phone}</b></p>
            <button className="btn" disabled={busy} onClick={stop}>Turn off and delete my number</button>
          </>
        ) : (
          <>
            <label className="field"><span>Your WhatsApp number</span>
              <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="toggle">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span><b>Send me family days on WhatsApp</b><small>Your number is kept only for this, is never shown to anyone, and is deleted when you turn this off.</small></span>
            </label>
            <button className="btn primary" disabled={busy || !agree || phone.replace(/\D/g, '').length < 8} onClick={save}>Turn on</button>
          </>
        )}
      </div>
    </section>
  );
}
