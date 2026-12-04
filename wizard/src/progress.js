// The "on its way" page (#ready): where the family's website is, in plain stages, with a time they can rely on.
// While the site is being built (a run of about 10 minutes) it shows a progress bar and minutes left; while it
// waits for us to start, or if a run takes longer, it shows a "ready by" time. Families see stages and times only,
// never the setup's own messages (project backend 0007 family_progress()).
import { h } from './ui.js';
import { me, familyStatus, myFamily } from './api.js';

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

export function readyPage(go) {
  const fam = myFamily();
  const box = h('div', { class: 'card ready', 'aria-live': 'polite' }, h('p', {}, 'Checking…'));
  const title = h('h1', { class: 'h2' }, 'Thank you. Your family’s website is on its way.');
  const waiting = h('div', { class: 'card' }, h('h3', {}, 'While you wait.'),
    h('ul', {},
      h('li', {}, 'Fill in our ', h('a', { href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Excel sheet'), ' with your family: one row per person. You’ll upload it on your site.'),
      h('li', {}, 'Tell two or three close relatives it’s coming, so they look out for the invitation.')));
  const next = h('div', { class: 'card' }, h('h3', {}, 'What to do first.'),
    h('ol', {},
      h('li', {}, 'Sign in and check your own details.'),
      h('li', {}, 'Add your family, or upload our ', h('a', { href: '/files/family-tree-template.xlsx', download: 'family-tree-template.xlsx' }, 'Excel sheet'), '.'),
      h('li', {}, 'Invite two or three close relatives, then share the link in your family’s WhatsApp group.')));
  let last = null, timer = null;
  const draw = () => {
    const v = progressView(last);
    const slug = last?.slug || fam?.slug, site = slug ? `${slug}.${DOMAIN}` : 'your family’s address';
    const url = last?.site_url || (slug ? `https://${site}` : null);
    box.className = `card ready ${v.kind}`;
    title.textContent = v.kind === 'ready' ? 'Your family’s website is ready.' : 'Thank you. Your family’s website is on its way.';
    (v.kind === 'ready' ? waiting : next).replaceWith(v.kind === 'ready' ? next : waiting);
    box.replaceChildren(...[
      h('p', { class: 'kicker' }, site),
      h('h3', { class: 'eta' }, v.headline),
      v.kind === 'ready' && url ? h('p', {}, h('a', { class: 'btn big', href: url, rel: 'noopener' }, `Open ${site}`)) : null,
      v.kind === 'ready' ? h('p', {}, 'Sign in with ', h('strong', {}, last?.admin_email || me()?.email || 'the email you signed up with'), '. That email is the site’s admin; any other email is treated as a relative asking to join.') : null,
      v.kind === 'ready' && last?.trial_ends_at ? h('p', { class: 'muted' }, `Your free trial runs until ${new Date(last.trial_ends_at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}.`) : null,
      v.kind === 'ready' ? null : h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'How far along', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(v.pct) },
        h('span', { class: 'fill', 'data-w': String(v.pct) })),
      h('ol', { class: 'stages' }, stageParts(v, last?.step).map((part, i) => h('li', { class: part.state },
        h('span', { class: 'dot', 'aria-hidden': 'true' }),
        h('div', { class: 'stagebody' },
          h('span', { class: 'stagename' }, STAGES[i],
            i === 0 && last?.requested_at ? h('small', {}, ' · ' + when(last.requested_at)) : null,
            i === 1 && v.kind === 'queued' ? h('small', {}, ' · starts soon') : null),
          // its own progress: a bar and "3 of 7 steps" while under way, "Done" once finished
          part.total && part.state !== 'next' && !(v.kind === 'queued') ? h('div', { class: 'stagebar' },
            h('div', { class: 'progress mini', role: 'progressbar', 'aria-label': STAGES[i], 'aria-valuemin': '0', 'aria-valuemax': String(part.total), 'aria-valuenow': String(part.done) },
              h('span', { class: 'fill', 'data-w': String(part.pct) })),
            h('small', {}, part.state === 'done' ? 'Done' : `${part.done} of ${part.total} steps`)) : null)))),
      v.detail ? h('p', { class: 'muted' }, v.kind === 'queued' && me()?.email ? v.detail.replace('email you', `email ${me().email}`) : v.detail) : null,
    ].filter(Boolean));
  };
  const tick = async () => {
    if (!box.isConnected && last) { clearTimeout(timer); return; }   // left the page
    if (!document.hidden) { last = await familyStatus(); draw(); }
    if (last?.status === 'ready') return;
    const building = last?.status === 'provisioning' && last?.started_at;
    timer = setTimeout(tick, building ? 15_000 : 60_000);
  };
  tick();
  return h('section', {},
    title,
    box,
    waiting,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => go('') }, 'Back to the start')),
  );
}
