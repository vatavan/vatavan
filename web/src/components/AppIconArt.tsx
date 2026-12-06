// The app icons (Dec 2026): one style per tradition and a few for anyone (lib/appicon.ts). Each is a cream disc on the
// deep maroon of the app's splash screen, with the art in the middle. Drawn in SVG; `npm run icon-art` renders the PNGs
// into web/public/icons/<style>/ (iconArt.test.tsx). Never a name, a face or a photo: every family can pick any of them.
import type { ReactNode } from 'react';
import type { AppIcon } from '../lib/appicon';
import { BanyanArt } from './Banyan';
import { GopuramArt } from './Gopuram';
import { kolamPaths } from './Heritage';

const f = (n: number) => Math.round(n * 10) / 10;
const BG = '#2a0906', DISC = '#FFF3E0';

/** the art in a box of the disc: x, y, size as parts of the disc's width */
function box(o: number, s: number, x: number, y: number, w: number, h: number, viewBox: string, art: ReactNode) {
  return <svg x={f(o + s * x)} y={f(o + s * y)} width={f(s * w)} height={f(s * h)} viewBox={viewBox}>{art}</svg>;
}

function kolam() {
  const k = kolamPaths(2, 26);
  return <g transform="rotate(45)"><path d={k.line} fill="none" stroke="#B2401C" strokeWidth="4.5" strokeLinecap="round" /><path d={k.dots} fill="#2a0906" stroke="#2a0906" strokeWidth="4" /></g>;
}

const pt = (cx: number, cy: number, r: number, a: number) => `${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`;

/** Rangoli: a filled flower of colour, petals in saffron and kumkum, a ring of dots. */
function rangoli() {
  const c = 250, outer: string[] = [], inner: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2, b = a + Math.PI / 8;
    outer.push(`M${pt(c, c, 40, a)} Q${pt(c, c, 150, a - 0.42)} ${pt(c, c, 190, a)} Q${pt(c, c, 150, a + 0.42)} ${pt(c, c, 40, a)} Z`);
    inner.push(`M${pt(c, c, 30, b)} Q${pt(c, c, 100, b - 0.36)} ${pt(c, c, 122, b)} Q${pt(c, c, 100, b + 0.36)} ${pt(c, c, 30, b)} Z`);
  }
  return (
    <g>
      <path d={outer.join(' ')} fill="#E8742A" stroke="#9B2A1A" strokeWidth="4" />
      <path d={inner.join(' ')} fill="#C2185B" stroke="#7A0E36" strokeWidth="3" />
      <circle cx={c} cy={c} r="40" fill="#F2B33D" stroke="#9B2A1A" strokeWidth="4" />
      <circle cx={c} cy={c} r="14" fill="#2F6B3A" />
      {Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2 - Math.PI / 2 + Math.PI / 16; return <circle key={i} cx={f(c + 214 * Math.cos(a))} cy={f(c + 214 * Math.sin(a))} r="9" fill="#2F6B3A" />; })}
    </g>
  );
}

/** Alpana: a lotus drawn in one bold line of rice paste, with scrolls. */
function alpana() {
  const c = 250, petals: string[] = [], scrolls: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    petals.push(`M${pt(c, c, 44, a - 0.22)} C${pt(c, c, 110, a - 0.36)} ${pt(c, c, 150, a - 0.09)} ${pt(c, c, 160, a)} C${pt(c, c, 150, a + 0.09)} ${pt(c, c, 110, a + 0.36)} ${pt(c, c, 44, a + 0.22)}`);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2 + Math.PI / 5;
    scrolls.push(`M${pt(c, c, 172, a)} C${pt(c, c, 214, a - 0.22)} ${pt(c, c, 234, a + 0.1)} ${pt(c, c, 212, a + 0.2)} C${pt(c, c, 198, a + 0.26)} ${pt(c, c, 192, a + 0.1)} ${pt(c, c, 204, a + 0.05)}`);
  }
  return (
    <g fill="none" stroke="#A1281C" strokeLinecap="round" strokeLinejoin="round">
      <circle cx={c} cy={c} r="30" strokeWidth="8" />
      <circle cx={c} cy={c} r="9" fill="#A1281C" stroke="none" />
      <path d={petals.join(' ')} strokeWidth="8" />
      <path d={scrolls.join(' ')} strokeWidth="7" />
    </g>
  );
}

