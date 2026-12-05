// Vatavan's front page, adapted (Dec 2026) from "Overstory Studio Landing" by Kedhareswer Naidu
// (https://kedhar.pages.dev), MIT licence: see LICENSE-overstory.txt beside this file.
// Changes: styles moved to overstory.css (the site's CSP allows no inline <style>), the canopy photo is a file,
// no newsletter, our logo and wording, yearly / monthly prices, section names that don't clash with the site's pages.

// Overstory Studio Landing: a complete landing page for a design and
// engineering studio that works with SaaS startups. The overstory is the top
// layer of a forest, the leaves that meet the sky, and the whole page is told
// from underneath it.
//
// The hero opens on a ring of trees seen from below, closing in around a patch
// of sky as the headline rises. The canopy is generated here, not a photo: a
// seeded sky with clouds and four depth layers of branches and backlit leaves,
// drawn once to canvas. Because the layers are real depth, scrolling lifts you
// up through them (the near leaves fly past first, the far ones last) until
// you break out into open sky, which is where the page continues. Move the
// pointer and the layers shift with parallax; click the sky and a gust shakes
// the branches loose.
//
// Below it: a manifesto that writes itself in as you read, counters, a service
// index with a cursor preview, a horizontal case-study track, a tree that grows
// through the four stages of the process, quotes in the shade, pricing with a
// monthly / quarterly switch, questions, and a finale that drops you back down
// into the trees before a footer with a wordmark the size of the page.
//
// Scroll is driven by GSAP + ScrollTrigger on CSS sticky stages, so nothing is
// pinned or re-parented. Everything is drawn in this file (canopy, logos,
// product mocks, the tree) and nothing loads at runtime. Requires `gsap`.
import * as React from "react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

if (typeof window !== "undefined") gsap.registerPlugin(ScrollTrigger)

const useIso = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export type OvsLink = { label: string; href?: string }

export type OvsMark = "watch" | "slash" | "scribe" | "knot" | "venn" | "leaf"

export type OvsLogo = { name: string; mark?: OvsMark; type?: "sans" | "serif" | "heavy" }

export type OvsStat = { value: number; prefix?: string; suffix?: string; decimals?: number; label: string }

export type OvsServiceArt = "tree" | "traditions" | "calendar" | "photos" | "privacy" | "elders"

export type OvsService = { title: string; text: string; tags: string[]; time: string; art?: OvsServiceArt }

export type OvsMock = "dashboard" | "chat" | "doc" | "mobile"

export type OvsCase = {
  client: string
  mark?: OvsMark
  kind: string
  title: string
  metric: string
  metricLabel: string
  year: string
  mock?: OvsMock
  /** Two colours for the card's backdrop. */
  tint?: [string, string]
  href?: string
}

export type OvsStep = { name: string; when: string; title: string; text: string }

export type OvsQuote = { quote: string; name: string; role: string; mark?: OvsMark }

export type OvsPlan = {
  name: string
  /** Monthly price, or the fixed price when `unit` is not "/mo". `null` prints "Custom". */
  price: number | null
  /** Price per month when the quarterly switch is on. */
  quarterly?: number
  unit?: string
  text: string
  features: string[]
  cta: string
  featured?: boolean
  badge?: string
}

export type OvsFaq = { q: string; a: string }

export type OvsSeason = "summer" | "autumn" | "blossom" | "banyan"

export interface OverstoryStudioLandingProps {
  brand?: string
  /** In-page links. "#work", "#services", "#process", "#pricing", "#faq" and "#contact" scroll within the page. */
  links?: OvsLink[]
  /** The small pill above the headline. `null` hides it. */
  status?: string | null
  hero?: {
    /** First line of the headline. */
    lead?: string
    /** The word that changes on the second line. The first one is what the page reads as. */
    words?: string[]
    /** What follows the changing word. */
    tail?: string
    trusted?: string
    /** One quiet line under the headline (Vatavan: what the name means). */
    meaning?: React.ReactNode
    /** Open on this logo alone; the headline arrives as the visitor scrolls. */
    logo?: string
    /** One line and the main button under the hero logo, so the first screen says what this is. */
    promise?: string
    /** A large serif line above the promise. */
    promiseTitle?: React.ReactNode
    cue?: string
  }
  logos?: OvsLogo[]
  manifesto?: { kicker?: string; text?: string } | null
  stats?: OvsStat[] | null
  services?: { kicker?: string; title?: string; text?: string; items?: OvsService[] } | null
  work?: { kicker?: string; title?: string; items?: OvsCase[]; next?: string } | null
  process?: { kicker?: string; title?: string; steps?: OvsStep[] } | null
  quotes?: OvsQuote[] | null
  pricing?: { kicker?: string; title?: string; text?: string; plans?: OvsPlan[]; quarterlyNote?: string } | null
  faq?: { kicker?: string; title?: string; text?: string; items?: OvsFaq[] } | null
  cta?: { title?: string; text?: string; button?: string } | null
  footer?: { columns?: { title: string; links: OvsLink[] }[]; city?: string; timeZone?: string; note?: string; blurb?: string } | null
  email?: string
  currency?: string
  /** Which canopy grows over the page: green summer leaves, autumn amber, or spring blossom. */
  season?: OvsSeason
  /**
   * The canopy photo (any URL or data URI), shot looking straight up with sky in
   * the middle. It is graded for the season and for dusk in canvas. Defaults to
   * the embedded photo; `null` (or a photo that fails to load) grows the
   * generated canopy instead.
   */
  photo?: string | null
  /** Seed for the generated canopy. Change it for a different tree ring. */
  seed?: number
  /** "auto" follows the host's `.dark` class. Dark is the same forest at dusk. */
  theme?: "auto" | "light" | "dark"
  /** Show the daylight / dusk switch in the nav. */
  themeToggle?: boolean
  /** Called by every "book a call" button. Without it they scroll to the contact section. */
  onBook?: (from: string) => void
  /** Called with a valid email from the newsletter. Return (or resolve) `false`, or throw, to show an error. */
  onSubscribe?: (email: string) => unknown
  /** Words on every "book" button. */
  bookLabel?: string
  /** Logo image for the nav (replaces the drawn mark and name). */
  /** Your own section, shown after the services. */
  extra?: React.ReactNode
  /** How many numbered sections `extra` holds (default 1). */
  extraCount?: number
  logoSrc?: string
  /** Height of the hero and finale stages. A definite length, so it survives any host layout. */
  height?: string
  className?: string
}

// #region content
const DEFAULT_LINKS = [
  { label: "Work", href: "#work" },
  { label: "Services", href: "#services" },
  { label: "Process", href: "#process" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
]

const DEFAULT_HERO = {
  lead: "Design and Eng For",
  words: ["SAAS", "AI", "Fintech", "DevTool"],
  tail: "Startups.",
  trusted: "Trusted by fast growing startups",
  cue: "Scroll to rise above the trees",
}

const DEFAULT_LOGOS = [
  { name: "watchup", mark: "watch", type: "heavy" },
  { name: "Salesive", mark: "slash", type: "heavy" },
  { name: "ScribeAI", mark: "scribe", type: "serif" },
  { name: "Salesbase", mark: "knot", type: "sans" },
  { name: "Venn", mark: "venn", type: "sans" },
]

const DEFAULT_MANIFESTO = {
  kicker: "Above the canopy",
  text: "We are a senior design and engineering crew for SaaS founders. [team] We take products from a napkin sketch to something people pay for, [chart] in weeks, not quarters, and we stay until it grows.",
}

const DEFAULT_STATS = [
  { value: 48, label: "startups launched since 2019" },
  { value: 410, prefix: "$", suffix: "M", label: "raised by clients after launch" },
  { value: 6, suffix: " wks", label: "median time to a shipped v1" },
  { value: 4.9, decimals: 1, suffix: "/5", label: "average rating from founders" },
]

const DEFAULT_SERVICES = [
  { title: "Brand & Identity", art: "brand", time: "2 to 3 weeks", text: "Names, marks and a visual voice that make a seed-stage company look like it already won.", tags: ["Naming", "Logo & mark", "Type & colour", "Guidelines"] },
  { title: "Product Design", art: "product", time: "3 to 6 weeks", text: "Flows, prototypes and interfaces your users understand on the first click, tested before a line of code.", tags: ["Research", "Wireframes", "High-fidelity UI", "Prototypes"] },
  { title: "Marketing Sites", art: "site", time: "2 to 4 weeks", text: "Fast, animated, CMS-backed sites that turn launch traffic into booked demos.", tags: ["Next.js", "Copywriting", "CMS", "SEO & analytics"] },
  { title: "Engineering", art: "code", time: "Ongoing", text: "Production React, Next.js and React Native, shipped by the same people who designed it.", tags: ["Frontend", "APIs", "Auth & billing", "CI/CD"] },
  { title: "Design Systems", art: "system", time: "3 to 5 weeks", text: "Tokens, components and docs, so your own team keeps shipping UI that looks like you after we leave.", tags: ["Figma library", "Coded components", "Storybook", "Docs"] },
]

const DEFAULT_CASES = [
  { client: "ScribeAI", mark: "scribe", kind: "AI clinical notes", title: "Notes that write themselves, for clinics that hate paperwork.", metric: "$12M", metricLabel: "Series A, four months after launch", year: "2025", mock: "doc", tint: ["#cfe3d8", "#86b49a"] },
  { client: "Salesive", mark: "slash", kind: "AI sales coaching", title: "A coach in every call, without the awkward silence.", metric: "+212%", metricLabel: "activation after the new onboarding", year: "2025", mock: "chat", tint: ["#e9e2cf", "#c9a865"] },
  { client: "watchup", mark: "watch", kind: "Field-team monitoring", title: "One calm dashboard for two thousand remote crews.", metric: "3.1x", metricLabel: "trial to paid conversion", year: "2024", mock: "dashboard", tint: ["#d4e0ee", "#7d9cc4"] },
  { client: "Venn", mark: "venn", kind: "Shared finance", title: "Money for two, designed so nobody keeps score.", metric: "48k", metricLabel: "waitlist sign-ups in launch week", year: "2024", mock: "mobile", tint: ["#e6d9e4", "#b48aa8"] },
]

const DEFAULT_STEPS = [
  { name: "Seed", when: "Week 0 to 1", title: "Discovery", text: "We sit with your founders, your users and your data. You leave with a sharp problem, a scope and a fixed price." },
  { name: "Sapling", when: "Weeks 1 to 3", title: "Design", text: "Brand, flows and high-fidelity screens in weekly loops. Real work every Friday, never one big reveal." },
  { name: "Branch", when: "Weeks 3 to 7", title: "Build", text: "The designers who drew it pair with the engineers who ship it. Production code from week three, on a preview link every day." },
  { name: "Canopy", when: "Week 8 onward", title: "Launch & grow", text: "Launch, measure, iterate. Keep us as your embedded team, or take over a codebase and a system your next hires will love." },
]

const DEFAULT_QUOTES = [
  { quote: "Overstory felt like hiring a senior product team overnight. We went from Figma chaos to a launched product in seven weeks, and raised our A on the back of it.", name: "Maya Okafor", role: "CEO, ScribeAI", mark: "scribe" },
  { quote: "They designed it and they built it, so nothing got lost in a handoff. Activation doubled the month the new onboarding shipped.", name: "Daniel Reyes", role: "Founder, Salesive", mark: "slash" },
  { quote: "The design system they left behind is the reason our three new engineers still ship UI that looks like us.", name: "Priya Natarajan", role: "CTO, watchup", mark: "watch" },
]

const DEFAULT_PLANS = [
  { name: "Launch Sprint", price: 14000, unit: "fixed", text: "A three-week sprint for a new product, a rebrand or a launch site.", features: ["Brand or product sprint", "Two senior designers", "Clickable prototype", "Figma handover and walkthrough"], cta: "Start a sprint" },
  { name: "Product Partner", price: 9800, quarterly: 8820, unit: "/mo", text: "Design and engineering as one subscription. The way most of our founders work with us.", features: ["Unlimited requests, one at a time", "Designer and full-stack engineer", "Friday demos, daily preview links", "Pause or cancel any month"], cta: "Book a call", featured: true, badge: "Most chosen" },
  { name: "Embedded Team", price: null, text: "A dedicated pod for funded teams that need to move fast for a quarter or more.", features: ["Three to six person pod", "Product lead included", "Your Slack, your standups", "Response-time commitments"], cta: "Talk to us" },
]

const DEFAULT_FAQ = [
  { q: "How fast can you start?", a: "Usually within two weeks. We take on four new teams a quarter, so every project gets senior people, not whoever is free." },
  { q: "Do you only work with SaaS startups?", a: "Mostly pre-seed to Series B SaaS and AI products. If you are building software people pay for, we are probably a fit." },
  { q: "Who owns the work?", a: "You do, from the first day. Figma files, repositories and accounts live in your workspace, not ours." },
  { q: "What is your stack?", a: "React, Next.js, React Native, TypeScript, Tailwind and Postgres, plus whatever your team already runs. Figma for design." },
  { q: "Can you work alongside our team?", a: "Yes, and we like to. We often pair with a founding engineer and leave a system and docs they can carry forward." },
  { q: "What if we need to pause?", a: "The Partner plan pauses any month. Unused days roll over for sixty days." },
]

const DEFAULT_CTA = {
  title: "Let's grow something worth looking up at.",
  text: "Tell us what you are building. You will hear back from a founder within a day, with a plan and a price.",
  button: "Book an intro call",
}

const DEFAULT_FOOTER = {
  columns: [
    { title: "Studio", links: [{ label: "Work", href: "#work" }, { label: "Services", href: "#services" }, { label: "Process", href: "#process" }, { label: "Pricing", href: "#pricing" }] },
    { title: "Company", links: [{ label: "About", href: "#about" }, { label: "Careers" }, { label: "Field notes" }, { label: "Press kit" }] },
    { title: "Elsewhere", links: [{ label: "LinkedIn" }, { label: "X" }, { label: "Dribbble" }, { label: "GitHub" }] },
  ],
  city: "Lisbon",
  timeZone: "Europe/Lisbon",
  note: "Made under the trees.",
}
// #endregion content

// #region logic
type Rgb = number[]

export type OvsPalette = { shadow: Rgb; mid: Rgb; lit: Rgb; glow: Rgb; twig: Rgb; accent: string; soft: string; shape: number }

const SEASONS = {
  summer: { shadow: [20, 38, 12], mid: [74, 114, 22], lit: [170, 202, 56], glow: [228, 240, 140], twig: [42, 38, 26], accent: "#3d6a12", soft: "#c4dc52", shape: 0.42 },
  autumn: { shadow: [46, 20, 10], mid: [146, 62, 18], lit: [224, 138, 36], glow: [252, 210, 116], twig: [46, 30, 22], accent: "#a5451a", soft: "#f1b24a", shape: 0.5 },
  // Vatavan: summer leaves under a saffron and marigold accent
  banyan: { shadow: [20, 38, 12], mid: [74, 114, 22], lit: [170, 202, 56], glow: [228, 240, 140], twig: [42, 38, 26], accent: "#b2401c", soft: "#f2a93b", shape: 0.42 },
  blossom: { shadow: [92, 44, 64], mid: [192, 102, 138], lit: [242, 176, 200], glow: [255, 230, 238], twig: [56, 38, 42], accent: "#a33a64", soft: "#f3b1c9", shape: 0.66 },
}

const SKIES = {
  light: { stops: [[0, [100, 150, 208]], [0.55, [166, 202, 233]], [1, [212, 228, 241]]], sun: [0.56, 0.28, 255, 255, 250, 0.62], cloud: [255, 255, 255, 0.9], haze: [194, 216, 236], stars: 0, leaf: 1 },
  dark: { stops: [[0, [8, 14, 34]], [0.55, [26, 40, 84]], [1, [74, 60, 108]]], sun: [0.5, 0.92, 240, 150, 112, 0.42], cloud: [150, 140, 196, 0.32], haze: [34, 46, 84], stars: 1, leaf: 0.36 },
}

/** Four depth layers, far to near. `reach` is where the leaves start, in units of the half-box ellipse. */
const LAYERS = [
  { reach: 0.6, band: 0.52, leaf: 0.011, twigs: 9, masses: 170, per: 26, haze: 0.44, blur: 0.5, res: 1.25 },
  { reach: 0.72, band: 0.58, leaf: 0.016, twigs: 8, masses: 135, per: 26, haze: 0.22, blur: 0, res: 1.25 },
  { reach: 0.86, band: 0.66, leaf: 0.023, twigs: 7, masses: 105, per: 24, haze: 0.08, blur: 0, res: 1 },
  { reach: 1.02, band: 0.86, leaf: 0.036, twigs: 6, masses: 82, per: 22, haze: 0, blur: 2.2, res: 0.8 },
]

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

function noise2(x: number, y: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const h = (i: number, j: number) => hash(i * 57.0 + j * 131.0)
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v)
}

