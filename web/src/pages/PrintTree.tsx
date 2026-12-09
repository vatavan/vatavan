import { DOMAIN, FAMILY, LIFETIME } from '../lib/site';
import { BlurGate } from '../components/PlanGate';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/store';
import { SearchBox, go } from '../components/common';
import { HelpTip } from '../components/Help';
import { fullName } from '../lib/format';
import { chartPeople, layoutTree, nameMm, PAPER, printShopSvg, SHOP_PAPER, sheet, suggestPaper, wrapName, type Line, type PLayout } from '../lib/printtree';
import { gedcomFileName, toGedcom } from '../lib/gedcom';

const yearOf = (d: string | null) => (d && d.slice(0, 4) !== '0000' ? d.slice(0, 4) : '');
const today = () => new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/** Print the family tree (a chart on one sheet, or a list over pages) and download it as a GEDCOM family-tree file. */
/** Printing and the family-tree file come with the Family plan (0067); self-hosted sites always have them */
export function PrintTree({ startId }: { startId?: string }) {
  return <BlurGate what="Tree downloads and print-ready charts"><PrintTreePage startId={startId} /></BlurGate>;
}

function PrintTreePage({ startId }: { startId?: string }) {
  const { api, snap, family, myId, activeConsent, canManage, toast, isAdmin } = useStore();
  const [leftOut, setLeftOut] = useState<Set<string> | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [depth, setDepth] = useState(99);
  const [mode, setMode] = useState<'chart' | 'list'>('chart');
  const [livingYears, setLivingYears] = useState(false);
  const [livingDetails, setLivingDetails] = useState(false);
  const [paper, setPaper] = useState<string | null>(null);   // null = the suggested size
  const start = startId && family.byId.has(startId) ? startId : family.root;
  const myBranch = myId ? family.branch.get(myId) || (family.blood.has(myId) ? myId : null) : null;

  useEffect(() => {
    let on = true;
    // fail closed: without knowing who asked to be left out of family books, nothing is printed or saved
    api.exportLeftOut().then((ids) => on && setLeftOut(new Set(ids))).catch(() => on && setCheckFailed(true));
    return () => { on = false; };
  }, [api]);

  const isPrivate = (id: string) => !!leftOut?.has(id) && !!family.byId.get(id)?.is_living;
  const years = (id: string) => {
    const p = family.byId.get(id);
    if (!p || isPrivate(id)) return '';
    if (!p.is_living) return `${p.birth_year || '?'}–${yearOf(p.death_date)}`;
    return livingYears && p.birth_year ? `b. ${p.birth_year}` : '';
  };
  const nameOf = (id: string) => (isPrivate(id) ? 'Private' : fullName(family.byId.get(id)));
  const label = (id: string): Line[] => {
    const lines: Line[] = wrapName(nameOf(id)).map((t) => ({ text: t, bold: true }));
    const y = years(id); if (y) lines.push({ text: y, quiet: true });
    for (const s of family.spouses.get(id) || []) {
      const engaged = family.coupleKind.get(id < s ? `${id}|${s}` : `${s}|${id}`) === 'engaged';
      const sy = years(s);
      const text = `${engaged ? 'engaged to ' : '& '}${nameOf(s)}${sy ? ` (${sy})` : ''}`;
      lines.push({ text: text.length > 30 ? text.slice(0, 29) + '…' : text });
    }
    return lines;
  };

  const layout = useMemo<PLayout | null>(() => (start && leftOut ? layoutTree(family, start, depth, label) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [family, start, depth, leftOut, livingYears]);
  const maxDepth = useMemo(() => (start ? Math.max(1, ...chartPeople(family, start, 99).map((x) => x.depth)) : 1), [family, start]);
  const suggested = layout ? suggestPaper(layout.width, layout.height) : 'A3';
  const size = paper || suggested || 'A1';
  const page = layout ? sheet(size, layout.width, layout.height) : { w: PAPER[size].w, h: PAPER[size].h, portrait: false };
  const mm = layout ? nameMm(size, layout.width, layout.height) : 0;
  const startName = start ? fullName(family.byId.get(start)) : '';
  const rows = useMemo(() => (start ? chartPeople(family, start, depth) : []), [family, start, depth]);
  const privateCount = snap.persons.filter((p) => isPrivate(p.id)).length;

  function download() {
    if (!leftOut) return;
    const text = toGedcom({
      persons: snap.persons, links: snap.links, partners: snap.partners, fields: snap.fields, leftOut, livingDetails,
      canShowCouple: (id) => !!activeConsent(id) || canManage(id),
      by: myId ? fullName(family.byId.get(myId)) : 'Family Admin',
    });
    const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = gedcomFileName(); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Downloaded the family-tree file.');
  }

  const title = start === family.root ? 'The family tree' : `${startName}’s family`;
  const [shopPaper, setShopPaper] = useState('A1');
  function downloadShop() {   // Lifetime (0081): a vector file at the paper size, with bleed, for a print shop
    if (!layout) return;
    const svg = printShopSvg(layout, { family: FAMILY, title, paper: shopPaper, footer: `Made ${today()} on ${DOMAIN} · private to the family` });
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${FAMILY.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'family'}-tree-${shopPaper}.svg`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Downloaded the print-shop file.');
  }
  const printSheet = (
    <div className={`print-only print-${mode}`}>
      <style>{mode === 'chart' ? `@page { size: ${page.w}mm ${page.h}mm; margin: 10mm; }` : '@page { size: A4 portrait; margin: 14mm; }'}</style>
      <header className="print-head">
        <b>{FAMILY} · {title}</b>
        <span>Printed {today()} from {DOMAIN} · private to the family</span>
      </header>
      {mode === 'chart' && layout && (
        <div className="print-canvas" style={{ width: `${page.w - 20}mm`, height: `${page.h - 20 - 16}mm` }}>
          <TreeSvg layout={layout} fill />
        </div>
      )}
      {mode === 'list' && <TreeList rows={rows} label={label} nameOf={nameOf} />}
    </div>
  );

  return (
    <div className="wrap printpage">
      <section className="hero-r">
        <h2 className="headline">Print or save the tree.<HelpTip sections={['tree']} /></h2>
        <p className="subhead">A chart for the wall at a wedding or a family gathering, a list to keep, or a family-tree file that other family-tree programs can open.</p>
      </section>

      <section className="printopts">
        <h3>Printable tree</h3>
        <div className="printrow"><span className="plabel">Start from</span>
          <div className="seg" role="group" aria-label="Start from">
            <button aria-pressed={start === family.root} onClick={() => go('print')}>The founders</button>
            {myBranch && myBranch !== family.root && <button aria-pressed={start === myBranch} onClick={() => go('print/' + myBranch)}>My branch</button>}
            {myId && family.blood.has(myId) && <button aria-pressed={start === myId} onClick={() => go('print/' + myId)}>Me</button>}
          </div>
          <div className="psearch"><SearchBox placeholder="Someone else…" onPick={(id) => go('print/' + (family.blood.has(id) ? id : (family.spouses.get(id) || []).find((s) => family.blood.has(s)) || id))} /></div>
        </div>
        <p className="uphint">Showing {startName || 'nobody'} and their descendants{rows.length ? `: ${rows.length} people of the line, with husbands and wives beside them` : ''}.</p>
        <div className="printrow"><span className="plabel">Generations</span>
          <div className="seg" role="group" aria-label="Generations">
            {[2, 3, 4].filter((n) => n < maxDepth).map((n) => <button key={n} aria-pressed={depth === n} onClick={() => setDepth(n)}>{n}</button>)}
            <button aria-pressed={depth >= maxDepth} onClick={() => setDepth(99)}>All {maxDepth}</button>
          </div>
        </div>
        <div className="printrow"><span className="plabel">Layout</span>
          <div className="seg" role="group" aria-label="Layout">
            <button aria-pressed={mode === 'chart'} onClick={() => setMode('chart')}>Chart on one sheet</button>
            <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}>List over pages</button>
          </div>
        </div>
        {mode === 'chart' && (
          <div className="printrow"><span className="plabel">Paper</span>
            <div className="seg" role="group" aria-label="Paper size">
              {Object.keys(PAPER).map((k) => <button key={k} aria-pressed={size === k} onClick={() => setPaper(k)}>{k}{k === suggested ? ' ✓' : ''}</button>)}
            </div>
            <span className="uphint">{page.portrait ? 'Portrait' : 'Landscape'}. Names print about {mm.toFixed(1)} mm tall{mm < 2.2 ? ': too small to read. Choose fewer generations, start from a branch, or use the list.' : '.'}{suggested ? ' ✓ is the smallest paper where they stay readable; a print shop can do A2 and A1.' : ''}</span>
          </div>
        )}
        <label className="toggle"><input type="checkbox" checked={livingYears} onChange={(e) => setLivingYears(e.target.checked)} />
          <span><b>Show living relatives’ birth years</b><small>Off, only ancestors who have passed away show their years.</small></span></label>

        <div className="printpreview" aria-label="Preview" role="region" tabIndex={0}>
          {checkFailed ? <p className="emptyhint">Couldn’t check who asked to be left out of family books, so nothing can be printed or saved right now. Please try again later.</p>
            : !layout ? <p className="emptyhint">Getting the tree ready…</p>
            : mode === 'chart' ? <TreeSvg layout={layout} /> : <TreeList rows={rows} label={label} nameOf={nameOf} />}
        </div>
        <div className="printactions">
          <button className="pill" disabled={!layout} onClick={() => window.print()}>Print or save as PDF</button>
          <span className="uphint">In the print window choose your printer, or “Save as PDF”.{mode === 'chart' ? ` Set the paper to ${size}, ${page.portrait ? 'portrait' : 'landscape'}.` : ''}</span>
        </div>
      </section>

      <section className="printopts">
        <h3>Print-shop file{!LIFETIME && <span className="plantag lifetime" style={{ marginLeft: 8 }}>Lifetime</span>}</h3>
        <p>The chart above as one sharp file at the exact paper size, with a border, your family’s name as the heading and 3 mm bleed, ready for a print shop to print a big wall chart for a wedding, a 60th birthday or a reunion.</p>
        {LIFETIME ? (<>
          <div className="printrow"><span className="plabel">Paper</span>
            <div className="seg" role="group" aria-label="Print-shop paper size">
              {Object.keys(SHOP_PAPER).map((k) => <button key={k} aria-pressed={shopPaper === k} onClick={() => setShopPaper(k)}>{k}</button>)}
            </div></div>
          <div className="printactions">
            <button className="pill" disabled={!layout} onClick={downloadShop}>Download print-shop file</button>
            <span className="uphint">An SVG file: ask the shop to print it at {shopPaper}, at 100%. It follows the same people, generations and choices as the chart above.</span>
          </div>
        </>) : <p className="uphint">Comes with the Lifetime plan (₹4,999 once).{isAdmin ? <> <a href="https://vatavan.com/#billing" target="_blank" rel="noopener">See plans</a></> : ' Ask your family’s admin.'}</p>}
      </section>

      <section className="printopts">
        <h3>Family-tree file (GEDCOM)</h3>
        <p>One file with everyone you can see in the tree and how they are related, in the GEDCOM 5.5.1 format that MyHeritage, FamilySearch, Ancestry, Gramps and Family Echo open. A copy of the family’s work that will outlast any website.</p>
        <label className="toggle"><input type="checkbox" checked={livingDetails} onChange={(e) => setLivingDetails(e.target.checked)} />
          <span><b>Include living relatives’ dates, places and details</b><small>Off, living relatives carry only their name. Ancestors always come with everything you can see. Phone numbers, emails, addresses and horoscopes are never included.</small></span></label>
        <div className="printactions">
          <button className="pill" disabled={!leftOut} onClick={download}>Download GEDCOM file</button>
          <span className="uphint">Private to the family: please don’t upload it to a public family-tree site without asking the living people in it.</span>
        </div>
      </section>

      {privateCount > 0 && <p className="uphint">{privateCount === 1 ? 'One living relative has' : `${privateCount} living relatives have`} asked to be left out of family books, so they appear as “Private” in prints and files.</p>}
      {createPortal(printSheet, document.body)}
    </div>
  );
}

const INK = '#1d1d1f', QUIET = '#6e6e73', LINE = '#b8b8be';

/** the chart as SVG; on paper (fill) it scales to the sheet, on screen it keeps its own size inside a scrolling box */
function TreeSvg({ layout, fill }: { layout: PLayout; fill?: boolean }) {
  return (
    <svg viewBox={`0 0 ${layout.width} ${layout.height}`} width={fill ? '100%' : layout.width} height={fill ? '100%' : layout.height}
      preserveAspectRatio="xMidYMin meet" role="img" aria-label="Family tree chart" fontFamily="-apple-system, 'Segoe UI', Roboto, 'Noto Sans Tamil', sans-serif">
      <g fill="none" stroke={LINE} strokeWidth="1.2">{layout.edges.map((e) => <path key={e.from + e.to} d={e.path} />)}</g>
      {layout.nodes.map((n) => (
        <g key={n.id}>
          <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="7" fill="#fff" stroke={n.depth === 1 ? INK : LINE} strokeWidth={n.depth === 1 ? 1.6 : 1} />
          {n.lines.map((l, i) => (
            <text key={i} x={n.x + n.w / 2} y={n.y + 10 + 11 + i * 15} textAnchor="middle" fontSize={l.bold ? 12.5 : 11} fontWeight={l.bold ? 600 : 400} fill={l.quiet ? QUIET : INK}>{l.text}</text>
          ))}
        </g>
      ))}
    </svg>
  );
}

/** the same people as an indented list, one generation further in each step */
function TreeList({ rows, label, nameOf }: { rows: { id: string; depth: number }[]; label: (id: string) => Line[]; nameOf: (id: string) => string }) {
  return (
    <ol className="printlist">
      {rows.map((r) => {
        const lines = label(r.id);
        const name = nameOf(r.id);   // the list has room: names in full, never wrapped or cut
        const rest = lines.filter((l) => !l.bold);
        return (
          <li key={r.id} style={{ paddingLeft: `${(r.depth - 1) * 18}px` }}>
            <span className="pgen">{r.depth}</span> <b>{name}</b>{rest.map((l, i) => <span key={i} className={l.quiet ? 'quiet' : ''}> {l.text}</span>)}
          </li>
        );
      })}
    </ol>
  );
}
