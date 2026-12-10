// The "on its way" page (#ready): where the family's website is, in plain stages, with a time they can rely on.
// While the site is being built (a run of about 10 minutes) it shows a progress bar and minutes left; while it
// waits for us to start, or if a run takes longer, it shows a "ready by" time. Families see stages and times only,
// never the setup's own messages (project backend 0007 family_progress()).
import { h } from './ui.js';
import { me, familyStatus, myFamily } from './api.js';
import { PLANS, currentPlan } from './plans.js';
import { chosenPlan, PLAN_KEY } from './start.js';
import { accountPage } from './account.js';

export const DOMAIN = 'vatavan.com';
export const RUN_STEPS = 13;        // steps a new hosted run of scripts/setup.mjs reports (ok() calls: project, tables, admin, tree, keys, zone, push keys, config, emails, sign-in, helper, website project, website online)
export const RUN_MINUTES = 10;      // a typical run, start to finish
const SLOW_MINUTES = 15;            // past this, stop counting down and give a time instead
const STALL_MINUTES = 30;           // no report for this long: something is waiting on us, fall back to the promise

export const STAGES = ['Request received', 'Making your private space', 'Setting up sign-in and family emails', 'Putting your website online', 'Ready'];
// which of the run's steps belong to each building stage (1–3): [first, last] step numbers, in step with setup.mjs's order
export const STAGE_STEPS = [null, [1, 5], [6, 10], [11, RUN_STEPS], null];

const MIN = 60_000;
const roundUp = (t, mins = 15) => new Date(Math.ceil(t / (mins * MIN)) * mins * MIN);

