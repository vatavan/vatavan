// #billing: choose a plan after (or during) the free trial. Razorpay's own Checkout collects card / UPI / bank details;
// Vatavan never sees them. Nothing is charged before the trial ends.
import { h } from './ui.js';
import { billing, familyStatus, me } from './api.js';

export const PRICES = {
  yearly: { amount: '₹14,999', per: 'a year', note: 'Two months free compared with monthly.', best: true },
  monthly: { amount: '₹1,499', per: 'a month', note: 'Stop any time.' },
};
const day = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** where the family's plan stands, for this page */
export function planState(r, now = Date.now()) {
  if (!r?.status) return { kind: 'none' };
  const trialEnds = r.trial_ends_at ? new Date(r.trial_ends_at).getTime() : null;
  if (['active', 'cancelling', 'past_due'].includes(r.subscription) && r.plan && r.plan !== 'trial')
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
    if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Yes, stop renewing'; say('Your website stays open until the end of what’s paid for. Your family’s data is kept safe, and you can download it.'); return; }
    btn.disabled = true;
    try { await billing.cancel(); say('Done. Your plan won’t renew.'); load(); } catch (e) { say(e.message, true); btn.disabled = false; }
  };

  const card = (id, st) => {
    const p = PRICES[id];
    const btn = h('button', { class: `btn${p.best ? '' : ' ghost'}`, onclick: (e) => choose(id, e.currentTarget) }, `Choose ${id}`);
    return h('div', { class: `plancard${p.best ? ' best' : ''}` },
      p.best ? h('span', { class: 'planbadge' }, 'Best value') : null,
      h('h3', {}, id === 'yearly' ? 'Yearly' : 'Monthly'),
      h('p', { class: 'planprice' }, h('b', {}, p.amount), ' ', p.per),
      h('p', { class: 'muted' }, p.note),
      st.kind === 'trial' && st.trialEnds ? h('p', { class: 'small' }, `Nothing is charged today. First payment on ${day(st.trialEnds)}, when the free trial ends.`) : null,
      btn);
  };

  const load = async () => {
    const r = await familyStatus();
    const st = planState(r);
    const who = me() || {};
    if (st.kind === 'none') return box.replaceChildren(
      h('p', {}, 'You don’t have a family website yet.'), h('button', { class: 'btn', onclick: () => go('start') }, 'Set up your family'));
    if (['active', 'cancelling', 'past_due'].includes(st.kind)) {
      const p = PRICES[st.plan];
      return box.replaceChildren(h('div', { class: 'plancard current' },
        h('h3', {}, `${st.plan === 'yearly' ? 'Yearly' : 'Monthly'} plan`),
        h('p', { class: 'planprice' }, h('b', {}, p.amount), ' ', p.per),
        st.kind === 'past_due' ? h('p', { class: 'bad' }, 'The last payment didn’t go through. Razorpay will try again; check your UPI app or card.') : null,
        st.kind === 'cancelling' ? h('p', {}, `Won’t renew. Open until ${st.paidUntil ? day(st.paidUntil) : 'the end of what’s paid for'}.`)
          : h('p', {}, st.paidUntil ? `Paid until ${day(st.paidUntil)}; renews automatically.` : st.trialEnds ? `First payment on ${day(st.trialEnds)}.` : 'Renews automatically.'),
        st.kind !== 'cancelling' ? h('button', { class: 'btn small ghost', onclick: (e) => cancel(e.currentTarget) }, 'Stop renewing') : null));
    }
    box.replaceChildren(...[
      h('p', { class: 'lead' }, st.kind === 'trial' ? `${r.family_name}’s free trial runs until ${day(st.trialEnds)}. Choose a plan now or any time before then.` : `${r.family_name}’s free trial has ended. Choose a plan to keep the website open for the family.`),
      h('div', { class: 'plans' }, card('yearly', st), card('monthly', st)),
      h('p', { class: 'small muted' }, 'The price you see is what you pay: no GST or other tax is added. Pay with UPI AutoPay, a card or net banking, through Razorpay. Your card, UPI and bank details go only to Razorpay. Stop renewing any time from this page.'),
      who.email ? h('p', { class: 'small muted' }, `Receipts go to ${who.email}.`) : null].filter(Boolean));
  };
  load();
  return h('section', { class: 'page narrow' },
    h('h1', {}, 'Your plan.'),
    box, msg,
    h('p', { class: 'small muted' }, 'Questions about paying? ', h('a', { href: 'mailto:hello@vatavan.com?subject=Billing' }, 'hello@vatavan.com')));
}
