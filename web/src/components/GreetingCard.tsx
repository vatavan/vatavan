import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { firstName } from '../lib/format';
import { nextGreeting, type Greeting } from '../lib/greetings';
import { Sheet } from './common';
import { useHeritage } from './Heritage';
import { useFestivals, usePack } from '../lib/community';

const W = 1080, H = 1350;   // 4:5, what WhatsApp and Instagram show whole
const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** Draw the card: your own woven border top and bottom (none for traditions without one), the thoranam, a pattern of dots, the festival and your line. */
export async function drawCard(c: HTMLCanvasElement, g: Greeting, from: string, border: string | null, tamil = false) {
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = '#FFF7EA'; x.fillRect(0, 0, W, H);
  // a faint kolam of dots and loops behind the words
  x.save(); x.globalAlpha = 0.09; x.strokeStyle = '#9C2B2B'; x.fillStyle = '#9C2B2B'; x.lineWidth = 3;
  const cx = W / 2, cy = 700;
  for (let r = 0; r < 4; r++) for (let k = 0; k < 8 + r * 4; k++) {
    const a = (k / (8 + r * 4)) * Math.PI * 2, rr = 120 + r * 95;
    x.beginPath(); x.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 7, 0, Math.PI * 2); x.fill();
  }
  for (let r = 0; r < 3; r++) { x.beginPath(); x.ellipse(cx, cy, 170 + r * 95, 120 + r * 95, 0, 0, Math.PI * 2); x.stroke(); }
  x.restore();
  if (border) try {
    const [b, t] = await Promise.all([load(`/email/${border}.png`), load('/email/thoranam.png')]);
    const bh = (b.height / b.width) * W;
    x.drawImage(b, 0, 0, W, bh);
    x.save(); x.translate(0, H); x.scale(1, -1); x.drawImage(b, 0, 0, W, bh); x.restore();
    x.drawImage(t, 0, bh - 4, W, (t.height / t.width) * W);
  } catch { /* the words still make a card */ }
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.font = '150px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  x.fillText(g.icon, cx, 470);
  if (g.ta && tamil) { x.fillStyle = '#9C2B2B'; x.font = '600 58px "Noto Sans Tamil","Tamil Sangam MN","Latha",sans-serif'; x.fillText(g.ta, cx, 590); }
  x.fillStyle = '#4A1414'; x.font = '800 96px -apple-system,"Segoe UI",Roboto,sans-serif';
  fit(x, g.festival, cx, 700, W - 140, 96, '800');
  x.fillStyle = '#5B3A2E'; x.font = '400 46px -apple-system,"Segoe UI",Roboto,sans-serif';
  wrap(x, g.line, cx, 800, W - 200, 62);
  x.fillStyle = '#C8901A'; x.fillRect(cx - 60, 1000, 120, 4);
  x.fillStyle = '#4A1414'; x.font = 'italic 400 44px Georgia,serif'; x.fillText('With love,', cx, 1075);
  x.font = '700 52px -apple-system,"Segoe UI",Roboto,sans-serif'; fit(x, from, cx, 1140, W - 160, 52, '700');
}
function fit(x: CanvasRenderingContext2D, s: string, cx: number, y: number, max: number, size: number, weight: string) {
  let px = size;
  while (px > 30 && (x.font = `${weight} ${px}px -apple-system,"Segoe UI",Roboto,sans-serif`, x.measureText(s).width > max)) px -= 4;
  x.fillText(s, cx, y);
}
function wrap(x: CanvasRenderingContext2D, s: string, cx: number, y: number, max: number, lh: number) {
  const words = s.split(' '); let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (x.measureText(t).width > max && line) { x.fillText(line, cx, y); y += lh; line = w; } else line = t;
  }
  if (line) x.fillText(line, cx, y);
}

/** The sheet: preview, change who it's from, then share the picture (WhatsApp from the phone's share sheet) or save it. */
export function GreetingSheet({ g, onClose }: { g: Greeting; onClose: () => void }) {
  const { family, myId } = useStore();
  const { border } = useHeritage();
  const tamil = usePack().lang === 'ta';
  const me = myId ? family.byId.get(myId) : undefined;
  const [from, setFrom] = useState(me ? `${firstName(me)} and family` : 'The family');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) drawCard(ref.current, g, from.trim() || 'The family', border, tamil); }, [g, from, border, tamil]);
  const blob = () => new Promise<Blob>((ok, no) => ref.current!.toBlob((b) => (b ? ok(b) : no(new Error('no image'))), 'image/png'));
  const name = `${g.festival.replace(/\s+/g, '-').toLowerCase()}-greeting.png`;
  async function share() {
    setBusy(true); setMsg('');
    try {
      const file = new File([await blob()], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: `Happy ${g.festival}! 🙏` });
      else { save(file); setMsg('Saved to your downloads. Send it on WhatsApp from there.'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') setMsg('Couldn’t share it. Use Save picture instead.'); }
    finally { setBusy(false); }
  }
  function save(b?: Blob) {
    const go = (x: Blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(x); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    if (b) go(b); else blob().then(go);
  }
  return (
    <Sheet title={`A card for ${g.festival}.`} sub="With your own border. Share it with the family in one tap." onClose={onClose}
      footer={<><button className="btn" onClick={() => save()}>Save picture</button><button className="btn primary" disabled={busy} onClick={share}>{busy ? 'Opening…' : 'Share'}</button></>}>
      <canvas ref={ref} className="greet-canvas" role="img" aria-label={`Greeting card: ${g.festival}. ${g.line} With love, ${from}`} />
      <label className="field"><span>From</span><input value={from} maxLength={40} onChange={(e) => setFrom(e.target.value)} /></label>
      {msg && <p className="note small">{msg}</p>}
      <p className="note small">The picture is made on your phone and goes only where you send it.</p>
    </Sheet>
  );
}

/** Home: on a festival day (or the evening before), a card ready to send. */
export function FestivalCardTile() {
  const festivals = useFestivals();
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const n = nextGreeting(today, festivals);
  const [open, setOpen] = useState(false);
  if (!n) return null;
  return (
    <section className="section">
      <button type="button" className="greet-tile" onClick={() => setOpen(true)}>
        <span className="greet-icon" aria-hidden="true">{n.g.icon}</span>
        <span><b>{n.when === 'today' ? `Today is ${n.g.festival}.` : `${n.g.festival} is tomorrow.`}</b>
          <small>Your greeting card is ready. Tap to send it to the family.</small></span>
      </button>
      {open && <GreetingSheet g={n.g} onClose={() => setOpen(false)} />}
    </section>
  );
}