/** "today, 4:30 pm" / "tomorrow, 10:00 am" / "Sat 6 Dec, 10:00 am", in the reader's own time zone */
export function when(date, now = new Date()) {
  const d = new Date(date), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])\.?m\.?/i, ' $1m').toLowerCase();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  const date_ = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${date_}, ${time}`;
}

/**
 * What the page shows for a family_progress() answer at a given moment.
 * → { kind: queued|building|slow|ready|failed|unknown, stage (0–4), pct (0–100), headline, detail }
 */
export function progressView(r, now = new Date()) {
  const t = now.getTime();
  const eta = r?.eta_at ? Math.max(new Date(r.eta_at).getTime(), t + 30 * MIN) : null;   // never promise a time already gone
  const etaText = eta ? when(roundUp(eta), now) : null;
  if (!r?.status) return { kind: 'unknown', stage: 0, pct: 4, headline: 'We’re on it.', detail: 'We couldn’t check the latest just now. We’ll email you the moment your website is ready.' };
  if (r.status === 'ready') return { kind: 'ready', stage: 4, pct: 100, headline: 'Your website is ready.', detail: r.ready_at ? `Finished ${when(r.ready_at, now)}.` : '' };
  if (r.status === 'failed') return { kind: 'failed', stage: Math.min(3, stageOf(r.step)), pct: pctOf(r.step), headline: etaText ? `Ready by ${etaText}.` : 'We hit a snag.',
    detail: 'Something needs a hand from us. Nothing for you to do: we’ve been told and will finish it, then email you.' };
  const started = r.status === 'provisioning' && r.started_at ? new Date(r.started_at).getTime() : null;
  if (!started) return { kind: 'queued', stage: 1, pct: 4, headline: etaText ? `Ready by ${etaText}.` : 'In the queue.',
    detail: 'You’re in the queue. We start building soon, and email you the moment it’s ready.' };
  const elapsed = (t - started) / MIN, quiet = r.last_at ? (t - new Date(r.last_at).getTime()) / MIN : elapsed;
  const pct = pctOf(r.step), stage = stageOf(r.step);
  if (quiet > STALL_MINUTES) return { kind: 'slow', stage, pct, headline: etaText ? `Ready by ${etaText}.` : 'Nearly there.',
    detail: 'This one is taking longer than usual. We’re keeping an eye on it and will email you when it’s ready.' };
  if (elapsed > SLOW_MINUTES) {
    const by = when(roundUp(Math.max(t + 10 * MIN, started + 30 * MIN), 5), now);
    return { kind: 'slow', stage, pct, headline: `Ready by ${by}.`, detail: 'Almost done. The last step, a secure certificate for your address, can take up to 15 minutes.' };
  }
  const left = Math.max(1, Math.round(RUN_MINUTES * (1 - pct / 100)), Math.ceil(RUN_MINUTES - elapsed));
  return { kind: 'building', stage, pct, headline: left <= 1 ? 'About a minute left.' : `About ${left} minutes left.`,
    detail: `Building since ${when(started, now).replace(/^today, /, '')}. You can close this page: we’ll email you when it’s ready.` };
}
const pctOf = (step) => Math.round(Math.min(95, Math.max(6, (Number(step) || 0) / RUN_STEPS * 100)));
// the stage now under way: the first whose last step isn't done yet
const stageOf = (step) => { const n = Number(step) || 0; return n < STAGE_STEPS[1][1] ? 1 : n < STAGE_STEPS[2][1] ? 2 : 3; };

/** each stage's own progress for a view: [{ state: done|now|next, done, total, pct }] (total 0 for the first and last) */
export function stageParts(v, step) {
  const n = Number(step) || 0;
  return STAGES.map((_, i) => {
    const range = STAGE_STEPS[i], total = range ? range[1] - range[0] + 1 : 0;
    const state = v.kind === 'ready' || i < v.stage ? 'done' : i === v.stage ? 'now' : 'next';
    const done = !range ? 0 : state === 'done' ? total : state === 'now' && v.kind !== 'queued' ? Math.min(total - 1, Math.max(0, n - range[0] + 1)) : 0;
    return { state, done, total, pct: state === 'done' ? 100 : total ? Math.round(done / total * 100) : 0 };
  });
}

// one line per step of the build, in setup.mjs's order (RUN_STEPS); plain words, never a provider's name
export const LOG = ['Carving out a private vault, just for your family', 'Writing the house rules: only family gets in',
  'Handing you the master key (you’re the admin)', 'Planting your banyan', 'Forging secret keys that never leave the vault',
  'Claiming your own address on the internet', 'Teaching it to tap phones on the shoulder', 'Locking the front door: invitation only',
  'Training the family postman', 'Asking Google, Microsoft and Yahoo to vouch for you', 'Posting a guard at the gate',
  'Weaving your website, thread by thread', 'Switching on the padlock and opening the doors'];
// the shared platform: a family's site exists the moment it's made, so the console tells that short story instead
export const INSTANT_LOG = ['Giving your family its own private space', 'Writing the house rules: only family gets in',
  'Handing you the master key (you’re the admin)', 'Claiming your own address on the internet', 'Switching on the padlock and opening the doors'];
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); return `${m < 60 ? String(m).padStart(2, '0') : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}`}:${String(s % 60).padStart(2, '0')}`; };

const RING = 2 * Math.PI * 54;          // the ring's circumference (r = 54)
const TEMPLATE = '/files/family-tree-template.xlsx';
const sheet = () => h('a', { href: TEMPLATE, download: 'family-tree-template.xlsx' }, 'Excel sheet');
const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** where the journey line has got to (0–100): one quarter per stage, the current stage filled by its own steps */
export function journeyPct(v, parts) {
  if (v.kind === 'ready') return 100;
  const i = Math.max(1, v.stage);
  return Math.round((i - 1) * 25 + (parts[i]?.pct || 0) * 0.25);
}


/** The confirmation shown once a family's website is ready (on the start page, straight after building it):
 *  the address, the plan, any plan still to pay for, and what to do first. `last` is a family_progress() answer. */
