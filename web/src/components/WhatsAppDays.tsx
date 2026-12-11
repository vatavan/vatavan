import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly, type WaMine } from '../lib/api';

/**
 * WhatsApp (0086, 0087), My privacy: an adult member adds their own WhatsApp number and confirms it with a code we
 * send there; nothing else is ever sent to an unconfirmed number. Then they choose: a WhatsApp copy of sign-in codes
 * (the email still always goes, since WhatsApp doesn't work everywhere) and, for admins, family days the day before.
 * Nobody else can see the number; it is used for nothing else and deleted when they turn it off.
 */
export function WhatsAppDays() {
  const { api, isAdmin, isMinor, myId, toast } = useStore();
  const [mine, setMine] = useState<WaMine | null | undefined>(undefined);
  const [phone, setPhone] = useState('');
  const [signIn, setSignIn] = useState(true);
  const [days, setDays] = useState(isAdmin);
  const [agree, setAgree] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const show = !!api.waMine && !(myId && isMinor(myId));
  useEffect(() => { if (show) api.waMine!().then(setMine).catch(() => setMine(null)); }, [show, api]);
  if (!show || mine === undefined) return null;

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (x) { toast(friendly(x)); } finally { setBusy(false); } };
  const reload = async () => setMine(await api.waMine!());

  const add = () => run(async () => {
    await api.waSet!(phone, signIn, isAdmin ? days : false);
    setPhone(''); setAgree(false); setChanging(false);
    await reload();
    await api.waSendCode!();
    toast('We sent a code to your WhatsApp.');
  });
  const resend = () => run(async () => { await api.waSendCode!(); toast('We sent a new code to your WhatsApp.'); });
  const confirm = () => run(async () => {
    if (await api.waConfirm!(code)) { setCode(''); await reload(); toast('Your WhatsApp number is confirmed.'); }
    else toast('That code doesn’t match. Check it and try again.');
  });
  const choose = (s: boolean, d: boolean) => run(async () => { await api.waChoose!(s, d); await reload(); });
  const stop = () => run(async () => { await api.waClear!(); setMine(null); toast('Done. Your WhatsApp number is deleted.'); });

  const form = (
    <>
      <label className="field"><span>Your WhatsApp number</span>
        <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="toggle">
        <input type="checkbox" checked={signIn} onChange={(e) => setSignIn(e.target.checked)} />
        <span><b>Sign-in codes on WhatsApp too</b><small>Each sign-in code also comes to WhatsApp. The email still comes every time.</small></span>
      </label>
      {isAdmin && (
        <label className="toggle">
          <input type="checkbox" checked={days} onChange={(e) => setDays(e.target.checked)} />
          <span><b>Family days on WhatsApp</b><small>The morning before a birthday or remembrance day: the names and a link to the calendar. Never years or private birth dates.</small></span>
        </label>
      )}
      <label className="toggle">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span><b>Send these to my WhatsApp</b><small>Your number is kept only for this, is never shown to anyone, and is deleted when you turn this off.</small></span>
      </label>
      <div className="wa-row">
        <button className="btn primary" disabled={busy || !agree || (!signIn && !days) || phone.replace(/\D/g, '').length < 8} onClick={add}>Send me a code</button>
        {changing && <button className="btn" disabled={busy} onClick={() => setChanging(false)}>Cancel</button>}
      </div>
    </>
  );

  return (
    <section className="section">
      <div className="section-head"><h3 className="sec-title">WhatsApp.</h3></div>
      <div className="gap-card wa-days">
        <p>Get your sign-in codes{isAdmin ? ' and family days' : ''} on WhatsApp as well as by email. Vatavan sends them from its own WhatsApp number. WhatsApp doesn’t work in every country, so the email always comes too.</p>
        {!mine || changing ? form : !mine.confirmed ? (
          <>
            <p className="wa-on"><b>We sent a code to {mine.phone} on WhatsApp.</b> Type it here to confirm the number is yours.</p>
            <label className="field"><span>Code from WhatsApp</span>
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <div className="wa-row">
              <button className="btn primary" disabled={busy || code.replace(/\D/g, '').length < 6} onClick={confirm}>Confirm</button>
              <button className="btn" disabled={busy} onClick={resend}>Send a new code</button>
              <button className="btn" disabled={busy} onClick={() => setChanging(true)}>Change number</button>
            </div>
          </>
        ) : (
          <>
            <p className="wa-on"><b>Confirmed: {mine.phone}</b></p>
            <div className="toggles">
              <label className="toggle">
                <input type="checkbox" checked={mine.sign_in} disabled={busy} onChange={(e) => choose(e.target.checked, mine.family_days)} />
                <span><b>Sign-in codes on WhatsApp too</b><small>The email still comes every time.</small></span>
              </label>
              {isAdmin && (
                <label className="toggle">
                  <input type="checkbox" checked={mine.family_days} disabled={busy} onChange={(e) => choose(mine.sign_in, e.target.checked)} />
                  <span><b>Family days on WhatsApp</b><small>The morning before a birthday or remembrance day.</small></span>
                </label>
              )}
            </div>
            <div className="wa-row">
              <button className="btn" disabled={busy} onClick={() => setChanging(true)}>Change number</button>
            </div>
          </>
        )}
        {mine && !changing && <button className="btn danger wa-stop" disabled={busy} onClick={stop}>Turn off and delete my number</button>}
      </div>
    </section>
  );
}
