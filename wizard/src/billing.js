// #billing: choose a plan after (or during) the free trial. Razorpay's own Checkout collects card / UPI / bank details;
// Vatavan never sees them. Nothing is charged before the trial ends.
import { h } from './ui.js';
import { billing, familyStatus, me } from './api.js';
import { SIZES, ORDER, FOUNDING_PLACES, isPaidPlan, planName, planPrice, suggestedSize, sizeOf } from './plans.js';
const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** where the family's plan stands, for this page */
export function planState(r, now = Date.now()) {
  if (!r?.status) return { kind: 'none' };
  const trialEnds = r.trial_ends_at ? new Date(r.trial_ends_at).getTime() : null;
  if (['active', 'cancelling', 'past_due'].includes(r.subscription) && isPaidPlan(r.plan))
    return { kind: r.subscription, plan: r.plan, paidUntil: r.paid_until, trialEnds: r.trial_ends_at };
  return { kind: trialEnds && trialEnds > now ? 'trial' : 'choose', trialEnds: r.trial_ends_at };
}

let checkout;
/** load Razorpay's Checkout script only on this page, only when someone chooses a plan */
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (checkout) return checkout;
  checkout = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = ok; s.onerror = () => { checkout = null; no(new Error('Razorpay didn’t load. Check your internet connection and try again.')); };
    document.head.append(s);
  });
  return checkout;
}