export function readyPanel(last, go, { burst = true } = {}) {
  const slug = last?.slug || myFamily()?.slug, site = slug ? `${slug}.${DOMAIN}` : 'your family’s address';
  const url = last?.site_url || (slug ? `https://${site}` : null);
  const email = last?.admin_email || me()?.email;
  const onPlan = last?.shared ? currentPlan(last.plans) : null, want = chosenPlan();
  const plan = last?.demo ? 'A demo site: it never expires.' : last?.shared ? `You’re on ${PLANS[onPlan].name}${onPlan === 'free' ? ': the tree, records, calendar and 2 GB of storage' : `, with ${PLANS[onPlan].gb} GB of storage`}.` : last?.trial_ends_at ? `Your free trial runs until ${day(last.trial_ends_at)}.` : null;
  const forget = () => { try { localStorage.removeItem(PLAN_KEY); } catch { /* private mode */ } };
  if (onPlan && onPlan !== 'free') forget();
  const wrap = h('section', { class: 'rp rp-readypanel', 'aria-live': 'polite' });
  const draw = (celebrate) => {
    const planBox = !last?.shared || last?.demo || onPlan !== 'free' || want === 'free' || !PLANS[want] ? null
      : h('div', { class: 'card rp-plan due' },
        h('p', { class: 'kicker' }, 'One step left'),
        h('h2', {}, `Switch on ${PLANS[want].name}.`),
        h('p', {}, `You chose ${PLANS[want].name}: ${PLANS[want].price}${PLANS[want].per ? ' ' + PLANS[want].per : ''}. Pay with UPI, a card or net banking through Razorpay and it switches on straight away. Until then your website works on Free.`),
        h('div', { class: 'row' },
          h('button', { class: 'btn big', onclick: () => go(`checkout?plan=${want}`) }, `Pay ${PLANS[want].price} and switch on ${PLANS[want].name}`),
          h('button', { class: 'link', onclick: () => { forget(); draw(false); } }, 'Stay on Free for now')));
    wrap.replaceChildren(...[
      h('div', { class: 'rp-hero ready' }, celebrate ? h('div', { class: 'rp-leaves', 'aria-hidden': 'true' }, Array.from({ length: 14 }, () => h('i'))) : null,
        h('div', { class: 'rp-done', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 52 52' }, h('circle', { cx: 26, cy: 26, r: 24 }), h('path', { d: 'M15 27l7 7 15-16' }))),
        h('div', { class: 'rp-herotext' },
          h('p', { class: 'kicker' }, site),
          h('h1', {}, 'Your family’s website is ready.'),
          plan ? h('p', { class: 'rp-sub' }, plan) : null,
          url ? h('a', { class: 'rp-open', href: url, rel: 'noopener' }, `Open ${site}`, h('span', { 'aria-hidden': 'true' }, '→')) : null)),
      planBox,
      h('h2', { class: 'rp-h' }, 'What to do first.'),
      h('ol', { class: 'rp-steps' },
        h('li', {}, h('span', { class: 'rp-n' }, '1'), h('div', {}, h('h3', {}, 'Sign in and check your own details.'),
          h('p', {}, 'Use ', h('strong', {}, email || 'the email you signed up with'), '. That email is the admin; any other email is treated as a relative asking to join.'))),
        h('li', {}, h('span', { class: 'rp-n' }, '2'), h('div', {}, h('h3', {}, 'Add your family.'),
          h('p', {}, 'Open ', url ? h('a', { href: `${url.replace(/\/$/, '')}/#/build`, rel: 'noopener' }, 'Build the tree') : h('strong', {}, 'Build the tree'), ': start with yourself and tap + to add parents, husband or wife, children, brothers and sisters. Or fill in our ', sheet(), ' and upload it under Set up your family. A 30-second video shows each way.'))),
        h('li', {}, h('span', { class: 'rp-n' }, '3'), h('div', {}, h('h3', {}, 'Invite two or three close relatives.'),
          h('p', {}, 'Once they’re in, send the link to the rest of the family.')))),
      h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => go('account') }, 'See all your family websites and plans')),
    ].filter(Boolean));
  };
  draw(burst);
  return wrap;
}