/** Jali: an arched stone screen filled with an eight-pointed star lattice. */
function jali() {
  const arch = 'M130 430 L130 210 C130 120 190 64 250 50 C310 64 370 120 370 210 L370 430 Z';
  const stars: ReactNode[] = [];
  for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) {
    const cx = 130 + 24 + gx * 48, cy = 70 + gy * 56, r = 20;
    const sq = (rot: number) => Array.from({ length: 4 }, (_, i) => pt(cx, cy, r, rot + (i / 4) * Math.PI * 2)).join(' L');
    stars.push(<path key={`${gx},${gy}`} d={`M${sq(0)} Z M${sq(Math.PI / 4)} Z`} />);
  }
  return (
    <g>
      <defs><clipPath id="jlArch"><path d={arch} /></clipPath></defs>
      <path d={arch} fill="#E9D3AE" />
      <g clipPath="url(#jlArch)" fill="none" stroke="#7A5A2E" strokeWidth="5" strokeLinejoin="round">{stars}</g>
      <path d={arch} fill="none" stroke="#6E4E26" strokeWidth="12" strokeLinejoin="round" />
      <rect x="110" y="428" width="280" height="18" rx="4" fill="#6E4E26" />
    </g>
  );
}

function vine() {
  const leaves: ReactNode[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 - Math.PI / 2, x = 250 + 150 * Math.cos(a), y = 250 + 150 * Math.sin(a);
    const rot = (a * 180) / Math.PI + 90 + (i % 2 ? 40 : -40);
    leaves.push(<path key={i} d="M0 0 C20 -24 58 -24 84 0 C58 24 20 24 0 0 Z" fill={i % 2 ? '#3C7E45' : '#5BA35C'} transform={`translate(${f(x)} ${f(y)}) rotate(${f(rot)})`} />);
  }
  return (
    <g>
      <circle cx="250" cy="250" r="150" fill="none" stroke="#2F6B3A" strokeWidth="12" strokeLinecap="round" />
      {leaves}
      {[0.08, 0.33, 0.58, 0.83].map((t) => { const a = t * Math.PI * 2; return <g key={t} fill="#8B1E2D"><circle cx={f(250 + 118 * Math.cos(a))} cy={f(250 + 118 * Math.sin(a))} r="13" /><circle cx={f(250 + 104 * Math.cos(a + 0.08))} cy={f(250 + 104 * Math.sin(a + 0.08))} r="10" /></g>; })}
    </g>
  );
}

function diya() {
  return (
    <g>
      <defs>
        <linearGradient id="dyClay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#D9733A" /><stop offset="1" stopColor="#8E3A17" /></linearGradient>
        <radialGradient id="dyFlame" cx=".5" cy=".7" r=".6"><stop offset="0" stopColor="#FFF6C8" /><stop offset=".45" stopColor="#FFC94D" /><stop offset="1" stopColor="#E8742A" /></radialGradient>
        <radialGradient id="dyGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#FFD36B" stopOpacity=".55" /><stop offset="1" stopColor="#FFD36B" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="372" cy="196" r="110" fill="url(#dyGlow)" />
      <ellipse cx="240" cy="372" rx="120" ry="16" fill="#2a0906" opacity=".18" />
      <path d="M92 282 C120 372 300 392 352 318 L408 270 C376 262 348 272 334 280 C270 258 160 258 92 282 Z" fill="url(#dyClay)" />
      <path d="M100 284 C170 266 268 266 332 282 C270 300 170 302 100 284 Z" fill="#5A2410" />
      <path d="M128 316 C180 340 260 342 316 322" fill="none" stroke="#F2A15C" strokeWidth="6" strokeLinecap="round" opacity=".6" />
      <path d="M392 270 L404 252" stroke="#3A1A0C" strokeWidth="6" strokeLinecap="round" />
      <path d="M404 112 C440 172 446 214 404 252 C362 214 368 172 404 112 Z" fill="url(#dyFlame)" />
      <path d="M404 176 C418 200 420 220 404 238 C388 220 390 200 404 176 Z" fill="#FFF6C8" />
    </g>
  );
}