export function billingPage(go) {
  const box = h('div', { class: 'billing' }, h('p', { class: 'muted' }, 'Loading your plan…'));
  const msg = h('p', { class: 'billmsg', role: 'status' });
  const say = (t, bad) => { msg.textContent = t; msg.className = 'billmsg' + (bad ? ' bad' : ''); };

  const choose = async (plan, btn) => {
    say(''); btn.disabled = true; const was = btn.textContent; btn.textContent = 'Opening Razorpay…';
    try {
      const r = await billing.subscribe(plan);
      if (r.already) { say('Your family already has a plan.'); return load(); }
      if (r.full) { say(r.message, true); return; }
      if (!r.ready) { say(r.message || 'Payments open soon.'); return; }
      await loadCheckout();
      const rz = new window.Razorpay({
        key: r.key_id, subscription_id: r.subscription_id, name: 'Vatavan', description: `${r.family_name} · ${r.label}`,
        prefill: { name: r.name, email: r.email }, theme: { color: '#DE5C2A' }, notes: {},
        handler: async (resp) => {
          try { await billing.confirm(resp); say('Thank you. Your plan is set up.'); } catch (e) { say(e.message, true); }
          load();
        },
        modal: { ondismiss: () => say('No payment was set up. Choose a plan whenever you’re ready.') },
      });
      rz.on('payment.failed', (e) => say(`The payment didn’t go through: ${e.error?.description || 'please try again'}.`, true));
      rz.open();
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; btn.textContent = was; }
  };

  const cancel = async (btn) => {
    if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Yes, stop renewing'; say('Your website stays open until the end of what’s paid for. If you don’t renew, we email you your family’s records 7 days after it ends, then delete the website.'); return; }
    btn.disabled = true;
    try { await billing.cancel(); say('Done. Your plan won’t renew.'); load(); } catch (e) { say(e.message, true); btn.disabled = false; }
  };

  let period = 'yearly';
  const sizeFromLink = (location.hash.match(/[?&]size=(small|medium|large|clan)/) || [])[1];

  const card = (size, st, suggested) => {
    const z = SIZES[size], plan = `${size}_${period}`;
    const btn = h('button', { class: `btn${suggested ? '' : ' ghost'}`, onclick: (e) => choose(plan, e.currentTarget) }, `Choose ${z.name}`);
    return h('div', { class: `plancard${suggested ? ' best' : ''}` },
      suggested ? h('span', { class: 'planbadge' }, 'Fits your family') : null,
      h('h3', {}, z.name),
      h('p', { class: 'muted' }, `Up to ${z.people} living people in the tree`),
      h('p', { class: 'planprice' }, h('b', {}, z[period]), ' ', period === 'yearly' ? 'a year' : 'a month'),
      h('p', { class: 'small muted' }, period === 'yearly' ? `Or ${z.monthly} a month. Yearly gets 2 months free.` : `Or ${z.yearly} a year, 2 months free.`),
      st.kind === 'trial' && st.trialEnds ? h('p', { class: 'small' }, `Nothing is charged today. First payment on ${day(st.trialEnds)}.`) : null,
      btn);
  };

  const load = async () => {
    const r = await familyStatus();
    const st = planState(r);
    const who = me() || {};
    if (st.kind === 'none') return box.replaceChildren(
      h('p', {}, 'You don’t have a family website yet.'), h('button', { class: 'btn', onclick: () => go('start') }, 'Set up your family'));
    if (['active', 'cancelling', 'past_due'].includes(st.kind)) {
      return box.replaceChildren(h('div', { class: 'plancard current' },
        h('h3', {}, `${planName(st.plan)} plan`),
        h('p', { class: 'planprice' }, h('b', {}, planPrice(st.plan))),
        h('p', { class: 'muted' }, `Up to ${SIZES[sizeOf(st.plan)]?.people ?? 200} living people in the tree.`),
        st.kind === 'past_due' ? h('p', { class: 'bad' }, 'The last payment didn’t go through. Razorpay will try again; check your UPI app or card.') : null,
        st.kind === 'cancelling' ? h('p', {}, `Won’t renew. Open until ${st.paidUntil ? day(st.paidUntil) : 'the end of what’s paid for'}.`)
          : h('p', {}, st.paidUntil ? `Paid until ${day(st.paidUntil)}; renews automatically.` : st.trialEnds ? `First payment on ${day(st.trialEnds)}.` : 'Renews automatically.'),
        st.kind !== 'cancelling' ? h('button', { class: 'btn small ghost', onclick: (e) => cancel(e.currentTarget) }, 'Stop renewing') : null));
    }
    const suggested = suggestedSize(sizeFromLink, r.family_size);
    const left = r.founding_left ?? FOUNDING_PLACES;
    const cards = h('div', { class: 'plans four' });
    const draw = () => cards.replaceChildren(...ORDER.map((z) => card(z, st, z === suggested)));
    const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Pay yearly or monthly' },
      ...[['yearly', 'Yearly · 2 months free'], ['monthly', 'Monthly']].map(([id, label]) => h('button', {
        type: 'button', role: 'radio', class: id === period ? 'on' : '', 'aria-checked': String(id === period),
        onclick: (e) => { period = id; seg.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); }); draw(); } }, label)));
    draw();
    box.replaceChildren(...[
      h('p', { class: 'lead' }, st.kind === 'trial' ? `${r.family_name}’s free trial runs until ${day(st.trialEnds)}. Choose a plan now or any time before then.` : `${r.family_name}’s free trial has ended. Choose a plan to keep the website open for the family.`),
      h('p', {}, 'Every plan has everything: the family tree, records, photographs, stories, the calendar and reminders. One person pays; everyone in the family joins free. The plan follows how many living people are in your tree; ancestors don’t count.'),
      left > 0 ? h('p', { class: 'founding' }, `Founding family prices: ${left} of ${FOUNDING_PLACES} places left. Your price stays the same for 2 years.`)
        : h('p', { class: 'founding bad' }, `All ${FOUNDING_PLACES} founding places are taken. Write to hello@vatavan.com and we’ll keep your website open while we open more.`),
      seg, cards,
      h('p', { class: 'small muted' }, 'More than 200 living people? Write to hello@vatavan.com and we’ll set up a plan for you.'),
      h('p', { class: 'small muted' }, 'If your family grows past its plan, we’ll let you know on your website, and you choose the bigger plan at your next renewal. Nobody is ever locked out mid-year.'),
      h('p', { class: 'small muted' }, 'The price you see is what you pay: no GST or other tax is added. Pay with UPI AutoPay, a card or net banking, through Razorpay. Your card, UPI and bank details go only to Razorpay. Stop renewing any time from this page. Payments are non-refundable once made, and your web address can’t be changed later (', h('a', { href: '/refunds.html' }, 'cancellation and refunds'), ').'),
      who.email ? h('p', { class: 'small muted' }, `Receipts go to ${who.email}.`) : null].filter(Boolean));
  };
  load();
  return h('section', { class: 'page narrow' },
    h('h1', {}, 'Your plan.'),
    box, msg,
    h('p', { class: 'small muted' }, 'Questions about paying? ', h('a', { href: 'mailto:hello@vatavan.com?subject=Billing' }, 'hello@vatavan.com')));
}