function fbm(x: number, y: number) {
  let s = 0
  let a = 0.5
  let f = 1
  for (let i = 0; i < 5; i++) {
    s += a * noise2(x * f, y * f)
    f *= 2.03
    a *= 0.5
  }
  return s / 0.96875
}

/** The radii of the box ellipse the canopy is measured in. Phones get a taller hole. */
function ellipse(w: number, h: number) {
  return { rx: Math.max(w / 2, h * 0.34), ry: h / 2 }
}

/** Normalised distance from the centre: 0 at the middle, 1 on the ellipse. */
function distAt(x: number, y: number, w: number, h: number) {
  const e = ellipse(w, h)
  const dx = (x - w / 2) / e.rx
  const dy = (y - h / 2) / e.ry
  return Math.sqrt(dx * dx + dy * dy)
}

/** Where a layer's leaves begin at an angle: a lobed ring, different per seed, coherent across layers. */
function reachAt(theta: number, layer: number, seed: number) {
  const p1 = hash(seed + 1) * 6.283
  const p2 = hash(seed + 2) * 6.283
  const p3 = hash(seed + 3) * 6.283
  const base = LAYERS[layer].reach
  return base * (1 + 0.13 * Math.sin(3 * theta + p1 + layer * 0.55) + 0.08 * Math.sin(5 * theta + p2 - layer * 0.9) + 0.05 * Math.sin(8 * theta + p3 + layer * 1.7))
}

export type OvsLeaf = { x: number; y: number; s: number; a: number; l: number }
export type OvsTwig = { p: number[]; w: number }

/** Every branch and leaf of one layer, for a box of w by h. Deterministic for a seed. */
function canopyPlan(w: number, h: number, layer: number, seed: number) {
  const spec = LAYERS[layer]
  const rand = mulberry32(seed * 977 + layer * 7919 + 13)
  const gauss = () => (rand() + rand() + rand() - 1.5) / 0.75
  // leaves keep a minimum size, so a phone's canopy reads as dense as a desktop's
  const u = Math.max(Math.sqrt(w * h), 1000)
  const leafPx = spec.leaf * u
  const cx = w / 2
  const cy = h / 2
  const area = clamp((w * h) / (1612 * 1008), 0.62, 1.35)
  const twigs = [] as OvsTwig[]
  const clusters = [] as { x: number; y: number; r: number; n: number; d: number }[]
  // budgets: a phone gets a lighter forest than a wide screen
  const branchCap = Math.round(spec.masses * area * 0.9)
  let forks = 0

  const thetaOf = (x: number, y: number) => {
    const e = ellipse(w, h)
    return Math.atan2((y - cy) / e.ry, (x - cx) / e.rx)
  }

  // branches reach in from beyond the frame and end in clusters at the hole's edge
  const grow = (x: number, y: number, dir: number, width: number, depth: number) => {
    const pts = [x, y]
    const step = u * 0.028
    let px = x
    let py = y
    let a = dir
    const stopAt = reachAt(thetaOf(x, y), layer, seed) + 0.02 + rand() * 0.08
    for (let i = 0; i < 60; i++) {
      a += (rand() - 0.5) * 0.32
      const toC = Math.atan2(cy - py, cx - px)
      let diff = toC - a
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      a += diff * 0.08
      px += Math.cos(a) * step
      py += Math.sin(a) * step
      pts.push(px, py)
      const d = distAt(px, py, w, h)
      const here = reachAt(thetaOf(px, py), layer, seed)
      if (d < here + spec.band * 0.75 && i % 2 === 0 && clusters.length < branchCap) clusters.push({ x: px + gauss() * leafPx, y: py + gauss() * leafPx, r: leafPx * (1.9 + rand() * 1.2), n: Math.round(spec.per * (0.7 + rand() * 0.5)), d })
      if (depth < 2 && i > 3 && forks < spec.twigs * 2 && rand() < 0.16 && ++forks) grow(px, py, a + (rand() < 0.5 ? -1 : 1) * (0.45 + rand() * 0.4), width * 0.55, depth + 1)
      if (d < Math.min(stopAt, here + 0.04)) break
    }
    clusters.push({ x: px, y: py, r: leafPx * 2.8, n: Math.round(spec.per * 1.4), d: distAt(px, py, w, h) })
    twigs.push({ p: pts, w: width })
  }

  for (let i = 0; i < spec.twigs; i++) {
    const t = (i / spec.twigs) * Math.PI * 2 + rand() * 0.5
    const e = ellipse(w, h)
    const sx = cx + Math.cos(t) * e.rx * 1.55
    const sy = cy + Math.sin(t) * e.ry * 1.55
    grow(sx, sy, Math.atan2(cy - sy, cx - sx) + (rand() - 0.5) * 0.7, leafPx * (0.42 + rand() * 0.2), 0)
  }

  // masses fill the band behind the branches, with noise-shaped gaps of sky
  const want = Math.round(spec.masses * area)
  const off = hash(seed + layer) * 100
  for (let tries = 0, got = 0; got < want && tries < want * 30; tries++) {
    const x = rand() * w
    const y = rand() * h
    const d = distAt(x, y, w, h)
    const r = reachAt(thetaOf(x, y), layer, seed)
    if (d < r || d > r + spec.band) continue
    const gap = fbm(x / (u * 0.12) + off, y / (u * 0.12) - off)
    const nearEdge = 1 - (d - r) / spec.band
    if (gap < 0.36 + nearEdge * 0.12) continue
    clusters.push({ x, y, r: leafPx * (1.9 + rand() * 1.6), n: Math.round(spec.per * (0.8 + rand() * 0.5)), d })
    got++
  }

  // outer clusters first, so the sunlit edge of the hole sits on top
  clusters.sort((p, q) => q.d - p.d)
  const leaves = [] as OvsLeaf[]
  for (const c of clusters) {
    const r = reachAt(thetaOf(c.x, c.y), layer, seed)
    const depthIn = clamp((c.d - r) / spec.band, 0, 1)
    const tx = cx - c.x
    const ty = cy - c.y
    const tl = Math.hypot(tx, ty) || 1
    const group = [] as OvsLeaf[]
    for (let k = 0; k < c.n; k++) {
      const ox = gauss() * c.r * 0.55
      const oy = gauss() * c.r * 0.55
      const ol = Math.hypot(ox, oy) || 1
      const toward = (ox * tx + oy * ty) / (ol * tl)
      const l = 0.5 + 0.28 * toward * Math.min(1, ol / c.r) + (rand() - 0.5) * 0.36 - depthIn * (0.3 + layer * 0.07) + 0.08
      group.push({ x: c.x + ox, y: c.y + oy, s: leafPx * (0.72 + rand() * 0.6), a: Math.atan2(oy, ox) + (rand() - 0.5) * 1.3, l: clamp(l, 0, 1) })
    }
    group.sort((p, q) => p.l - q.l)
    for (const g of group) leaves.push(g)
  }
  return { twigs, leaves }
}

/** Shadow to mid to sunlit to glowing, then hazed toward the sky for depth. */
function leafColor(p: OvsPalette, l: number, haze: Rgb, hazeAmt: number, dim: number) {
  let c: Rgb
  if (l < 0.45) c = mix(p.shadow, p.mid, l / 0.45)
  else if (l < 0.86) c = mix(p.mid, p.lit, (l - 0.45) / 0.41)
  else c = mix(p.lit, p.glow, (l - 0.86) / 0.14)
  c = c.map((v) => v * dim)
  return mix(c, haze, hazeAmt)
}

function mix(a: Rgb, b: Rgb, t: number) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

const rgb = (c: Rgb, a = 1) => "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + a + ")"

function skyAt(stops: (number | Rgb)[][], t: number) {
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]
    const b = stops[i]
    if (t <= (b[0] as number)) return mix(a[1] as Rgb, b[1] as Rgb, (t - (a[0] as number)) / ((b[0] as number) - (a[0] as number)))
  }
  return stops[stops.length - 1][1] as Rgb
}

function formatNumber(v: number, decimals = 0) {
  const s = v.toFixed(decimals)
  const [i, d] = s.split(".")
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d ? "." + d : "")
}

function planPrice(plan: OvsPlan, quarterly: boolean) {
  if (plan.price === null) return null
  return quarterly && plan.quarterly ? plan.quarterly : plan.price
}

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim())

/** Splits the manifesto into words and inline pictures: "[team]" and "[chart]". */
function manifestoParts(text: string) {
  return text.split(/\s+/).filter(Boolean).map((t) => {
    const m = t.match(/^\[(team|chart|leaf)\]$/)
    return m ? { pic: m[1], word: "" } : { pic: "", word: t }
  })
}

/** How much of a photo pixel is sky: blue-dominant, or a bright low-saturation cloud. 0..1. */
function skyAmount(r: number, g: number, b: number) {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const blue = clamp(((b - Math.max(r, g)) / 255) * 6, 0, 1)
  const cloud = clamp(((mx + mn) / 510 - 0.78) * 5, 0, 1) * clamp(1 - ((mx - mn) / 255) * 4, 0, 1)
  return Math.max(blue, cloud)
}

/**
 * Grades one pixel of the canopy photo in place: turns the leaves for a season
 * and, at dusk, swaps the sky for a violet evening and the leaves for
 * silhouettes. `y` is the row, 0 at the top. Values are 0..255.
 */
function gradePixel(px: number[], y: number, season: string, dark: boolean) {
  const r = px[0] / 255
  const g = px[1] / 255
  const b = px[2] / 255
  const sky = skyAmount(px[0], px[1], px[2])
  const leaf = 1 - sky
  // rgb to hsv
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const d = mx - mn
  let h = d === 0 ? 0 : mx === r ? (((g - b) / d) % 6) / 6 : mx === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6
  let sa = mx === 0 ? 0 : d / mx
  let v = mx
  if (season === "autumn") {
    h -= 0.085 * leaf
    sa = Math.min(1, sa * (1 + 0.3 * leaf))
    v = Math.min(1, v * (1 + 0.04 * leaf))
  } else if (season === "blossom") {
    h = lerp(h, 0.94, 0.9 * leaf)
    sa *= 1 - 0.38 * leaf
    v = Math.min(1, v * (1 + 0.2 * leaf) + 0.06 * leaf)
  }
  h = ((h % 1) + 1) % 1
  // hsv to rgb
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - sa)
  const q = v * (1 - f * sa)
  const t = v * (1 - (1 - f) * sa)
  const k = i % 6
  let R = k === 0 ? v : k === 1 ? q : k === 2 ? p : k === 3 ? p : k === 4 ? t : v
  let G = k === 0 ? t : k === 1 ? v : k === 2 ? v : k === 3 ? q : k === 4 ? p : p
  let B = k === 0 ? p : k === 1 ? p : k === 2 ? t : k === 3 ? v : k === 4 ? v : q
  if (dark) {
    const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B
    const glow = 0.42 + 1.15 * lum
    const sr = lerp(0.03, 0.34, y) * glow
    const sg = lerp(0.06, 0.24, y) * glow
    const sb = lerp(0.16, 0.46, y) * glow
    R = lerp(R * 0.24 + 0.01, sr, sky)
    G = lerp(G * 0.3 + 0.02, sg, sky)
    B = lerp(B * 0.3 + 0.05, sb, sky)
  }
  px[0] = clamp(R * 255, 0, 255)
  px[1] = clamp(G * 255, 0, 255)
  px[2] = clamp(B * 255, 0, 255)
  return px
}