function lotus() {
  const petal = (a: number, L: number, W: number, fill: string, k: string) =>
    <path key={k} d={`M0 0 C${-W} ${f(-L * 0.35)} ${f(-W * 0.6)} ${f(-L * 0.85)} 0 ${-L} C${f(W * 0.6)} ${f(-L * 0.85)} ${W} ${f(-L * 0.35)} 0 0 Z`} fill={fill} stroke="#B23A55" strokeWidth="2" transform={`translate(250 330) rotate(${a})`} />;
  return (
    <g>
      <ellipse cx="250" cy="352" rx="168" ry="30" fill="#3C7E45" />
      <path d="M250 352 L250 322" stroke="#2F6B3A" strokeWidth="6" />
      {[-72, 72].map((a) => petal(a, 150, 46, '#F4B7C4', `b${a}`))}
      {[-46, 46].map((a) => petal(a, 178, 54, '#EE9CB0', `m${a}`))}
      {[-20, 20].map((a) => petal(a, 196, 58, '#E5839B', `n${a}`))}
      {petal(0, 210, 62, '#D9667E', 'c')}
      <circle cx="250" cy="330" r="10" fill="#E5B53C" />
    </g>
  );
}

/** One app icon as a 500×500 SVG. `fill` is how much of the square the disc takes (maskable icons keep to the middle). */
export function AppIconArt({ style, fill = 0.86 }: { style: AppIcon; fill?: number }) {
  const s = 500 * fill, o = (500 - s) / 2;
  let art: ReactNode;
  switch (style) {
    case 'banyan': art = box(o, s, 0.1, 0.06, 0.8, 0.8, '0 0 500 500', <BanyanArt bands={4} roots={false} />); break;
    case 'gopuram': art = box(o, s, 0.14, 0.06, 0.72, 0.86, '44 20 312 492', <GopuramArt tiers={5} />); break;
    case 'kolam': art = box(o, s, 0.1, 0.1, 0.8, 0.8, '-110 -110 220 220', kolam()); break;
    case 'rangoli': art = box(o, s, 0.04, 0.04, 0.92, 0.92, '0 0 500 500', rangoli()); break;
    case 'alpana': art = box(o, s, 0.06, 0.06, 0.88, 0.88, '0 0 500 500', alpana()); break;
    case 'jali': art = box(o, s, 0.08, 0.06, 0.84, 0.84, '0 0 500 500', jali()); break;
    case 'vine': art = box(o, s, 0.04, 0.04, 0.92, 0.92, '0 0 500 500', vine()); break;
    case 'diya': art = box(o, s, 0.06, 0.06, 0.88, 0.88, '0 0 500 500', diya()); break;
    case 'lotus': art = box(o, s, 0.06, 0.04, 0.88, 0.88, '0 0 500 500', lotus()); break;
  }
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="500" height="500">
      <defs><clipPath id="aiDisc"><circle cx="250" cy="250" r={f(s * 0.5)} /></clipPath></defs>
      <rect width="500" height="500" fill={BG} />
      <circle cx="250" cy="250" r={f(s * 0.5)} fill={DISC} />
      <g clipPath="url(#aiDisc)">{art}</g>
    </svg>
  );
}
