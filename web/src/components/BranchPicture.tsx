import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { firstName, fullName } from '../lib/format';
import { FAMILY } from '../lib/site';
import { chartPeople, layoutTree, type Line, type PLayout } from '../lib/printtree';
import { Sheet } from './common';

/**
 * "Share this branch as a picture": a person and their descendants (three generations) drawn as an image to send on
 * WhatsApp, the way relatives already share family news. Names only: no dates, photos, places or contact details.
 * Living relatives who asked to be left out of family books (export_left_out) show as "Private", children under 18
 * by first name only; if that list can't be loaded, nothing is drawn (fail closed, like Print or save).
 */
const GEN = 3, S = 2.6, PAD = 48, HEAD = 250, FOOT = 170, MAXW = 4200;
const TINTS = ['#DE5C2A', '#3E7D4F', '#F4A12B', '#7A1E2C'];

export function BranchPictureSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { api, family, isMinor } = useStore();
  const [leftOut, setLeftOut] = useState<Set<string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const start = family.byId.get(id);

  useEffect(() => {
    let on = true;
    api.exportLeftOut().then((ids) => on && setLeftOut(new Set(ids))).catch(() => on && setFailed(true));
    return () => { on = false; };
  }, [api]);

  const nameOf = (pid: string) => {
    const p = family.byId.get(pid);
    if (!p) return '';
    if (p.is_living && leftOut?.has(pid)) return 'Private';
    if (p.is_living && isMinor(pid)) return firstName(p);
    return fullName(p);
  };
  const label = (pid: string): Line[] => {
    const lines: Line[] = [{ text: cut(nameOf(pid), 24), bold: true }];
    for (const s of family.spouses.get(pid) || []) lines.push({ text: cut(`& ${nameOf(s)}`, 26) });
    return lines;
  };
  const layout = useMemo<PLayout | null>(() => (leftOut ? layoutTree(family, id, GEN, label) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [family, id, leftOut]);
  const deeper = useMemo(() => chartPeople(family, id, 99).length > chartPeople(family, id, GEN).length, [family, id]);

  useEffect(() => {
    if (!layout || !start) return;
    const c = draw(layout, `${nameOf(id)}’s branch`, `${FAMILY} · ${layout.people} ${layout.people === 1 ? 'person' : 'people'}${deeper ? ' · three generations' : ''}`);
    let u = '';
    c.toBlob((b) => { if (!b) return; setBlob(b); u = URL.createObjectURL(b); setUrl(u); }, 'image/png');
    return () => { if (u) URL.revokeObjectURL(u); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  const file = `${(nameOf(id) || 'branch').replace(/[^A-Za-z0-9]+/g, '-')}-branch.png`;
  async function share() {
    if (!blob) return;
    const f = new File([blob], file, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: `${nameOf(id)}’s branch` });
      else download();
    } catch { /* cancelled */ }
  }
  function download() { const a = document.createElement('a'); a.href = url; a.download = file; a.click(); }

  return (
    <Sheet title="Share this branch as a picture." sub={`${start ? firstName(start) : 'This person'} and their family, three generations down, as a picture to send on WhatsApp.`} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn" disabled={!url} onClick={download}>Save picture</button>
        <button className="btn primary" disabled={!blob} onClick={share}>Share</button>
      </>}>
      {failed ? <p className="status err">Couldn’t check who asked to be left out of family books, so the picture isn’t made. Please try again in a moment.</p>
        : !url ? <p className="note">Drawing the picture…</p>
          : <img className="branch-pic" src={url} alt={`${nameOf(id)}’s branch of the family tree`} />}
      <p className="note small">Names only: no dates, photos, places or contact details. Relatives who asked to be left out of family books show as “Private”, and children appear by first name only.</p>
    </Sheet>
  );
}

const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

function draw(l: PLayout, title: string, sub: string): HTMLCanvasElement {
  const scale = Math.min(S, (MAXW - PAD * 2) / Math.max(1, l.width));
  const W = Math.max(1080, Math.round(l.width * scale + PAD * 2));
  const H = Math.round(HEAD + l.height * scale + FOOT);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  const sans = '-apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif', serif = 'Georgia, "Iowan Old Style", serif';
  x.fillStyle = '#FFF6E9'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#DE5C2A'; x.fillRect(0, 0, W, 14);
  x.fillStyle = '#3B1E0E'; x.textBaseline = 'alphabetic';
  x.font = `600 64px ${serif}`; x.fillText(cut(title, 40), PAD, 120);
  x.fillStyle = '#6E4B35'; x.font = `500 34px ${sans}`; x.fillText(cut(sub, 70), PAD, 180);
  const ox = Math.max(PAD, (W - l.width * scale) / 2);
  x.save(); x.translate(ox, HEAD); x.scale(scale, scale);
  x.strokeStyle = '#C9B49C'; x.lineWidth = 1.6;
  for (const e of l.edges) x.stroke(new Path2D(e.path));
  for (const n of l.nodes) {
    x.fillStyle = '#fff'; x.strokeStyle = 'rgba(110,60,20,.18)'; x.lineWidth = 1;
    rr(x, n.x, n.y, n.w, n.h, 7); x.fill(); x.stroke();
    x.fillStyle = TINTS[(n.depth - 1) % TINTS.length]; rr(x, n.x, n.y, 4, n.h, 2); x.fill();
    n.lines.forEach((ln, i) => {
      x.fillStyle = ln.bold ? '#3B1E0E' : '#6E4B35';
      x.font = `${ln.bold ? 700 : 500} ${ln.bold ? 12 : 11}px ${sans}`;
      x.fillText(ln.text, n.x + 12, n.y + 8 + 12 + i * 15);
    });
  }
  x.restore();
  x.fillStyle = '#3B1E0E'; x.font = `600 32px ${sans}`;
  x.fillText(cut(`Our family website · ${location.host}`, 60), PAD, H - 90);
  x.fillStyle = '#6E4B35'; x.font = `500 26px ${sans}`;
  x.fillText('Made with Vatavan · vatavan.com', PAD, H - 45);
  return c;
}
function rr(x: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}