/** Which step of the process a 0..1 progress is in. */
function stepAt(progress: number, count: number) {
  return clamp(Math.floor(progress * count), 0, count - 1)
}
// #endregion logic

/* ------------------------------------------------------------------ canvas */

function drawSky(cv: HTMLCanvasElement, w: number, h: number, scheme: "light" | "dark", seed: number) {
  const S = SKIES[scheme]
  const k = 0.32
  const W = Math.max(8, Math.round(w * k))
  const H = Math.max(8, Math.round(h * k))
  cv.width = W
  cv.height = H
  const ctx = cv.getContext("2d")
  if (!ctx) return
  const img = ctx.createImageData(W, H)
  const off = hash(seed) * 50
  const [sx, sy, sr, sg, sb, sa] = S.sun
  for (let y = 0; y < H; y++) {
    const base = skyAt(S.stops, y / (H - 1))
    for (let x = 0; x < W; x++) {
      let c = base
      const dx = x / W - sx
      const dy = (y / H - sy) * (h / w)
      const g = Math.exp(-(dx * dx + dy * dy) * 9) * sa
      c = mix(c, [sr, sg, sb], g)
      const n = fbm(x / (W * 0.16) + off, y / (H * 0.2) - off * 0.5)
      const wisp = fbm(x / (W * 0.05) - off, y / (H * 0.07) + off)
      const cloud = smoothstep(0.5, 0.82, n * 0.8 + wisp * 0.25) * S.cloud[3]
      c = mix(c, [S.cloud[0], S.cloud[1], S.cloud[2]], cloud)
      if (S.stars && hash(x * 13.1 + y * 71.7 + seed) > 0.9965) c = mix(c, [255, 250, 240], 0.75 * (1 - y / H))
      const i = (y * W + x) * 4
      img.data[i] = c[0]
      img.data[i + 1] = c[1]
      img.data[i + 2] = c[2]
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

function drawLayer(cv: HTMLCanvasElement, w: number, h: number, layer: number, seed: number, pal: OvsPalette, scheme: "light" | "dark") {
  const spec = LAYERS[layer]
  const S = SKIES[scheme]
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 1.6) * spec.res
  const W = Math.max(4, Math.round(w * dpr))
  const H = Math.max(4, Math.round(h * dpr))
  const plan = canopyPlan(w, h, layer, seed)
  const target = spec.blur > 0 ? document.createElement("canvas") : cv
  target.width = W
  target.height = H
  const ctx = target.getContext("2d")
  if (!ctx) return
  ctx.clearRect(0, 0, W, H)
  const hazeAmt = spec.haze * (scheme === "dark" ? 0.7 : 1)
  // branches
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  ctx.strokeStyle = rgb(mix(pal.twig.map((v) => v * (scheme === "dark" ? 0.5 : 1)), S.haze, hazeAmt))
  for (const t of plan.twigs) {
    const n = t.p.length / 2
    for (let i = 1; i < n; i++) {
      ctx.lineWidth = Math.max(0.6, t.w * (1 - (i / n) * 0.8)) * dpr
      ctx.beginPath()
      ctx.moveTo(t.p[(i - 1) * 2] * dpr, t.p[(i - 1) * 2 + 1] * dpr)
      ctx.lineTo(t.p[i * 2] * dpr, t.p[i * 2 + 1] * dpr)
      ctx.stroke()
    }
  }
  // leaves
  const shape = pal.shape
  const vein = layer >= 2
  for (const f of plan.leaves) {
    const c = Math.cos(f.a) * dpr
    const s = Math.sin(f.a) * dpr
    ctx.setTransform(c, s, -s, c, f.x * dpr, f.y * dpr)
    const L = f.s * 0.5
    const Wd = f.s * shape
    ctx.fillStyle = rgb(leafColor(pal, f.l, S.haze, hazeAmt, S.leaf))
    ctx.beginPath()
    ctx.moveTo(-L, 0)
    ctx.quadraticCurveTo(0, -Wd, L, 0)
    ctx.quadraticCurveTo(0, Wd, -L, 0)
    ctx.fill()
    if (f.l > 0.72) {
      ctx.fillStyle = rgb(leafColor(pal, Math.min(1, f.l + 0.16), S.haze, hazeAmt, S.leaf), 0.7)
      ctx.beginPath()
      ctx.moveTo(-L * 0.55, 0)
      ctx.quadraticCurveTo(0, -Wd * 0.5, L * 0.7, 0)
      ctx.quadraticCurveTo(0, Wd * 0.5, -L * 0.55, 0)
      ctx.fill()
    }
    if (vein && f.s > 14) {
      ctx.strokeStyle = rgb(leafColor(pal, f.l * 0.55, S.haze, hazeAmt, S.leaf), 0.55)
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.moveTo(-L * 0.9, 0)
      ctx.lineTo(L * 0.8, 0)
      ctx.stroke()
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (target !== cv) {
    cv.width = W
    cv.height = H
    const out = cv.getContext("2d")
    if (!out) return
    out.filter = "blur(" + spec.blur * dpr + "px)"
    out.drawImage(target, 0, 0)
    out.filter = "none"
  }
}

type CanopyProps = {
  seed: number
  scheme: "light" | "dark"
  palette: OvsPalette
  lazy?: boolean
  onReady?: () => void
  className?: string
}

/** The generated view up through the trees: a sky and four leaf layers, each nested for pointer, scroll and sway. */
function Canopy({ seed, scheme, palette, lazy, onReady, className }: CanopyProps) {
  const box = React.useRef(null as HTMLDivElement | null)
  const sky = React.useRef(null as HTMLCanvasElement | null)
  const layers = React.useRef([] as (HTMLCanvasElement | null)[])
  const ready = React.useRef(onReady)
  ready.current = onReady

  React.useEffect(() => {
    const el = box.current
    if (!el) return
    let size = { w: 0, h: 0 }
    let job = 0
    let alive = true
    let seen = !lazy
    let drawn = false
    const draw = () => {
      cancelAnimationFrame(job)
      const w = el.clientWidth
      const h = el.clientHeight
      if (w < 2 || h < 2) return
      size = { w, h }
      // one canvas per frame, so the main thread never stalls for long
      const work = [
        () => sky.current && drawSky(sky.current, w, h, scheme, seed),
        ...LAYERS.map((_, i) => () => {
          const cv = layers.current[i]
          // the layer box is larger than the stage (see .ovs-layer), so plan for its own size
          if (cv && cv.parentElement) drawLayer(cv, cv.parentElement.clientWidth, cv.parentElement.clientHeight, i, seed, palette, scheme)
        }),
      ]
      let i = 0
      const next = () => {
        if (!alive) return
        try {
          work[i]()
        } catch {
          /* a canvas that cannot draw leaves the CSS sky behind it */
        }
        i++
        if (i < work.length) job = requestAnimationFrame(next)
        else {
          drawn = true
          el.setAttribute("data-drawn", "")
          ready.current?.()
        }
      }
      job = requestAnimationFrame(next)
    }
    const ro = new ResizeObserver(() => {
      if (!seen) return
      const w = el.clientWidth
      const h = el.clientHeight
      // mobile toolbars change the height by a little; do not regrow the forest for that
      if (drawn && Math.abs(w - size.w) < 40 && Math.abs(h - size.h) < 140) return
      draw()
    })
    ro.observe(el)
    let io: IntersectionObserver | null = null
    if (lazy) {
      io = new IntersectionObserver(
        (es) => {
          if (es.some((e) => e.isIntersecting) && !seen) {
            seen = true
            draw()
          }
        },
        { rootMargin: "900px 0px" },
      )
      io.observe(el)
    } else draw()
    return () => {
      alive = false
      cancelAnimationFrame(job)
      ro.disconnect()
      io?.disconnect()
    }
  }, [seed, scheme, palette, lazy])

  return (
    <div ref={box} className={"ovs-canopy " + (className || "")} aria-hidden="true">
      <div className="ovs-skybox" data-sky>
        <canvas ref={sky} className="ovs-cv ovs-skycv" />
      </div>
      {LAYERS.map((_, i) => (
        <div key={i} className="ovs-layer" data-layer={i}>
          <div className="ovs-zoom" data-zoom={i}>
            <div className={"ovs-sway ovs-sway-" + i}>
              <canvas ref={(c) => { layers.current[i] = c }} className="ovs-cv" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

type PhotoProps = {
  src: string
  season: OvsSeason
  scheme: "light" | "dark"
  /** Turn the photo upside down (looking up, any way round is still the sky). */
  turn?: boolean
  onReady?: () => void
  onFail?: () => void
}

/**
 * The real canopy: one photo, graded per season and scheme in canvas, plus a
 * soft-focus copy of its rim that rushes past when you rise through it. On a
 * portrait screen the photo is turned a quarter, so a phone gets a full ring
 * of trees instead of a slice of one.
 */
function PhotoCanopy({ src, season, scheme, turn, onReady, onFail }: PhotoProps) {
  const box = React.useRef(null as HTMLDivElement | null)
  const base = React.useRef(null as HTMLCanvasElement | null)
  const fore = React.useRef(null as HTMLCanvasElement | null)
  const cbs = React.useRef({ onReady, onFail })
  cbs.current = { onReady, onFail }
  const [portrait, setPortrait] = React.useState(false)

  React.useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setPortrait(el.clientHeight > el.clientWidth * 1.05))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  React.useEffect(() => {
    let alive = true
    const img = document.createElement("img")
    img.decoding = "async"
    const paint = () => {
      const cv = base.current
      const fv = fore.current
      if (!cv || !fv) return
      const iw = img.naturalWidth
      const ih = img.naturalHeight
      const W = portrait ? ih : iw
      const H = portrait ? iw : ih
      cv.width = W
      cv.height = H
      const ctx = cv.getContext("2d", { willReadFrequently: true })
      if (!ctx) throw new Error("no 2d")
      ctx.save()
      if (portrait) {
        ctx.translate(W, 0)
        ctx.rotate(Math.PI / 2)
      }
      if (turn) {
        ctx.translate(iw, ih)
        ctx.rotate(Math.PI)
      }
      ctx.drawImage(img, 0, 0)
      ctx.restore()
      const dark = scheme === "dark"
      // only seasons that recolour leaves (and dark) need the per-pixel pass; banyan and summer use the photo as it is
      if (season === "autumn" || season === "blossom" || dark) {
        const data = ctx.getImageData(0, 0, W, H)
        const a = data.data
        const px = [0, 0, 0]
        for (let y = 0; y < H; y++) {
          const yy = y / (H - 1)
          for (let x = 0; x < W; x++) {
            const o = (y * W + x) * 4
            px[0] = a[o]
            px[1] = a[o + 1]
            px[2] = a[o + 2]
            gradePixel(px, yy, season, dark)
            a[o] = px[0]
            a[o + 1] = px[1]
            a[o + 2] = px[2]
          }
        }
        ctx.putImageData(data, 0, 0)
      }
      // the rim, out of focus, for the rise
      fv.width = Math.round(W / 2)
      fv.height = Math.round(H / 2)
      const f = fv.getContext("2d")
      if (f) {
        f.filter = "blur(7px)"
        f.drawImage(cv, 0, 0, fv.width, fv.height)
        f.filter = "none"
        f.globalCompositeOperation = "destination-in"
        const gr = f.createRadialGradient(fv.width / 2, fv.height / 2, Math.min(fv.width, fv.height) * 0.22, fv.width / 2, fv.height / 2, Math.max(fv.width, fv.height) * 0.62)
        gr.addColorStop(0, "rgba(0,0,0,0)")
        gr.addColorStop(1, "rgba(0,0,0,1)")
        f.fillStyle = gr
        f.fillRect(0, 0, fv.width, fv.height)
        f.globalCompositeOperation = "source-over"
      }
      box.current?.setAttribute("data-drawn", "")
    }
    img.onload = () => {
      if (!alive) return
      try {
        paint()
        cbs.current.onReady?.()
      } catch {
        cbs.current.onFail?.()
      }
    }
    img.onerror = () => {
      if (alive) cbs.current.onFail?.()
    }
    img.src = src
    return () => {
      alive = false
      img.onload = null
      img.onerror = null
    }
  }, [src, season, scheme, turn, portrait])

  return (
    <div ref={box} className="ovs-canopy ovs-photo" data-photo aria-hidden="true">
      <div className="ovs-layer" data-layer={0}>
        <div className="ovs-zoom" data-zoom={0}>
          <div className="ovs-sway ovs-sway-p">
            <canvas ref={base} className="ovs-cv ovs-pcv" />
          </div>
        </div>
      </div>
      <div className="ovs-layer ovs-fore" data-layer={1}>
        <div className="ovs-zoom" data-zoom={1}>
          <canvas ref={fore} className="ovs-cv ovs-pcv" />
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------- marks */

function Mark({ kind, uid }: { kind?: OvsMark; uid: string }) {
  const common = { className: "ovs-svg", viewBox: "0 0 24 24", "aria-hidden": true as const }
  switch (kind) {
    case "watch":
      return (
        <svg {...common} viewBox="0 0 30 24">
          <path fill="currentColor" d="M1 4.5h5.4l3.2 9.6 3.1-9.6h4.6l3.1 9.6 3.2-9.6H29L22.6 20h-4.4L15 10.6 11.8 20H7.4z" />
        </svg>
      )
    case "slash":
      return (
        <svg {...common}>
          <defs>
            <mask id={uid + "sl"}>
              <rect width="24" height="24" fill="#fff" />
              <path d="M16.2 7.6c-.9-1-2.3-1.6-4-1.6-2.2 0-3.8 1.1-3.8 2.8 0 1.8 1.6 2.4 3.8 2.9 2.3.5 3.9 1.2 3.9 3.1 0 1.8-1.7 3.1-4 3.1-1.8 0-3.3-.7-4.3-1.9" fill="none" stroke="#000" strokeWidth="2.6" strokeLinecap="round" />
            </mask>
          </defs>
          <rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="currentColor" mask={"url(#" + uid + "sl)"} />
        </svg>
      )
    case "scribe":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path d="M16.6 9.2A5.2 5.2 0 1 0 17 14.6M12 12h5.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      )
    case "knot":
      return (
        <svg {...common}>
          <path fill="currentColor" d="M12 1.5c2.7 2.8 2.7 5.8 0 8.6-2.7-2.8-2.7-5.8 0-8.6zm0 12.4c2.7 2.8 2.7 5.8 0 8.6-2.7-2.8-2.7-5.8 0-8.6zM1.5 12c2.8-2.7 5.8-2.7 8.6 0-2.8 2.7-5.8 2.7-8.6 0zm12.4 0c2.8-2.7 5.8-2.7 8.6 0-2.8 2.7-5.8 2.7-8.6 0z" />
        </svg>
      )
    case "venn":
      return (
        <svg {...common} viewBox="0 0 34 24">
          <path d="M10 3.5 18.5 12 10 20.5 1.5 12zM24 3.5 32.5 12 24 20.5 15.5 12z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <path fill="currentColor" d="M20 3.5C11 3.6 4.5 8.4 4.5 15c0 1.8.5 3.4 1.4 4.6L3.6 22l1.1 1 2.3-2.3c1.3.9 2.9 1.4 4.6 1.4 6.6 0 9.6-7.6 8.4-18.6zM9 17.6c2.4-3.6 5-6.1 8.3-8.2-2.6 2.6-4.9 5.3-7.2 9z" />
        </svg>
      )
  }
}

/** The studio's mark: leaves in a ring around a patch of sky. */
function BrandMark() {
  return (
    <svg className="ovs-svg ovs-brandmark" viewBox="0 0 32 32" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} transform={"rotate(" + i * 45 + " 16 16)"} d="M16 1.6c2.6 1.9 3.6 4.4 2.6 7.2-.6 1.6-1.6 2.4-2.6 2.8-1-.4-2-1.2-2.6-2.8-1-2.8 0-5.3 2.6-7.2z" fill="currentColor" opacity={i % 2 ? 0.55 : 1} />
      ))}
      <circle cx="16" cy="16" r="2.4" fill="currentColor" />
    </svg>
  )
}

function Logo({ logo, uid }: { logo: OvsLogo; uid: string }) {
  return (
    <span className={"ovs-logo ovs-logo-" + (logo.type || "sans")}>
      <Mark kind={logo.mark} uid={uid} />
      <span>{logo.name}</span>
    </span>
  )
}

/* -------------------------------------------------------------- word morph */

// a plain space inside an inline-block letter collapses to nothing
const NBSP = String.fromCharCode(160)
// the serif word is set condensed, like a compressed Didone; keep in step with .ovs-morph-word
const CONDENSE = 0.8

function WordMorph({ words, still }: { words: string[]; still: boolean }) {
  const [i, setI] = React.useState(0)
  const box = React.useRef(null as HTMLSpanElement | null)
  const word = React.useRef(null as HTMLSpanElement | null)
  const paused = React.useRef(false)
  const first = React.useRef(true)

  useIso(() => {
    const b = box.current
    const w = word.current
    if (!b || !w) return
    const width = w.offsetWidth * CONDENSE
    if (first.current || still) {
      first.current = false
      b.style.width = width + "px"
      return
    }
    const ctx = gsap.context(() => {
      gsap.to(b, { width, duration: 0.7, ease: "expo.inOut" })
      gsap.fromTo(w.children, { yPercent: 105, rotateX: -80, opacity: 0, filter: "blur(6px)" }, { yPercent: 0, rotateX: 0, opacity: 1, filter: "blur(0px)", duration: 0.9, stagger: 0.045, ease: "expo.out", delay: 0.12, clearProps: "filter" })
    })
    return () => ctx.revert()
  }, [i, still])

  React.useEffect(() => {
    if (still || words.length < 2) return
    const t = window.setInterval(() => {
      const w = word.current
      if (paused.current || !w || document.hidden) return
      gsap.to(w.children, {
        yPercent: -105,
        rotateX: 80,
        opacity: 0,
        filter: "blur(6px)",
        duration: 0.45,
        stagger: 0.03,
        ease: "power3.in",
        onComplete: () => setI((v) => (v + 1) % words.length),
      })
    }, 3200)
    return () => window.clearInterval(t)
  }, [still, words.length])

  // resize with the font (it scales with the viewport)
  React.useEffect(() => {
    const ro = new ResizeObserver(() => {
      if (box.current && word.current) box.current.style.width = word.current.offsetWidth * CONDENSE + "px"
    })
    if (word.current) ro.observe(word.current)
    return () => ro.disconnect()
  }, [i])

  return (
    <span className="ovs-morph" ref={box} onPointerEnter={() => (paused.current = true)} onPointerLeave={() => (paused.current = false)}>
      <span className="ovs-morph-word" ref={word} key={i}>
        {Array.from(words[i] || "").map((ch, k) => (
          <span key={k} className="ovs-ch">
            {ch === " " ? NBSP : ch}
          </span>
        ))}
      </span>
    </span>
  )
}

/* ---------------------------------------------------------- little pieces */

export function Split({ text, className, as = "h2" }: { text: string; className?: string; as?: "h2" | "h3" | "p" }) {
  const Tag = as
  const words = text.split(" ")
  return (
    <Tag className={className} data-split>
      {words.map((w, i) => (
        <React.Fragment key={i}>
          <span className="ovs-w">
            <span data-w>{w}</span>
          </span>
          {i < words.length - 1 ? " " : null}
        </React.Fragment>
      ))}
    </Tag>
  )
}

export function Kicker({ n, text }: { n: string; text: string }) {
  return (
    <p className="ovs-kicker" data-rv>
      <span className="ovs-kicker-n">( {n} )</span>
      <span>{text}</span>
    </p>
  )
}

function Arrow() {
  return (
    <svg className="ovs-svg ovs-arrow" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** A button that leans toward the pointer. */
function Magnet({ children, className, onClick, href, label }: { children: React.ReactNode; className: string; onClick?: (e: React.MouseEvent) => void; href?: string; label?: string }) {
  const ref = React.useRef(null as HTMLAnchorElement | null)
  const move = (e: React.PointerEvent) => {
    const el = ref.current
    if (!el || e.pointerType !== "mouse") return
    const r = el.getBoundingClientRect()
    gsap.to(el, { x: (e.clientX - r.left - r.width / 2) * 0.22, y: (e.clientY - r.top - r.height / 2) * 0.32, duration: 0.4, ease: "power3.out" })
  }
  const leave = () => {
    if (ref.current) gsap.to(ref.current, { x: 0, y: 0, duration: 0.8, ease: "elastic.out(1,0.45)" })
  }
  return (
    <a ref={ref} href={href || "#contact"} className={className} onClick={onClick} onPointerMove={move} onPointerLeave={leave} aria-label={label}>
      {children}
    </a>
  )
}

/* ------------------------------------------------------- service previews */

// Vatavan's own little pictures for each feature (drawn here; no photos of anyone)
function ServiceArt({ art }: { art?: OvsServiceArt }) {
  const card = <rect width="240" height="160" rx="14" fill="var(--ovs-card)" />
  switch (art) {
    case "tree": {
      // a small family tree: two founders, three children, grandchildren
      const n = (x: number, y: number, c: string, k: string) => <circle key={k} cx={x} cy={y} r="9" fill={c} stroke="var(--ovs-card)" strokeWidth="3" />
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <g stroke="var(--ovs-line)" strokeWidth="2" fill="none">
            <path d="M108 34h24M120 34v22M68 56h104M68 56v22M120 56v22M172 56v22M68 78v22M52 100h32M52 100v20M84 100v20M172 78v22M160 100h24M160 100v20M184 100v20" />
          </g>
          {n(108, 34, "var(--ovs-accent)", "a")}{n(132, 34, "var(--ovs-soft)", "b")}
          {n(68, 78, "var(--ovs-soft)", "c")}{n(120, 78, "var(--ovs-accent)", "d")}{n(172, 78, "var(--ovs-soft)", "e")}
          {n(52, 124, "var(--ovs-mist)", "f")}{n(84, 124, "var(--ovs-accent)", "g")}{n(160, 124, "var(--ovs-mist)", "h")}{n(184, 124, "var(--ovs-soft)", "i")}
          <circle cx="84" cy="124" r="14" fill="none" stroke="var(--ovs-accent)" strokeWidth="2" strokeDasharray="3 3" />
        </svg>
      )
    }
    case "traditions":
      // a lamp and a woven border
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <rect x="0" y="128" width="240" height="18" fill="var(--ovs-accent)" />
          {Array.from({ length: 20 }, (_, i) => <path key={i} d={"M" + (i * 12 + 6) + " 131l5 6-5 6-5-6z"} fill="var(--ovs-soft)" />)}
          <path d="M120 40c10 12 10 22 0 30-10-8-10-18 0-30z" fill="var(--ovs-soft)" />
          <path d="M120 52c4 5 4 10 0 13-4-3-4-8 0-13z" fill="#fff" opacity=".8" />
          <path d="M84 80h72c-4 18-18 28-36 28s-32-10-36-28z" fill="var(--ovs-accent)" />
          <rect x="108" y="106" width="24" height="10" rx="3" fill="var(--ovs-bark)" />
        </svg>
      )
    case "calendar":
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <rect x="40" y="22" width="160" height="118" rx="12" fill="var(--ovs-mist)" />
          <rect x="40" y="22" width="160" height="28" rx="12" fill="var(--ovs-accent)" />
          {Array.from({ length: 15 }, (_, i) => (
            <rect key={i} x={54 + (i % 5) * 28} y={60 + Math.floor(i / 5) * 24} width="18" height="16" rx="4"
              fill={i === 6 ? "var(--ovs-soft)" : i === 11 ? "var(--ovs-accent)" : "var(--ovs-card)"} />
          ))}
        </svg>
      )
    case "photos":
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <g transform="rotate(-6 92 84)">
            <rect x="40" y="34" width="104" height="96" rx="6" fill="#fff" stroke="var(--ovs-line)" />
            <rect x="48" y="42" width="88" height="66" rx="3" fill="var(--ovs-mist)" />
            <path d="M48 108l26-28 20 18 14-12 28 22z" fill="var(--ovs-soft)" />
          </g>
          <g transform="rotate(7 160 84)">
            <rect x="110" y="30" width="96" height="104" rx="6" fill="#fff" stroke="var(--ovs-line)" />
            <rect x="118" y="38" width="80" height="62" rx="3" fill="var(--ovs-mist)" />
            <circle cx="176" cy="56" r="8" fill="var(--ovs-soft)" />
            <path d="M118 100l24-26 18 16 12-10 26 20z" fill="var(--ovs-accent)" />
            <rect x="122" y="110" width="56" height="6" rx="3" fill="var(--ovs-line)" />
          </g>
        </svg>
      )
    case "privacy":
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <path d="M120 22l46 16v34c0 32-20 54-46 66-26-12-46-34-46-66V38z" fill="var(--ovs-accent)" />
          <rect x="102" y="74" width="36" height="30" rx="5" fill="var(--ovs-card)" />
          <path d="M108 74v-8a12 12 0 0124 0v8" fill="none" stroke="var(--ovs-card)" strokeWidth="5" />
          <circle cx="120" cy="88" r="4" fill="var(--ovs-accent)" />
        </svg>
      )
    default:
      // easy for elders: big letters and a QR-like square
      return (
        <svg className="ovs-svg" viewBox="0 0 240 160" aria-hidden="true">
          {card}
          <rect x="24" y="24" width="96" height="112" rx="14" fill="var(--ovs-mist)" />
          <text x="72" y="96" textAnchor="middle" fontSize="54" fontWeight="600" fill="var(--ovs-ink)">Aa</text>
          {Array.from({ length: 49 }, (_, i) => ((i * 7 + (i >> 2)) % 3 === 0 || [0, 1, 7, 8, 5, 6, 12, 13, 35, 36, 42, 43].includes(i)
            ? <rect key={i} x={138 + (i % 7) * 11} y={42 + Math.floor(i / 7) * 11} width="10" height="10" rx="1.5" fill="var(--ovs-ink)" /> : null))}
        </svg>
      )
  }
}

/* -------------------------------------------------------------- case mocks */

function CaseMock({ mock, name }: { mock?: OvsMock; name: string }) {
  if (mock === "mobile")
    return (
      <div className="ovs-mock ovs-mock-phone" data-mock>
        <div className="ovs-phone-notch" />
        <p className="ovs-mk-sm">Shared balance</p>
        <p className="ovs-mk-big">$8,240.12</p>
        <div className="ovs-phone-split">
          <span style={{ width: "58%" }} />
          <span style={{ width: "42%" }} />
        </div>
        {["Groceries", "Rent", "Trip fund"].map((t, i) => (
          <div className="ovs-mk-row" key={t}>
            <i style={{ background: ["var(--ovs-accent)", "#7d9cc4", "#c9a865"][i] }} />
            <span>{t}</span>
            <b>{["$184", "$1,450", "$620"][i]}</b>
          </div>
        ))}
      </div>
    )
  return (
    <div className="ovs-mock" data-mock>
      <div className="ovs-mk-bar">
        <i />
        <i />
        <i />
        <span>{name.toLowerCase()}.app</span>
      </div>
      <div className="ovs-mk-body">
        <div className="ovs-mk-side">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} data-on={i === 1 ? "" : undefined} />
          ))}
        </div>
        {mock === "chat" ? (
          <div className="ovs-mk-main">
            <div className="ovs-bubble">Pricing pushback, 3 min in. Try anchoring on the team plan.</div>
            <div className="ovs-bubble ovs-bubble-me">Nice. Mention the onboarding call?</div>
            <div className="ovs-bubble">Yes. Close rate goes up 18% when you do.</div>
            <div className="ovs-mk-wave">
              {Array.from({ length: 28 }, (_, i) => (
                <i key={i} style={{ height: 6 + Math.abs(Math.sin(i * 1.7)) * 22 + "px" }} />
              ))}
            </div>
          </div>
        ) : mock === "doc" ? (
          <div className="ovs-mk-main">
            <p className="ovs-mk-sm">Visit summary, auto-drafted</p>
            <p className="ovs-mk-h">Follow-up, knee pain</p>
            {[92, 78, 86, 60].map((w, i) => (
              <span className="ovs-mk-line" key={i} style={{ width: w + "%" }} />
            ))}
            <div className="ovs-mk-chips">
              <span>ICD-10 M25.561</span>
              <span>Plan reviewed</span>
            </div>
            {[70, 84].map((w, i) => (
              <span className="ovs-mk-line" key={i} style={{ width: w + "%" }} />
            ))}
          </div>
        ) : (
          <div className="ovs-mk-main">
            <div className="ovs-mk-kpis">
              {[["Active crews", "2,048"], ["On site", "1,612"], ["Alerts", "3"]].map((k) => (
                <div key={k[0]}>
                  <span>{k[0]}</span>
                  <b>{k[1]}</b>
                </div>
              ))}
            </div>
            <svg className="ovs-svg ovs-mk-chart" viewBox="0 0 300 110" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 90 C 30 84, 50 70, 80 74 S 130 50, 160 54 S 210 30, 240 28 S 280 14, 300 10 V110 H0z" fill="var(--ovs-soft)" opacity="0.5" />
              <path d="M0 90 C 30 84, 50 70, 80 74 S 130 50, 160 54 S 210 30, 240 28 S 280 14, 300 10" fill="none" stroke="var(--ovs-accent)" strokeWidth="2.5" />
            </svg>
          </div>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- the tree */

function GrowingTree({ seed }: { seed: number }) {
  const crown = React.useMemo(() => {
    const r = mulberry32(seed + 404)
    return Array.from({ length: 46 }, () => {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r())
      return { x: 182 + Math.cos(a) * d * 128, y: 132 + Math.sin(a) * d * 86, r: 10 + r() * 16, l: r() }
    })
  }, [seed])
  const tips = [
    [[96, 332], [262, 306]],
    [[70, 214], [292, 186], [122, 270]],
  ]
  return (
    <svg className="ovs-svg ovs-tree" viewBox="0 0 360 540" aria-hidden="true">
      <circle data-sun cx="300" cy="70" r="26" fill="var(--ovs-soft)" opacity="0.8" />
      <ellipse cx="180" cy="508" rx="130" ry="12" fill="var(--ovs-line)" />
      <g fill="none" stroke="var(--ovs-bark)" strokeLinecap="round">
        <path data-grow="0" pathLength={1} strokeWidth="9" d="M180 506 C 176 440, 188 380, 180 320 S 172 200, 182 120" />
        <path data-grow="1" pathLength={1} strokeWidth="4.5" d="M181 386 C 152 366, 122 354, 96 332" />
        <path data-grow="1" pathLength={1} strokeWidth="4.5" d="M180 356 C 210 340, 238 326, 262 306" />
        <path data-grow="2" pathLength={1} strokeWidth="3.5" d="M178 262 C 140 244, 104 238, 70 214" />
        <path data-grow="2" pathLength={1} strokeWidth="3.5" d="M182 232 C 220 216, 262 208, 292 186" />
        <path data-grow="2" pathLength={1} strokeWidth="3" d="M180 300 C 160 292, 140 286, 122 270" />
      </g>
      <g data-leaves="0">
        <path d="M180 470c-18-2-30-12-32-26 16 0 28 8 32 26z" fill="var(--ovs-accent)" />
        <path d="M181 462c16-6 30-4 38 8-14 6-28 4-38-8z" fill="var(--ovs-soft)" />
      </g>
      {tips.map((set, s) => (
        <g data-leaves={s + 1} key={s}>
          {set.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="17" fill="var(--ovs-accent)" />
              <circle cx={x + 9} cy={y - 8} r="12" fill="var(--ovs-soft)" />
              <circle cx={x - 10} cy={y - 5} r="9" fill="var(--ovs-leaf2)" />
            </g>
          ))}
        </g>
      ))}
      <g data-leaves="3">
        {crown.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r={c.r} fill={c.l > 0.66 ? "var(--ovs-soft)" : c.l > 0.33 ? "var(--ovs-leaf2)" : "var(--ovs-accent)"} opacity={0.82 + c.l * 0.18} />
        ))}
      </g>
    </svg>
  )
}