export function readyPage(go) {
  const fam = myFamily();
  const root = h('section', { class: 'rp', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Checking…'));
  let last = null, timer = null, shown = 0, celebrated = false;

  // the ring: animates from what it last showed to the new percentage, and counts up with it
  const ring = (pct) => {
    const arc = h('circle', { class: 'rp-arc', cx: 60, cy: 60, r: 54, pathLength: RING });
    arc.style.strokeDasharray = String(RING); arc.style.strokeDashoffset = String(RING * (1 - shown / 100));
    const num = h('span', { class: 'rp-num' }, String(shown));
    const from = shown; shown = pct;
    requestAnimationFrame(() => requestAnimationFrame(() => { arc.style.strokeDashoffset = String(RING * (1 - pct / 100)); }));
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
    const step = (t) => { const k = still ? 1 : Math.min(1, (t - t0) / 1200), e = 1 - (1 - k) ** 3;
      num.textContent = String(Math.round(from + (pct - from) * e)); if (k < 1 && num.isConnected !== false) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    return h('div', { class: 'rp-ring', role: 'progressbar', 'aria-label': 'How far along', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) },
      h('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, h('circle', { class: 'rp-track', cx: 60, cy: 60, r: 54 }), arc),
      h('div', { class: 'rp-ringtext' }, num, h('small', {}, '%')));
  };

  const line = (pct) => { const f = h('span', { class: 'fill', 'data-w': String(pct) }); f.style.setProperty('--p', pct + '%'); return h('div', { class: 'rp-line', 'aria-hidden': 'true' }, f); };
  // the journey: five stops on one line that fills as the build goes
  const journey = (v, parts) => h('div', { class: `rp-journey ${v.kind}` },
    line(journeyPct(v, parts)),
    h('ol', {}, parts.map((part, i) => h('li', { class: part.state },
      h('span', { class: 'rp-stop', 'aria-hidden': 'true' }),
      h('span', { class: 'rp-label' }, STAGES[i]),
      i === 0 && last?.requested_at ? h('small', {}, when(last.requested_at)) : null,
      i === 4 && v.kind === 'ready' && last?.ready_at ? h('small', {}, when(last.ready_at)) : null,
      part.state === 'now' && part.total && v.kind !== 'queued' ? h('small', {}, `${part.done} of ${part.total} steps`) : null,
      part.state === 'now' && i === 1 && v.kind === 'queued' ? h('small', {}, 'starts soon') : null))));

  // the console: every step as a line, done ones ticked, the current one typing, the rest waiting
  let clock = null;
  const console_ = (v, site) => {
    if (last?.shared && v.kind === 'ready') return instant(site);
    const n = v.kind === 'ready' ? LOG.length : v.kind === 'queued' ? 0 : Math.min(LOG.length - 1, Number(last?.step) || 0);
    const started = last?.started_at ? new Date(last.started_at).getTime() : null;
    const ended = v.kind === 'ready' && last?.ready_at ? new Date(last.ready_at).getTime() : null;
    const time = h('span', { class: 'rp-clock' }, started ? mmss((ended || Date.now()) - started) : '--:--');
    clearInterval(clock);
    if (started && !ended) clock = setInterval(() => { if (!time.isConnected) return clearInterval(clock); time.textContent = mmss(Date.now() - started); }, 1000);
    const state = v.kind === 'ready' ? 'complete' : v.kind === 'queued' ? 'queued' : v.kind === 'failed' ? 'paused' : 'running';
    const lines = LOG.map((text, i) => {
      const st = i < n ? 'ok' : i === n && state === 'running' ? 'run' : i === n && state === 'paused' ? 'wait' : 'todo';
      return h('li', { class: st }, h('span', { class: 'rp-tag' }, st === 'ok' ? '[ ok ]' : st === 'run' ? '[ .. ]' : st === 'wait' ? '[ !! ]' : '[    ]'),
        h('span', { class: 'rp-step' }, String(i + 1).padStart(2, '0')), h('span', { class: 'rp-text' }, text), st === 'run' ? h('span', { class: 'rp-caret' }) : null);
    });
    if (state === 'queued') lines.unshift(h('li', { class: 'run' }, h('span', { class: 'rp-tag' }, '[ .. ]'), h('span', { class: 'rp-step' }, '00'), h('span', { class: 'rp-text' }, 'Waiting for a free builder (they’re quick, promise)'), h('span', { class: 'rp-caret' })));
    if (state === 'complete') lines.push(h('li', { class: 'end' }, h('span', { class: 'rp-tag' }, '[ ✓  ]'), h('span', { class: 'rp-step' }, '>>'), h('span', { class: 'rp-text' }, `All locked in. ${site} is live, and it’s all yours.`)));
    return h('div', { class: `rp-console ${state}` },
      h('div', { class: 'rp-bar' }, h('span', { class: 'rp-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('span', { class: 'rp-title' }, `build · ${site}`), h('span', { class: 'rp-state' }, state), time),
      h('div', { class: 'rp-meta' }, h('span', {}, `${Math.min(n, LOG.length)}/${LOG.length} steps`), h('span', {}, 'dedicated database'), h('span', {}, 'encrypted in transit'), h('span', {}, 'your own address')),
      h('ol', { class: 'rp-log' }, lines));
  };

  // shared families: every step done at once, typed out quickly, with the real time it took
  const instant = (site) => {
    const took = last?.ready_at && last?.requested_at ? Math.max(1, Math.round((new Date(last.ready_at) - new Date(last.requested_at)) / 1000)) : null;
    const lines = INSTANT_LOG.map((text, i) => {
      const li = h('li', { class: 'ok' }, h('span', { class: 'rp-tag' }, '[ ok ]'), h('span', { class: 'rp-step' }, String(i + 1).padStart(2, '0')), h('span', { class: 'rp-text' }, text));
      li.style.setProperty('--i', String(i)); return li;
    });
    const end = h('li', { class: 'end' }, h('span', { class: 'rp-tag' }, '[ ✓  ]'), h('span', { class: 'rp-step' }, '>>'), h('span', { class: 'rp-text' }, `All locked in. ${site} is live, and it’s all yours.`));
    end.style.setProperty('--i', String(INSTANT_LOG.length));
    return h('div', { class: 'rp-console complete instant' },
      h('div', { class: 'rp-bar' }, h('span', { class: 'rp-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('span', { class: 'rp-title' }, `setup · ${site}`), h('span', { class: 'rp-state' }, 'complete'), h('span', { class: 'rp-clock' }, took && took < 120 ? `${took}s` : 'done')),
      h('div', { class: 'rp-meta' }, h('span', {}, 'ready in seconds'), h('span', {}, 'private to your family'), h('span', {}, 'encrypted in transit'), h('span', {}, 'your own address')),
      h('ol', { class: 'rp-log' }, lines, end));
  };

  const leaves = () => h('div', { class: 'rp-leaves', 'aria-hidden': 'true' }, Array.from({ length: 14 }, () => h('i')));

  const draw = () => {
    const v = progressView(last), parts = stageParts(v, last?.step);
    const slug = last?.slug || fam?.slug, site = slug ? `${slug}.${DOMAIN}` : 'your family’s address';
    const url = last?.site_url || (slug ? `https://${site}` : null);
    const email = last?.admin_email || me()?.email;
    if (v.kind === 'ready') {
      // ready: this person's account page (every family website, plan and counts); the confirmation lives on the start page
      clearTimeout(timer);
      history.replaceState(null, '', '#account');
      root.replaceWith(accountPage(go));
      return;
    }
    const detail = v.detail ? (v.kind === 'queued' && me()?.email ? v.detail.replace('email you', `email ${me().email}`) : v.detail) : '';
    root.replaceChildren(
      h('div', { class: `rp-hero ${v.kind}` },
        ring(v.kind === 'queued' ? 0 : v.pct),
        h('div', { class: 'rp-herotext' },
          h('p', { class: 'kicker' }, site),
          h('h1', {}, v.headline),
          detail ? h('p', { class: 'rp-sub' }, detail) : null)),
      console_(v, site),
      journey(v, parts),
      h('h2', { class: 'rp-h' }, 'While you wait.'),
      h('ol', { class: 'rp-steps' },
        h('li', {}, h('span', { class: 'rp-n' }, '1'), h('div', {}, h('h3', {}, 'Think who to add first.'),
          h('p', {}, 'You’ll build the tree by tapping on your site, starting with yourself. Have a long list already? Fill in our ', sheet(), ' and upload it instead.'))),
        h('li', {}, h('span', { class: 'rp-n' }, '2'), h('div', {}, h('h3', {}, 'Tell two or three close relatives.'),
          h('p', {}, 'So they look out for the invitation.')))),
      h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => go('') }, 'Back to the start')));
  };
  const tick = async () => {
    if (!root.isConnected && last) { clearTimeout(timer); return; }   // left the page
    if (!document.hidden) { last = await familyStatus(); draw(); }
    if (last?.status === 'ready') return;
    const building = last?.status === 'provisioning' && last?.started_at;
    timer = setTimeout(tick, building ? 15_000 : 60_000);
  };
  tick();
  return root;
}