/* ------------------------------------------------------------- the page */

function Price({ value, currency, still }: { value: number; currency: string; still: boolean }) {
  const ref = React.useRef(null as HTMLSpanElement | null)
  const last = React.useRef(value)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const from = last.current
    last.current = value
    if (still || from === value) {
      el.textContent = currency + formatNumber(value)
      return
    }
    const o = { v: from }
    const t = gsap.to(o, { v: value, duration: 0.7, ease: "expo.out", onUpdate: () => (el.textContent = currency + formatNumber(Math.round(o.v))) })
    return () => {
      t.kill()
    }
  }, [value, currency, still])
  return <span ref={ref}>{currency + formatNumber(value)}</span>
}

function Clock({ timeZone }: { timeZone: string }) {
  const [t, setT] = React.useState("")
  React.useEffect(() => {
    let f: Intl.DateTimeFormat
    try {
      f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone })
    } catch {
      f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })
    }
    const tick = () => setT(f.format(new Date()))
    tick()
    const id = window.setInterval(tick, 15000)
    return () => window.clearInterval(id)
  }, [timeZone])
  return <time>{t || "--:--"}</time>
}

function readScheme(theme: "auto" | "light" | "dark") {
  if (theme !== "auto") return theme
  if (typeof document === "undefined") return "light"
  return document.documentElement.classList.contains("dark") || document.body.classList.contains("dark") ? "dark" : "light"
}

export default function OverstoryStudioLanding({
  brand = "Overstory",
  links = DEFAULT_LINKS,
  status = null,
  hero,
  logos = DEFAULT_LOGOS as OvsLogo[],
  manifesto = DEFAULT_MANIFESTO,
  stats = DEFAULT_STATS,
  services,
  work,
  process,
  quotes = DEFAULT_QUOTES as OvsQuote[],
  pricing,
  faq,
  cta = DEFAULT_CTA,
  footer = DEFAULT_FOOTER,
  email = "hello@overstory.studio",
  currency = "$",
  season = "summer",
  photo = OVS_PHOTO,
  seed = 7,
  theme = "auto",
  themeToggle = true,
  onBook,
  onSubscribe,
  bookLabel = "Book a call",
  logoSrc,
  extra,
  extraCount = 1,
  height = "100svh",
  className = "",
}: OverstoryStudioLandingProps) {
  const uid = "ovs" + React.useId().replace(/[^a-zA-Z0-9]/g, "")
  const root = React.useRef(null as HTMLDivElement | null)
  const H = { ...DEFAULT_HERO, ...hero }
  const words = H.words && H.words.length ? H.words : DEFAULT_HERO.words
  const svc = services === null ? null : {
    kicker: services?.kicker || "What we grow",
    title: services?.title || "One team for the brand, the product and the code behind it.",
    text: services?.text || "Pick a single sprint or keep the whole crew. Either way you get senior people who have shipped this before.",
    items: services?.items || (DEFAULT_SERVICES as OvsService[]),
  }
  const wk = work === null ? null : {
    kicker: work?.kicker || "Selected work",
    title: work?.title || "Products we helped grow.",
    next: work?.next || "Your product, next",
    items: work?.items || (DEFAULT_CASES as OvsCase[]),
  }
  const pr = process === null ? null : { kicker: process?.kicker || "How we work", title: process?.title || "From seed to canopy in eight weeks.", steps: process?.steps || DEFAULT_STEPS }
  const pc = pricing === null ? null : {
    kicker: pricing?.kicker || "Engagements",
    title: pricing?.title || "Simple pricing. No surprises at the end of the month.",
    text: pricing?.text || "Every engagement starts with a free 30-minute call and a written plan.",
    plans: pricing?.plans || (DEFAULT_PLANS as OvsPlan[]),
    quarterlyNote: pricing?.quarterlyNote === "" ? "" : pricing?.quarterlyNote || "Save 10%",
  }
  const fq = faq === null ? null : { kicker: faq?.kicker || "Questions", title: faq?.title || "Things founders ask us first.", text: faq?.text || "Anything else, write to us. A founder answers every email.", items: faq?.items || DEFAULT_FAQ }
  const ft = footer === null ? null : {
    columns: footer?.columns || DEFAULT_FOOTER.columns,
    city: footer?.city || DEFAULT_FOOTER.city,
    timeZone: footer?.timeZone || DEFAULT_FOOTER.timeZone,
    note: footer?.note || DEFAULT_FOOTER.note,
    blurb: footer?.blurb || "",
  }
  const pal = SEASONS[season] || SEASONS.summer

  const [scheme, setScheme] = React.useState("light" as "light" | "dark")
  const [override, setOverride] = React.useState(null as null | "light" | "dark")
  const [still, setStill] = React.useState(false)
  const [menu, setMenu] = React.useState(false)
  const [photoFail, setPhotoFail] = React.useState(false)
  const usePhoto = !!photo && !photoFail
  const [active, setActive] = React.useState("")
  const [svcOpen, setSvcOpen] = React.useState(-1)
  const [svcHover, setSvcHover] = React.useState(0)
  const [quarterly, setQuarterly] = React.useState(false)
  const [faqOpen, setFaqOpen] = React.useState(0)
  const [quote, setQuote] = React.useState(0)
  const [quotePaused, setQuotePaused] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const [caseIdx, setCaseIdx] = React.useState(0)
  const heroIn = React.useRef(null as null | (() => void))
  const heroReady = React.useRef(false)
  const gust = React.useRef(null as null | ((x: number) => void))

  // scheme: an explicit theme, else the nav switch, else the host's .dark class
  React.useEffect(() => {
    const apply = () => setScheme(override || readScheme(theme))
    apply()
    if (theme !== "auto" || override) return
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => mo.disconnect()
  }, [theme, override])

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const on = () => setStill(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])

  const go = React.useCallback((href?: string) => (e?: React.MouseEvent) => {
    if (!href || !href.startsWith("#") || href.length < 2) return
    const el = root.current?.querySelector('[data-sec="' + href.slice(1) + '"]')
    if (!el) return
    e?.preventDefault()
    setMenu(false)
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
  }, [])

  const num = (k: number) => "0" + (k + (wk ? 1 : extra ? extraCount : 0))
  const book = (from: string) => (e: React.MouseEvent) => {
    if (onBook) {
      e.preventDefault()
      onBook(from)
    } else go("#begin")(e)
  }

  // nav: solid once you leave the top, always visible, active link follows the section in view
  React.useEffect(() => {
    const r = root.current
    if (!r) return
    let last = window.scrollY
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const y = window.scrollY
        const top = r.getBoundingClientRect().top + y
        r.toggleAttribute("data-solid", y > top + 40)
        // the header stays put (hiding it on every small scroll made it jitter on phones and trackpads)
        last = y
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    onScroll()
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) if (e.isIntersecting) setActive((e.target as HTMLElement).dataset.sec || "")
      },
      { rootMargin: "-45% 0px -50% 0px" },
    )
    r.querySelectorAll("[data-sec]").forEach((s) => io.observe(s))
    return () => {
      window.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [])

  // phone menu: Escape closes, focus moves in and comes back
  const menuBtn = React.useRef(null as HTMLButtonElement | null)
  const sheet = React.useRef(null as HTMLDivElement | null)
  React.useEffect(() => {
    if (!menu) return
    const first = sheet.current?.querySelector("a,button") as HTMLElement | null
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(false)
        menuBtn.current?.focus()
      }
      if (e.key === "Tab" && sheet.current) {
        const f = Array.from(sheet.current.querySelectorAll("a,button")) as HTMLElement[]
        if (!f.length) return
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault()
          f[f.length - 1].focus()
        } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault()
          f[0].focus()
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [menu])

  /* ------------------------------------------------ the scroll storyboard */
  useIso(() => {
    const r = root.current
    if (!r) return
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia()
      mm.add({ motion: "(prefers-reduced-motion: no-preference)", wide: "(min-width: 820px)", fine: "(hover: hover) and (pointer: fine)" }, (c) => {
        const { motion, wide, fine } = c.conditions as { motion: boolean; wide: boolean; fine: boolean }
        const q = gsap.utils.selector(r)
        const heroEl = q("[data-hero]")[0] as HTMLElement
        const heroLayers = q("[data-hero] [data-layer]") as HTMLElement[]
        const heroZoom = q("[data-hero] [data-zoom]") as HTMLElement[]
        const photoMode = !!heroEl.querySelector("[data-photo]")
        const undo = [] as (() => void)[]

        if (!motion) {
          r.setAttribute("data-still", "")
          heroIn.current = null
          return () => r.removeAttribute("data-still")
        }

        /* 1. arrival: words rise (or, with a hero logo, the logo alone), then the trees close in around the sky */
        const logoFirst = q("[data-hero] .ovs-hero-logo").length > 0
        const intro = gsap.timeline({ defaults: { ease: "expo.out" } })
        intro.fromTo(q(".ovs-nav-in"), { y: -28, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1.2 }, 0.2)
        if (logoFirst) {
          intro.fromTo(q("[data-hero] .ovs-hero-logo"), { scale: 0.9, autoAlpha: 0, filter: "blur(10px)" }, { scale: 1, autoAlpha: 1, filter: "blur(0px)", duration: 1.8, clearProps: "filter" }, 0.3)
          gsap.set(q("[data-hero] .ovs-status, [data-hero] .ovs-meaning"), { autoAlpha: 0, y: 16 })
          gsap.set(q("[data-hero] .ovs-line > span"), { yPercent: 115, rotate: 2.5 })
        } else intro
          .fromTo(q("[data-hero] .ovs-status"), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1 }, 0.25)
          .fromTo(q("[data-hero] .ovs-line > span"), { yPercent: 115, rotate: 2.5 }, { yPercent: 0, rotate: 0, duration: 1.5, stagger: 0.12 }, 0.3)
          .fromTo(q("[data-hero] .ovs-trusted, [data-hero] .ovs-meaning"), { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1 }, 0.9)
        intro
          .fromTo(q("[data-hero] .ovs-logos .ovs-logo"), { y: 22, autoAlpha: 0, filter: "blur(8px)" }, { y: 0, autoAlpha: 1, filter: "blur(0px)", duration: 1.1, stagger: 0.07, clearProps: "filter" }, 1.0)
          .fromTo(q("[data-hero] .ovs-cue"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 1 }, 1.6)
        gsap.set(heroLayers, { autoAlpha: 0 })
        if (!photoMode) gsap.set(q("[data-hero] [data-sky]"), { scale: 1.08 })
        let entered = false
        heroIn.current = () => {
          if (entered) return
          entered = true
          if (photoMode) {
            // the eye adjusting: the canopy comes into focus as it settles
            gsap.set(heroLayers[1], { autoAlpha: 1 })
            gsap.fromTo(heroLayers[0], { autoAlpha: 0, scale: 1.24, rotate: -4, filter: "blur(18px) brightness(1.25)" }, { autoAlpha: 1, scale: 1, rotate: 0, filter: "blur(0px) brightness(1)", duration: 2.9, ease: "expo.out", clearProps: "filter" })
            return
          }
          gsap.to(q("[data-hero] [data-sky]"), { scale: 1, duration: 2.6, ease: "expo.out" })
          gsap.fromTo(heroLayers, { autoAlpha: 0, scale: (i: number) => 1.45 + i * 0.28, rotate: (i: number) => (i % 2 ? -6 : 6) }, { autoAlpha: 1, scale: 1, rotate: 0, duration: 2.6, stagger: 0.14, ease: "expo.out" })
        }
        if (heroReady.current) heroIn.current()

        /* 2. rise: scroll lifts you through the layers and out into open sky */
        const rise = gsap.timeline({ scrollTrigger: { trigger: heroEl, start: "top top", end: "bottom bottom", scrub: 0.9 } })
        const zs = [1.55, 1.95, 2.6, 3.6]
        const rs = [2, -3, 5, -9]
        if (photoMode) {
          // into the gap in the trees, with the near leaves rushing past out of focus
          rise
            .to(heroZoom[0], { scale: 2.5, rotate: 6, ease: "power2.in", duration: 1 }, 0)
            .fromTo(heroZoom[1], { scale: 1.04, opacity: 0 }, { scale: 3.6, opacity: 1, ease: "power2.in", duration: 0.7 }, 0.04)
            .to(heroZoom[1], { opacity: 0, ease: "none", duration: 0.25 }, 0.74)
        } else {
          heroZoom.forEach((z, i) => rise.to(z, { scale: zs[i], rotate: rs[i], ease: "power2.in", duration: 1 }, 0))
          rise.to(q("[data-hero] [data-sky] canvas"), { scale: 1.22, ease: "none", duration: 1 }, 0)
        }
        if (logoFirst) rise
          // the logo steps back and the words arrive, then everything lifts away as before
          .to(q("[data-hero] .ovs-hero-logo"), { autoAlpha: 0, scale: 0.82, y: () => -window.innerHeight * 0.06, ease: "power1.in", duration: 0.12 }, 0)
          .to(q("[data-hero] .ovs-status, [data-hero] .ovs-meaning"), { autoAlpha: 1, y: 0, ease: "power2.out", duration: 0.12 }, 0.08)
          .to(q("[data-hero] .ovs-line > span"), { yPercent: 0, rotate: 0, ease: "power2.out", duration: 0.14, stagger: 0.02 }, 0.07)
        rise
          .to(q("[data-hero] .ovs-copy"), { y: () => -window.innerHeight * 0.16, scale: 0.92, autoAlpha: 0, filter: "blur(10px)", ease: "power1.in", duration: logoFirst ? 0.3 : 0.5 }, logoFirst ? 0.3 : 0.05)
          .to(q("[data-hero] .ovs-cue"), { autoAlpha: 0, duration: 0.1 }, 0)
          .fromTo(q("[data-hero] .ovs-veil"), { yPercent: 50 }, { yPercent: -50, ease: "power1.inOut", duration: 0.55 }, 0.45)
          .fromTo(q("[data-hero] .ovs-above"), { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.25 }, 0.62)

        /* pointer parallax and a gust on click */
        if (fine) {
          const depth = photoMode ? [16, 48] : [8, 14, 24, 40]
          const xs = heroLayers.map((l) => gsap.quickTo(l, "x", { duration: 1.4, ease: "power3.out" }))
          const ys = heroLayers.map((l) => gsap.quickTo(l, "y", { duration: 1.4, ease: "power3.out" }))
          const cx = gsap.quickTo(q("[data-hero] .ovs-copy"), "x", { duration: 1.6, ease: "power3.out" })
          const onMove = (e: PointerEvent) => {
            const b = heroEl.getBoundingClientRect()
            const nx = (e.clientX - b.left) / b.width - 0.5
            const ny = (e.clientY - b.top) / window.innerHeight - 0.5
            heroLayers.forEach((_, i) => {
              xs[i](-nx * depth[i])
              ys[i](-ny * depth[i] * 0.7)
            })
            cx(nx * 6)
          }
          heroEl.addEventListener("pointermove", onMove)
          undo.push(() => heroEl.removeEventListener("pointermove", onMove))
        }
        gust.current = (x: number) => {
          const dir = x < 0.5 ? 1 : -1
          heroLayers.forEach((l, i) => {
            gsap.timeline()
              .to(l, { rotate: dir * (0.6 + i * 0.5), duration: 0.35 + i * 0.05, ease: "power2.out" })
              .to(l, { rotate: 0, duration: 1.6, ease: "elastic.out(1,0.35)" })
          })
          const burst = q("[data-hero] [data-fall='burst']") as HTMLElement[]
          burst.forEach((leaf, i) => {
            const b = heroEl.getBoundingClientRect()
            gsap.killTweensOf(leaf)
            gsap.fromTo(
              leaf,
              { x: b.width * (0.15 + Math.random() * 0.7), y: -40, rotate: Math.random() * 360, autoAlpha: 1 },
              { x: "+=" + (dir * (80 + Math.random() * 220)), y: window.innerHeight * (0.7 + Math.random() * 0.5), rotate: "+=" + (220 + Math.random() * 300), duration: 3.2 + Math.random() * 2, delay: i * 0.06, ease: "power1.in", onComplete: () => { gsap.set(leaf, { autoAlpha: 0 }) } },
            )
          })
        }
        undo.push(() => (gust.current = null))

        /* falling leaves, always a few in the air */
        const falling = q("[data-hero] [data-fall='idle']") as HTMLElement[]
        const fall = (leaf: HTMLElement, delay: number) => {
          const b = heroEl.getBoundingClientRect()
          gsap.fromTo(
            leaf,
            { x: b.width * Math.random(), y: -60, rotate: Math.random() * 360, autoAlpha: 0.9 },
            { y: window.innerHeight + 60, x: "+=" + (Math.random() * 240 - 120), rotate: "+=" + (Math.random() * 540 - 270), duration: 11 + Math.random() * 8, delay, ease: "none", onComplete: () => fall(leaf, Math.random() * 3) },
          )
        }
        falling.forEach((l, i) => fall(l, 1.6 + i * 2.4))
        q("[data-fall] > *").forEach((inner: Element, i: number) => gsap.to(inner, { rotateX: 70, rotateY: 30, x: i % 2 ? 16 : -16, duration: 1.4 + (i % 3) * 0.5, yoyo: true, repeat: -1, ease: "sine.inOut" }))

        /* 3. headings and blocks reveal as they arrive */
        q("[data-split]").forEach((h: Element) => {
          gsap.fromTo(h.querySelectorAll("[data-w]"), { yPercent: 115, rotate: 3 }, { yPercent: 0, rotate: 0, duration: 1.3, stagger: 0.045, ease: "expo.out", scrollTrigger: { trigger: h, start: "top 88%", once: true } })
        })
        const rv = q("[data-rv]") as HTMLElement[]
        gsap.set(rv, { autoAlpha: 0, y: 34 })
        ScrollTrigger.batch(rv, { start: "top 90%", once: true, onEnter: (b) => gsap.to(b, { autoAlpha: 1, y: 0, duration: 1.1, stagger: 0.08, ease: "expo.out", overwrite: true }) })

        /* 4. manifesto reads itself in */
        const man = q("[data-manifesto]")[0]
        if (man) {
          gsap.fromTo(man.querySelectorAll("[data-mw]"), { opacity: 0.12 }, { opacity: 1, stagger: 0.08, ease: "none", scrollTrigger: { trigger: man, start: "top 78%", end: "bottom 45%", scrub: true } })
          gsap.fromTo(man.querySelectorAll(".ovs-pic"), { scale: 0, rotate: -12 }, { scale: 1, rotate: 0, ease: "back.out(2)", duration: 0.9, stagger: 0.2, scrollTrigger: { trigger: man, start: "top 60%", once: true } })
        }
        q("[data-count]").forEach((el: Element) => {
          const e = el as HTMLElement
          const to = Number(e.dataset.count)
          const dec = Number(e.dataset.dec || 0)
          const o = { v: 0 }
          e.textContent = (e.dataset.pre || "") + formatNumber(0, dec) + (e.dataset.suf || "")
          gsap.to(o, { v: to, duration: 2.2, ease: "expo.out", scrollTrigger: { trigger: e, start: "top 88%", once: true }, onUpdate: () => (e.textContent = (e.dataset.pre || "") + formatNumber(o.v, dec) + (e.dataset.suf || "")) })
        })
        q(".ovs-stat-rule").forEach((el: Element) => gsap.fromTo(el, { scaleX: 0 }, { scaleX: 1, duration: 1.4, ease: "expo.inOut", scrollTrigger: { trigger: el, start: "top 90%", once: true } }))

        /* 5. services: rows draw their rules, the preview follows the cursor */
        gsap.fromTo(q(".ovs-svc-row"), { "--ovs-rule": 0 }, { "--ovs-rule": 1, duration: 1.4, stagger: 0.08, ease: "expo.inOut", scrollTrigger: { trigger: q(".ovs-svc-list")[0], start: "top 85%", once: true } })
        const list = q(".ovs-svc-list")[0] as HTMLElement | undefined
        const prev = q(".ovs-svc-prev")[0] as HTMLElement | undefined
        if (fine && list && prev) {
          const px = gsap.quickTo(prev, "x", { duration: 0.6, ease: "power3.out" })
          const py = gsap.quickTo(prev, "y", { duration: 0.6, ease: "power3.out" })
          const pr = gsap.quickTo(prev, "rotate", { duration: 0.8, ease: "power3.out" })
          let lx = 0
          const mv = (e: PointerEvent) => {
            const b = list.getBoundingClientRect()
            const x = e.clientX - b.left
            px(x + 28)
            py(e.clientY - b.top - 90)
            pr(clamp((x - lx) * 0.6, -10, 10))
            lx = x
          }
          const en = () => gsap.to(prev, { autoAlpha: 1, scale: 1, duration: 0.5, ease: "expo.out" })
          const lv = () => gsap.to(prev, { autoAlpha: 0, scale: 0.6, duration: 0.4, ease: "power3.in" })
          gsap.set(prev, { autoAlpha: 0, scale: 0.6 })
          list.addEventListener("pointermove", mv)
          list.addEventListener("pointerenter", en)
          list.addEventListener("pointerleave", lv)
          undo.push(() => {
            list.removeEventListener("pointermove", mv)
            list.removeEventListener("pointerenter", en)
            list.removeEventListener("pointerleave", lv)
          })
        }

        /* 6. work: a horizontal track on wide screens, cards that lean with the speed */
        const workEl = q("[data-work]")[0] as HTMLElement | undefined
        const track = q("[data-track]")[0] as HTMLElement | undefined
        const stage = q("[data-workstage]")[0] as HTMLElement | undefined
        if (wide && workEl && track && stage) {
          workEl.setAttribute("data-h", "")
          const dist = () => Math.max(0, track.scrollWidth - stage.clientWidth)
          const fit = () => {
            workEl.style.height = stage.offsetHeight + dist() + "px"
          }
          fit()
          ScrollTrigger.addEventListener("refreshInit", fit)
          const cards = q("[data-card]") as HTMLElement[]
          const skew = gsap.quickTo(cards, "skewX", { duration: 0.5, ease: "power3.out" })
          const slide = gsap.to(track, {
            x: () => -dist(),
            ease: "none",
            scrollTrigger: {
              trigger: workEl,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.7,
              invalidateOnRefresh: true,
              onUpdate: (s) => {
                skew(clamp(s.getVelocity() / -260, -6, 6))
                setCaseIdx(stepAt(s.progress, cards.length))
                const bar = q("[data-bar]")[0] as HTMLElement | undefined
                if (bar) bar.style.transform = "scaleX(" + s.progress + ")"
              },
              onLeave: () => skew(0),
              onLeaveBack: () => skew(0),
            },
          })
          cards.forEach((card) => {
            const m = card.querySelector("[data-mock]")
            if (m) gsap.fromTo(m, { xPercent: 12, rotate: 2 }, { xPercent: -12, rotate: -2, ease: "none", scrollTrigger: { trigger: card, containerAnimation: slide, start: "left right", end: "right left", scrub: true } })
          })
          undo.push(() => {
            ScrollTrigger.removeEventListener("refreshInit", fit)
            workEl.removeAttribute("data-h")
            workEl.style.height = ""
          })
        }

        /* 7. process: the tree grows with the steps */
        const proc = q("[data-process]")[0] as HTMLElement | undefined
        if (proc) {
          const grow = gsap.timeline({ scrollTrigger: { trigger: proc.querySelector(".ovs-steps"), start: "top 65%", end: "bottom 70%", scrub: 0.8 } })
          gsap.set(proc.querySelectorAll("[data-grow]"), { strokeDasharray: 1, strokeDashoffset: 1 })
          gsap.set(proc.querySelectorAll("[data-leaves] > *"), { scale: 0, transformOrigin: "50% 50%" })
          for (let s = 0; s < 4; s++) {
            const stems = proc.querySelectorAll('[data-grow="' + s + '"]')
            if (stems.length) grow.to(stems, { strokeDashoffset: 0, duration: 1, ease: "none" }, s)
            grow.to(proc.querySelectorAll('[data-leaves="' + s + '"] > *'), { scale: 1, duration: 0.7, stagger: s === 3 ? 0.01 : 0.12, ease: "back.out(2.2)" }, s + 0.45)
          }
          grow.fromTo(proc.querySelector("[data-sun]"), { attr: { cy: 210 } }, { attr: { cy: 70 }, duration: 4, ease: "none" }, 0)
          proc.querySelectorAll(".ovs-step").forEach((st) => ScrollTrigger.create({ trigger: st, start: "top 62%", end: "bottom 62%", toggleClass: { targets: st, className: "ovs-on" } }))
        }

        /* 8. finale: you drop back down into the trees */
        const fin = q("[data-fin]")[0] as HTMLElement | undefined
        if (fin) {
          const tl = gsap.timeline({ scrollTrigger: { trigger: fin, start: "top 75%", end: "bottom bottom", scrub: 0.9 } })
          tl.fromTo(fin.querySelector(".ovs-window"), { "--ovs-wi": "9%", "--ovs-wr": "40px" }, { "--ovs-wi": "0%", "--ovs-wr": "0px", ease: "power2.inOut", duration: 0.6 }, 0)
          const fz = fin.querySelectorAll("[data-zoom]")
          if (fin.querySelector("[data-photo]")) {
            // the rise in reverse: down out of the sky, through the near leaves, into the ring
            tl.fromTo(fz[0], { scale: 2.4, rotate: -6 }, { scale: 1, rotate: 0, ease: "power3.out", duration: 0.9 }, 0)
            tl.fromTo(fz[1], { scale: 3.4, opacity: 1 }, { scale: 1.05, opacity: 0, ease: "power3.out", duration: 0.7 }, 0)
          } else {
            const from = [1.5, 1.9, 2.5, 3.4]
            fz.forEach((z, i) => tl.fromTo(z, { scale: from[i], rotate: i % 2 ? 6 : -6 }, { scale: 1, rotate: 0, ease: "power3.out", duration: 0.9 }, 0))
          }
          tl.fromTo(fin.querySelector(".ovs-fin-copy"), { autoAlpha: 0, y: 60, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.4, ease: "power2.out" }, 0.45)
        }

        /* 9. footer: the wordmark rises letter by letter */
        const wm = q("[data-wordmark]")[0]
        if (wm) gsap.fromTo(wm.querySelectorAll("span"), { yPercent: 105 }, { yPercent: 0, duration: 1.4, stagger: 0.05, ease: "expo.out", scrollTrigger: { trigger: wm, start: "top 98%", once: true } })

        return () => {
          heroIn.current = null
          undo.forEach((f) => f())
        }
      })
    }, r)
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh())
    return () => {
      cancelAnimationFrame(raf)
      ctx.revert()
    }
    // the storyboard is built once (and again only if the photo gives way to
    // the generated canopy); content props only change text inside it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usePhoto])

  const onHeroReady = React.useCallback(() => {
    heroReady.current = true
    heroIn.current?.()
  }, [])

  // quotes: words rise on every change
  useIso(() => {
    if (still || !root.current) return
    const ws = root.current.querySelectorAll("[data-quote] [data-qw]")
    const t = gsap.fromTo(ws, { yPercent: 110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1, stagger: 0.02, ease: "expo.out" })
    return () => {
      t.kill()
    }
  }, [quote, still])

  const copyEmail = () => {
    const done = () => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    }
    if (navigator.clipboard) navigator.clipboard.writeText(email).then(done, done)
    else done()
  }

  const qs = quotes || []
  const curQuote = qs[quote % Math.max(1, qs.length)]
  const svcItems = svc?.items || []
  const style = {
    "--ovs-h": height,
    "--ovs-accent": pal.accent,
    "--ovs-soft": pal.soft,
  } as React.CSSProperties

  return (
    <div ref={root} className={"ovs-root " + className} data-scheme={scheme} data-season={season} data-photo={usePhoto ? "" : undefined} data-menu={menu ? "" : undefined} style={style}>
      <a className="ovs-skip" href={"#" + uid + "main"}>
        Skip to content
      </a>

      {/* ---------------------------------------------------------- nav */}
      <header className="ovs-nav">
        <div className="ovs-nav-in">
          <a className="ovs-brand" href="#top" onClick={(e) => { e.preventDefault(); root.current?.scrollIntoView({ behavior: still ? "auto" : "smooth" }) }}>
            {logoSrc ? <img className="ovs-brandlogo" src={logoSrc} alt={brand} width={150} height={44} /> : <><BrandMark /><span>{brand}</span></>}
          </a>
          <nav className="ovs-links" aria-label="Main">
            {links.map((l) => (
              <a key={l.label} href={l.href || "#"} onClick={go(l.href)} data-on={l.href && active === l.href.slice(1) ? "" : undefined}>
                {l.label}
              </a>
            ))}
          </nav>
          <div className="ovs-nav-end">
            {themeToggle ? (
              <button type="button" className="ovs-icon-btn" onClick={() => setOverride(scheme === "dark" ? "light" : "dark")} aria-label={scheme === "dark" ? "Switch to daylight" : "Switch to dusk"}>
                <svg className="ovs-svg" viewBox="0 0 24 24" aria-hidden="true">
                  {scheme === "dark" ? (
                    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                      <circle cx="12" cy="12" r="4.2" />
                      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
                    </g>
                  ) : (
                    <path d="M20 14.6A8.4 8.4 0 0 1 9.4 4a8.4 8.4 0 1 0 10.6 10.6z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  )}
                </svg>
              </button>
            ) : null}
            <Magnet className="ovs-btn ovs-btn-dark ovs-nav-cta" href="#begin" onClick={book("nav")}>
              <span>{bookLabel}</span>
              <Arrow />
            </Magnet>
            <button ref={menuBtn} type="button" className="ovs-icon-btn ovs-burger" aria-expanded={menu} aria-controls={uid + "menu"} aria-label="Menu" onClick={() => setMenu((m) => !m)}>
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>
      <div id={uid + "menu"} ref={sheet} className="ovs-sheet" role="dialog" aria-modal="true" aria-label="Menu" data-open={menu ? "" : undefined} hidden={!menu}>
        {links.map((l, i) => (
          <a key={l.label} href={l.href || "#"} onClick={go(l.href)} style={{ "--i": i } as React.CSSProperties}>
            <span>0{i + 1}</span>
            {l.label}
          </a>
        ))}
        <a href="#begin" className="ovs-btn ovs-btn-dark" onClick={book("menu")} style={{ "--i": links.length } as React.CSSProperties}>
          {bookLabel} <Arrow />
        </a>
      </div>

      <main id={uid + "main"}>
        {/* ---------------------------------------------------------- hero */}
        <section className="ovs-hero" data-hero data-sec="top" aria-label="Introduction">
          <div
            className="ovs-stage"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a,button")) return
              const b = e.currentTarget.getBoundingClientRect()
              gust.current?.((e.clientX - b.left) / b.width)
            }}
          >
            {usePhoto ? (
              <PhotoCanopy src={photo as string} season={season} scheme={scheme} onReady={onHeroReady} onFail={() => setPhotoFail(true)} />
            ) : (
              <Canopy seed={seed} scheme={scheme} palette={pal} onReady={onHeroReady} />
            )}
            <div className="ovs-falls" aria-hidden="true">
              {Array.from({ length: 14 }, (_, i) => (
                <span key={i} className="ovs-fall" data-fall={i < 5 ? "idle" : "burst"}>
                  <svg className="ovs-svg" viewBox="0 0 24 24" style={{ color: i % 3 ? "var(--ovs-accent)" : "var(--ovs-soft)" }}>
                    <path fill="currentColor" d="M2 12C6 5 14 3.5 22 12c-8 8.5-16 7-20 0z" />
                    <path d="M3 12h17" stroke="rgba(0,0,0,.25)" strokeWidth="0.8" />
                  </svg>
                </span>
              ))}
            </div>
            {H.logo ? (
              <div className="ovs-hero-logo">
                <span><img src={H.logo} alt={brand} /></span>
                {H.promise ? (
                  <div className="ovs-hero-promise">
                    {H.promiseTitle ? <p className="ovs-hero-title">{H.promiseTitle}</p> : null}
                    <p className="ovs-hero-sub">{H.promise}</p>
                    <Magnet className="ovs-btn ovs-btn-dark ovs-btn-xl" href="#begin" onClick={book("hero")}>
                      <span>{bookLabel}</span>
                      <Arrow />
                    </Magnet>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="ovs-copy">
              {status ? (
                <p className="ovs-status">
                  <i />
                  {status}
                </p>
              ) : null}
              <h1 className="ovs-h1">
                <span className="ovs-line">
                  <span>{H.lead}</span>
                </span>
                <span className="ovs-line">
                  <span>
                    <span className="ovs-sr">{words[0]} </span>
                    <span aria-hidden="true">
                      <WordMorph words={words} still={still} />
                    </span>{" "}
                    {H.tail}
                  </span>
                </span>
              </h1>
              {H.meaning ? <p className="ovs-meaning">{H.meaning}</p> : null}
              {logos && logos.length ? (
                <>
                  <p className="ovs-trusted">{H.trusted}</p>
                  <div className="ovs-logos" role="list" aria-label={H.trusted}>
                    {[logos.slice(0, 2), logos.slice(2)].map((row, r) =>
                      row.length ? (
                        <div key={r} className="ovs-logo-row">
                          {row.map((l, i) => (
                            <span role="listitem" key={l.name + i}>
                              <Logo logo={l} uid={uid + "h" + r + i} />
                            </span>
                          ))}
                        </div>
                      ) : null,
                    )}
                  </div>
                </>
              ) : null}
            </div>
            <a className="ovs-cue" href="#story" onClick={go("#story")}>
              <span className="ovs-cue-line" />
              {H.cue}
            </a>
            <div className="ovs-veil" aria-hidden="true">
              <p className="ovs-above">Above the canopy</p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ manifesto */}
        {manifesto ? (
          <section className="ovs-sec ovs-manifesto" data-sec="story" aria-label="About">
            <div className="ovs-wrap">
              <Kicker n="01" text={manifesto.kicker || DEFAULT_MANIFESTO.kicker} />
              <p className="ovs-man" data-manifesto>
                {manifestoParts(manifesto.text || DEFAULT_MANIFESTO.text).map((p, i) =>
                  p.pic ? (
                    <span key={i} className={"ovs-pic ovs-pic-" + p.pic} aria-hidden="true">
                      {p.pic === "team" ? (
                        <>
                          <i>
                            <b>MO</b>
                          </i>
                          <i>
                            <b>DR</b>
                          </i>
                          <i>
                            <b>PN</b>
                          </i>
                        </>
                      ) : p.pic === "chart" ? (
                        <svg className="ovs-svg" viewBox="0 0 80 40">
                          <path d="M4 34 L20 26 L32 30 L48 16 L60 20 L76 6" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                          <circle cx="76" cy="6" r="4" fill="currentColor" />
                        </svg>
                      ) : (
                        <BrandMark />
                      )}
                    </span>
                  ) : (
                    <React.Fragment key={i}>
                      <span data-mw>{p.word}</span>{" "}
                    </React.Fragment>
                  ),
                )}
              </p>
              {stats && stats.length ? (
                <dl className="ovs-stats">
                  {stats.map((s) => (
                    <div key={s.label} className="ovs-stat" data-rv>
                      <span className="ovs-stat-rule" />
                      <dd data-count={s.value} data-dec={s.decimals || 0} data-pre={s.prefix || ""} data-suf={s.suffix || ""}>
                        {(s.prefix || "") + formatNumber(s.value, s.decimals || 0) + (s.suffix || "")}
                      </dd>
                      <dt>{s.label}</dt>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------- services */}
        {svc ? (
          <section className="ovs-sec ovs-services" data-sec="services" aria-labelledby={uid + "svc"}>
            <div className="ovs-wrap">
              <div className="ovs-head">
                <div>
                  <Kicker n="02" text={svc.kicker} />
                  <span id={uid + "svc"}>
                    <Split text={svc.title} className="ovs-h2" />
                  </span>
                </div>
                <p className="ovs-lede" data-rv>
                  {svc.text}
                </p>
              </div>
              <div className="ovs-svc-list" onPointerLeave={() => setSvcHover(svcOpen >= 0 ? svcOpen : 0)}>
                <div className="ovs-svc-prev" aria-hidden="true">
                  {svcItems.map((s, i) => (
                    <div key={i} className="ovs-svc-art" data-on={i === svcHover ? "" : undefined}>
                      <ServiceArt art={s.art} />
                    </div>
                  ))}
                </div>
                {svcItems.map((s, i) => {
                  const open = svcOpen === i
                  return (
                    <div key={s.title} className="ovs-svc-row" data-open={open ? "" : undefined} onPointerEnter={() => setSvcHover(i)}>
                      <h3 className="ovs-svc-h">
                        <button type="button" aria-expanded={open} aria-controls={uid + "svc" + i} onClick={() => setSvcOpen(open ? -1 : i)} onFocus={() => setSvcHover(i)}>
                          <span className="ovs-svc-n" aria-hidden="true"><i /></span>
                          <span className="ovs-svc-t">{s.title}</span>
                          <span className="ovs-svc-time">{s.time}</span>
                          <span className="ovs-plus" aria-hidden="true" />
                        </button>
                      </h3>
                      <div id={uid + "svc" + i} className="ovs-fold" role="region" aria-label={s.title}>
                        <div>
                          <div className="ovs-svc-body">
                            <p>{s.text}</p>
                            <ul>
                              {s.tags.map((t) => (
                                <li key={t}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        ) : null}

        {/* ----------------------------------------------------------- work */}
        {extra}
        {wk ? (
          <section className="ovs-work" data-work data-sec="work" aria-labelledby={uid + "wk"}>
            <div className="ovs-work-stage" data-workstage>
              <div className="ovs-wrap ovs-work-head">
                <div>
                  <Kicker n="03" text={wk.kicker} />
                  <span id={uid + "wk"}>
                    <Split text={wk.title} className="ovs-h2" />
                  </span>
                </div>
                <div className="ovs-work-meter" aria-hidden="true">
                  <span className="ovs-work-count">
                    {String(caseIdx + 1).padStart(2, "0")} / {String(wk.items.length + 1).padStart(2, "0")}
                  </span>
                  <span className="ovs-work-track">
                    <i data-bar />
                  </span>
                </div>
              </div>
              <div className="ovs-track" data-track>
                {wk.items.map((c, i) => (
                  <article key={c.client + i} className="ovs-card" data-card style={{ "--t1": (c.tint || ["#dfe8d6", "#9fbf7a"])[0], "--t2": (c.tint || ["#dfe8d6", "#9fbf7a"])[1] } as React.CSSProperties}>
                    <a href={c.href || "#contact"} onClick={c.href ? undefined : go("#contact")} className="ovs-card-link" aria-label={c.client + ": " + c.title}>
                      <div className="ovs-card-art">
                        <span className="ovs-card-sun" />
                        <CaseMock mock={c.mock} name={c.client} />
                      </div>
                      <div className="ovs-card-meta">
                        <p className="ovs-card-client">
                          <Mark kind={c.mark} uid={uid + "c" + i} />
                          {c.client}
                          <span>
                            {c.kind} · {c.year}
                          </span>
                        </p>
                        <h3 className="ovs-card-title">{c.title}</h3>
                        <p className="ovs-card-metric">
                          <b>{c.metric}</b>
                          <span>{c.metricLabel}</span>
                        </p>
                      </div>
                    </a>
                  </article>
                ))}
                <article className="ovs-card ovs-card-next" data-card>
                  <a href="#begin" onClick={book("work")} className="ovs-card-link">
                    <BrandMark />
                    <span className="ovs-card-next-t">{wk.next}</span>
                    <span className="ovs-btn ovs-btn-dark">
                      Start a project <Arrow />
                    </span>
                  </a>
                </article>
              </div>
            </div>
          </section>
        ) : null}

        {/* -------------------------------------------------------- process */}
        {pr ? (
          <section className="ovs-sec ovs-process" data-process data-sec="process" aria-labelledby={uid + "pr"}>
            <div className="ovs-wrap">
              <Kicker n={num(3)} text={pr.kicker} />
              <span id={uid + "pr"}>
                <Split text={pr.title} className="ovs-h2 ovs-h2-wide" />
              </span>
              <div className="ovs-proc-grid">
                <div className="ovs-tree-col">
                  <div className="ovs-tree-stick">
                    <GrowingTree seed={seed} />
                  </div>
                </div>
                <ol className="ovs-steps">
                  {pr.steps.map((s, i) => (
                    <li key={s.name} className="ovs-step">
                      <p className="ovs-step-k">
                        <span>0{i + 1}</span>
                        <b>{s.name}</b>
                        <em>{s.when}</em>
                      </p>
                      <h3>{s.title}</h3>
                      <p>{s.text}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>
        ) : null}

        {/* --------------------------------------------------------- quotes */}
        {curQuote ? (
          <section className="ovs-shade" data-sec="quotes" aria-label="What founders say" onPointerEnter={() => setQuotePaused(true)} onPointerLeave={() => setQuotePaused(false)} onFocus={() => setQuotePaused(true)} onBlur={() => setQuotePaused(false)}>
            {usePhoto ? <div className="ovs-shade-photo" aria-hidden="true" style={{ backgroundImage: "url(" + photo + ")" }} /> : null}
            <div className="ovs-dapple" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="ovs-wrap ovs-quote-wrap">
              <p className="ovs-kicker ovs-kicker-light" data-rv>
                <span className="ovs-kicker-n">( ✦ )</span>
                <span>In the shade, with founders</span>
              </p>
              <figure className="ovs-quote" data-quote aria-live="polite">
                <blockquote>
                  <p>
                    {curQuote.quote.split(" ").map((w, i) => (
                      <React.Fragment key={quote + "-" + i}>
                        <span className="ovs-w">
                          <span data-qw>{w}</span>
                        </span>{" "}
                      </React.Fragment>
                    ))}
                  </p>
                </blockquote>
                <figcaption>
                  <span className="ovs-avatar">{curQuote.name.split(" ").map((p) => p[0]).join("").slice(0, 2)}</span>
                  <span>
                    <b>{curQuote.name}</b>
                    <span>{curQuote.role}</span>
                  </span>
                  <span className="ovs-quote-mark">
                    <Mark kind={curQuote.mark} uid={uid + "q"} />
                  </span>
                </figcaption>
              </figure>
              {qs.length > 1 ? (
                <div className="ovs-quote-nav">
                  <button type="button" className="ovs-round" aria-label="Previous quote" onClick={() => setQuote((v) => (v - 1 + qs.length) % qs.length)}>
                    <svg className="ovs-svg" viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M13 8H3m4-4L3 8l4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <div className="ovs-dots">
                    {qs.map((qq, i) => (
                      <button key={qq.name} type="button" aria-label={"Quote " + (i + 1) + " of " + qs.length} aria-current={i === quote ? "true" : undefined} onClick={() => setQuote(i)}>
                        {i === quote ? <i key={quote} data-paused={quotePaused ? "" : undefined} onAnimationEnd={() => setQuote((v) => (v + 1) % qs.length)} /> : null}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="ovs-round" aria-label="Next quote" onClick={() => setQuote((v) => (v + 1) % qs.length)}>
                    <Arrow />
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* -------------------------------------------------------- pricing */}
        {pc ? (
          <section className="ovs-sec ovs-pricing" data-sec="pricing" aria-labelledby={uid + "pc"}>
            <div className="ovs-wrap">
              <div className="ovs-head">
                <div>
                  <Kicker n={num(4)} text={pc.kicker} />
                  <span id={uid + "pc"}>
                    <Split text={pc.title} className="ovs-h2" />
                  </span>
                </div>
                <div className="ovs-head-side" data-rv>
                  <p className="ovs-lede">{pc.text}</p>
                  {pc.quarterlyNote ? <div className="ovs-seg" role="group" aria-label="Billing" data-q={quarterly ? "" : undefined}>
                    <span className="ovs-seg-pill" aria-hidden="true" />
                    <button type="button" aria-pressed={!quarterly} onClick={() => setQuarterly(false)}>
                      Yearly <em>{pc.quarterlyNote}</em>
                    </button>
                    <button type="button" aria-pressed={quarterly} onClick={() => setQuarterly(true)}>
                      Monthly
                    </button>
                  </div> : null}
                </div>
              </div>
              <div className="ovs-plans">
                {pc.plans.map((p) => {
                  const v = planPrice(p, quarterly)
                  return (
                    <div
                      key={p.name}
                      className="ovs-plan"
                      data-featured={p.featured ? "" : undefined}
                      data-rv
                      onPointerMove={(e) => {
                        // a soft light follows the pointer (no tilt)
                        const b = e.currentTarget.getBoundingClientRect()
                        e.currentTarget.style.setProperty("--mx", e.clientX - b.left + "px")
                        e.currentTarget.style.setProperty("--my", e.clientY - b.top + "px")
                      }}
                    >
                      {p.featured ? <span className="ovs-plan-ring" aria-hidden="true" /> : null}
                      <div className="ovs-plan-in">
                        <p className="ovs-plan-name">
                          {p.name}
                          {p.badge ? <span>{p.badge}</span> : null}
                        </p>
                        <p className="ovs-plan-price">
                          {v === null ? <span>Custom</span> : <Price value={v} currency={currency} still={still} />}
                          {v !== null ? <small>{quarterly && p.quarterly ? "/month" : p.unit === "/mo" ? "/month" : p.unit || ""}</small> : null}
                        </p>
                        <p className="ovs-plan-text">{p.text}</p>
                        <ul>
                          {p.features.map((f) => (
                            <li key={f}>
                              <svg className="ovs-svg" viewBox="0 0 16 16" aria-hidden="true">
                                <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                              {f}
                            </li>
                          ))}
                        </ul>
                        <a href="#begin" className={"ovs-btn " + (p.featured ? "ovs-btn-lime" : "ovs-btn-line")} onClick={book("plan:" + p.name)}>
                          {p.cta} <Arrow />
                        </a>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------------ faq */}
        {fq ? (
          <section className="ovs-sec ovs-faq" data-sec="faq" aria-labelledby={uid + "fq"}>
            <div className="ovs-wrap ovs-faq-grid">
              <div>
                <Kicker n={num(5)} text={fq.kicker} />
                <span id={uid + "fq"}>
                  <Split text={fq.title} className="ovs-h2" />
                </span>
                <div className="ovs-faq-card" data-rv>
                  <p>{fq.text}</p>
                  <button type="button" className="ovs-btn ovs-btn-line" onClick={copyEmail}>
                    <span aria-live="polite">{copied ? "Copied to clipboard" : email}</span>
                  </button>
                </div>
              </div>
              <div className="ovs-acc">
                {fq.items.map((f, i) => {
                  const open = faqOpen === i
                  return (
                    <div key={f.q} className="ovs-acc-item" data-open={open ? "" : undefined} data-rv>
                      <h3>
                        <button type="button" aria-expanded={open} aria-controls={uid + "fa" + i} onClick={() => setFaqOpen(open ? -1 : i)}>
                          {f.q}
                          <span className="ovs-plus" aria-hidden="true" />
                        </button>
                      </h3>
                      <div id={uid + "fa" + i} className="ovs-fold" role="region" aria-label={f.q}>
                        <div>
                          <p>{f.a}</p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        ) : null}

        {/* --------------------------------------------------------- finale */}
        {cta ? (
          <section className="ovs-fin" data-fin data-sec="begin" aria-labelledby={uid + "cta"}>
            <div className="ovs-fin-stage">
              <div className="ovs-window">
                {usePhoto ? <PhotoCanopy src={photo as string} season={season} scheme={scheme} turn /> : <Canopy seed={seed + 31} scheme={scheme} palette={pal} lazy />}
                <div className="ovs-fin-copy">
                  <h2 id={uid + "cta"} className="ovs-fin-h">
                    {cta.title || DEFAULT_CTA.title}
                  </h2>
                  <p>{cta.text || DEFAULT_CTA.text}</p>
                  <div className="ovs-fin-actions">
                    <Magnet className="ovs-btn ovs-btn-dark ovs-btn-xl" href={"mailto:" + email} onClick={onBook ? book("finale") : undefined}>
                      <span>{cta.button || DEFAULT_CTA.button}</span>
                      <Arrow />
                    </Magnet>
                    <button type="button" className="ovs-btn ovs-btn-glass ovs-btn-xl" onClick={copyEmail}>
                      <span aria-live="polite">{copied ? "Copied" : email}</span>
                      <svg className="ovs-svg ovs-arrow" viewBox="0 0 16 16" aria-hidden="true">
                        {copied ? <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : <path d="M5.5 5.5V3.5h7v7h-2M3.5 5.5h7v7h-7z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />}
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}
      </main>

      {/* ---------------------------------------------------------- footer */}
      {ft ? (
        <footer className="ovs-foot">
          <div className="ovs-wrap">
            <div className="ovs-foot-top">
              <div className="ovs-news">
                <p className="ovs-news-blurb">{ft.blurb}</p>
              </div>
              <div className="ovs-foot-cols">
                {ft.columns.map((col) => (
                  <div key={col.title}>
                    <p>{col.title}</p>
                    <ul>
                      {col.links.map((l) => (
                        <li key={l.label}>
                          <a href={l.href || "#"} onClick={go(l.href)}>
                            {l.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div>
                  <p>{ft.city}</p>
                  <ul>
                    <li className="ovs-clock">
                      <i />
                      <Clock timeZone={ft.timeZone} />
                    </li>
                    <li>
                      <a href={"mailto:" + email}>{email}</a>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
          <div className="ovs-wordmark" data-wordmark aria-hidden="true">
            {Array.from(brand).map((ch, i) => (
              <span key={i}>{ch}</span>
            ))}
          </div>
          <div className="ovs-wrap ovs-foot-bottom">
            <span>
              © {new Date().getFullYear()} {brand}
            </span>
            <span>{ft.note}</span>
            <button type="button" className="ovs-top" onClick={() => root.current?.scrollIntoView({ behavior: still ? "auto" : "smooth" })}>
              Back to the canopy
              <svg className="ovs-svg ovs-arrow" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </footer>
      ) : null}
    </div>
  )
}



// The canopy photo: looking up through plane trees into a gap of sky. Adobe Stock
// #303147850 (free collection), licensed through the owner's Adobe account,
// cropped, graded toward summer green and encoded as AVIF (1600 x 900).
// Pass your own with the `photo` prop.
const OVS_PHOTO = "/brand/canopy.avif"
