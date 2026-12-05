// #billing: Free, Family (₹999 a year), Lifetime (₹4,999 once), extra storage, and "pay what you like" support.
// Razorpay's own Checkout collects card / UPI / bank details; Vatavan never sees them.
import { h } from './ui.js';
import { billing, familyStatus, me } from './api.js';
import { PLANS, ORDER, STORAGE_PACK, SUPPORT, PAID_FEATURES, currentPlan, quotaGb } from './plans.js';
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const inr = (paise) => '₹' + (paise / 100).toLocaleString('en-IN');

/** where the family's plan stands, for this page */
export function planState(r) {
  if (!r?.status) return { kind: 'none' };
  if (r.demo) return { kind: 'demo' };
  if (!r.shared) return { kind: 'moving' };
  const p = r.plans || {};
  const plan = currentPlan(p);
  return { kind: 'shared', plan, packs: p.packs || 0, gb: quotaGb(plan, p.packs || 0), family: p.family || null, supported: !!p.supported };
}

let checkout;
/** load Razorpay's Checkout script only on this page, only when someone chooses to pay */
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

export function billingPage(go, mode = 'plan') {
  const box = h('div', { class: 'billing' }, h('p', { class: 'muted' }, 'Loading your plan…'));
  const msg = h('p', { class: 'billmsg', role: 'status' });
  const say = (t, bad) => { msg.textContent = t; msg.className = 'billmsg' + (bad ? ' bad' : ''); };
  let slug = '', voucher = '', familyName = 'your family';

  /** open Razorpay for what the backend set up (a subscription or a one-time order) */
  const pay = async (start, btn, done) => {
    say(''); btn.disabled = true; const was = btn.textContent; btn.textContent = 'Opening Razorpay…';
    try {
      const r = await start();
      if (r.already) { say(r.message || 'That’s already set up.'); return load(); }
      if (!r.ready) { say(r.message || 'Payments open soon.'); return; }
      await loadCheckout();
      const rz = new window.Razorpay({
        key: r.key_id, ...(r.subscription_id ? { subscription_id: r.subscription_id } : { order_id: r.order_id, amount: r.amount, currency: 'INR' }),
        name: 'Vatavan', description: `${r.family_name} · ${r.label}`, prefill: { name: r.name, email: r.email }, theme: { color: '#DE5C2A' },
        handler: async (resp) => {
          try { await billing.confirm(resp, slug); say(done); } catch (e) { say(e.message, true); }
          load();
        },
        modal: { ondismiss: () => say('Nothing was paid. Come back whenever you’re ready.') },
      });
      rz.on('payment.failed', (e) => say(`The payment didn’t go through: ${e.error?.description || 'please try again'}.`, true));
      rz.open();
    } catch (e) { say(e.message, true); }
    finally { btn.disabled = false; btn.textContent = was; }
  };

  const cancel = async (which, btn) => {
    if (btn.dataset.sure !== '1') {
      btn.dataset.sure = '1'; btn.textContent = 'Yes, stop renewing';
      say(which === 'storage' ? 'Your extra storage stays until the end of what’s paid for. After that, if your records take more than your plan’s storage, nothing is deleted, but new uploads wait until there’s room.'
        : 'Family stays until the end of what’s paid for, then your website goes back to Free (2 GB). Nothing is deleted.');
      return;
    }
    btn.disabled = true;
    try { await billing.cancel(which, slug); say('Done. It won’t renew.'); load(); } catch (e) { say(e.message, true); btn.disabled = false; }
  };

  /** the voucher box: shows what it takes off */
  const voucherBox = () => {
    const out = h('span', { class: 'small muted' });
    const input = h('input', { name: 'voucher', placeholder: 'Voucher code', autocomplete: 'off', maxlength: 24, oninput: (e) => { voucher = e.target.value; out.textContent = ''; } });
    const check = h('button', { type: 'button', class: 'btn small ghost', onclick: async () => {
      if (!voucher.trim()) return;
      const [f, l] = await Promise.all([billing.voucher(voucher, 'family'), billing.voucher(voucher, 'lifetime')]).catch(() => [{}, {}]);
      out.textContent = f.ok || l.ok ? [f.ok ? `Family ${inr(f.amount)} a year` : '', l.ok ? `Lifetime ${inr(l.amount)} once` : ''].filter(Boolean).join(' · ') + ` (${(f.ok ? f : l).percent}% off).` : (f.message || 'That voucher isn’t valid.');
    } }, 'Apply');
    return h('div', { class: 'voucher' }, input, check, out);
  };

  // #billing?plan=family|lifetime (from the sign-up's plan choice): that card stands out and its button is ready to press
  const asked = (location.hash.match(/[?&]plan=(family|lifetime)\b/) || [])[1] || '';
  const planCard = (id, st) => {
    const p = PLANS[id], on = st.plan === id;
    // choosing a paid plan first shows what exactly is being bought, in the card itself; only "Pay" opens Razorpay
    const confirm = h('div', { class: 'planconfirm', hidden: true });
    const btn = id === 'free' ? null : on ? null : h('button', { class: `btn${id === 'family' ? '' : ' ghost'}`, onclick: () => {
      document.querySelectorAll('.planconfirm').forEach((c) => { if (c !== confirm) c.hidden = true; });
      const payBtn = h('button', { class: 'btn', onclick: (e) => id === 'family'
        ? pay(() => billing.subscribe('family', { slug, voucher }), e.currentTarget, 'Thank you. You’re on Family now: 10 GB of storage.')
        : pay(() => billing.order('lifetime', { slug, voucher }), e.currentTarget, 'Thank you. You have Lifetime: 10 GB of storage, for good.') }, `Pay ${p.price} with Razorpay`);
      confirm.replaceChildren(
        h('p', {}, h('b', {}, `You’re buying ${p.name} for ${familyName}.`)),
        h('p', { class: 'small' }, id === 'family'
          ? `${p.price} today, then ${p.price} every year until you stop it. Stop any time from this page and the website goes back to Free; nothing is deleted.`
          : `${p.price} once. No renewals.${st.plan === 'family' ? ' Your yearly Family plan stops renewing.' : ''}`),
        h('p', { class: 'small muted' }, `Payments are non-refundable once made.${voucher.trim() ? ' Your voucher is taken off at Razorpay.' : ''}`),
        h('div', { class: 'row' }, payBtn, h('button', { class: 'link', type: 'button', onclick: () => { confirm.hidden = true; } }, 'Cancel')));
      confirm.hidden = false; payBtn.focus();
    } }, st.plan === 'free' ? `Choose ${p.name}` : id === 'lifetime' ? 'Switch to Lifetime' : `Choose ${p.name}`);
    if (id === 'family' && st.plan === 'lifetime') return null;
    if (btn && asked === id) setTimeout(() => btn.click(), 50);
    return h('div', { class: `plancard${on ? ' current' : id === 'family' ? ' best' : ''}${asked === id && !on ? ' asked' : ''}` },
      on ? h('span', { class: 'planbadge' }, 'Your plan') : id === 'family' ? h('span', { class: 'planbadge' }, 'Most families') : null,
      h('h3', {}, p.name),
      h('p', { class: 'planprice' }, h('b', {}, p.price), p.per ? ' ' + p.per : ''),
      h('p', { class: 'muted' }, p.blurb),
      on && id === 'family' && st.family ? h('p', { class: 'small' }, st.family.status === 'cancelling' ? `Won’t renew; Family until ${st.family.paid_until ? day(st.family.paid_until) : 'the end of what’s paid for'}.`
        : st.family.status === 'past_due' ? 'The last payment didn’t go through. Razorpay will try again; check your UPI app or card.'
        : st.family.paid_until ? `Renews ${day(st.family.paid_until)}.` : 'Renews every year.') : null,
      on && id === 'family' && st.family?.status !== 'cancelling' ? h('button', { class: 'btn small ghost', onclick: (e) => cancel('family', e.currentTarget) }, 'Stop renewing') : null,
      btn, btn ? confirm : null);
  };

  const spaceCard = (st) => {
    if (st.plan === 'free') return h('div', { class: 'card soft' }, h('h3', {}, 'More storage.'),
      h('p', {}, `With Family or Lifetime you can add ${STORAGE_PACK.gb} GB at a time for ${STORAGE_PACK.price} ${STORAGE_PACK.per}.`));
    if (st.packs) return h('div', { class: 'card soft' }, h('h3', {}, 'More storage.'),
      h('p', {}, `You have ${st.packs * STORAGE_PACK.gb} GB extra (${st.gb} GB in all).`),
      h('button', { class: 'btn small ghost', onclick: (e) => cancel('storage', e.currentTarget) }, 'Stop renewing the extra storage'));
    let packs = 1;
    const sel = h('select', { name: 'packs', onchange: (e) => { packs = Number(e.target.value); } },
      ...[1, 2, 3, 5, 10].map((n) => h('option', { value: n }, `${n * STORAGE_PACK.gb} GB · ₹${(399 * n).toLocaleString('en-IN')} a year`)));
    return h('div', { class: 'card soft' }, h('h3', {}, 'More storage.'),
      h('p', {}, `${STORAGE_PACK.price} ${STORAGE_PACK.per} for each ${STORAGE_PACK.gb} GB, on top of your plan’s ${PLANS[st.plan].gb} GB.`),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn small', onclick: (e) => pay(() => billing.subscribe('storage', { slug, packs }), e.currentTarget, 'Thank you. Your extra storage is ready.') }, 'Add storage')),
      h('p', { class: 'small muted' }, 'Renews every year with your plan. Stop any time.'));
  };

  const supportCard = (st) => {
    let amount = SUPPORT.picks[1];
    const own = h('input', { name: 'amount', type: 'number', min: SUPPORT.min, max: SUPPORT.max, step: 1, value: amount, inputmode: 'numeric', 'aria-label': 'Amount in rupees',
      oninput: (e) => { amount = Number(e.target.value); picks.querySelectorAll('button').forEach((b) => b.classList.remove('on')); } });
    const picks = h('div', { class: 'seg three', role: 'group', 'aria-label': 'Choose an amount' }, ...SUPPORT.picks.map((n) => h('button', { type: 'button', class: n === amount ? 'on' : '', onclick: (e) => {
      amount = n; own.value = n; picks.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } }, `₹${n.toLocaleString('en-IN')}`)));
    return h('div', { class: 'card soft' }, h('h3', {}, 'Give a gift.'),
      h('p', {}, st.supported ? 'Thank you for supporting Vatavan. You’re welcome to give again.' : 'Vatavan is free for families who need it to be. If it means something to yours, help keep it running. Once, any amount.'),
      h('p', { class: 'small' }, h('b', {}, 'A gift doesn’t change your plan.'), ` ${familyName} stays on ${PLANS[st.plan].name}. To switch on letters, events, AI help and more, choose Family or Lifetime on `, h('a', { href: '#billing' }, 'Your plan'), '.'),
      picks, h('div', { class: 'row' }, h('label', { class: 'inline' }, '₹ ', own),
        h('button', { class: 'btn small', onclick: (e) => {
          if (!(amount >= SUPPORT.min && amount <= SUPPORT.max)) return say(`Choose an amount between ₹${SUPPORT.min} and ₹${SUPPORT.max.toLocaleString('en-IN')}.`, true);
          pay(() => billing.order('support', { slug, amount }), e.currentTarget, 'Thank you. That helps keep Vatavan running for every family. Your plan hasn’t changed.');
        } }, 'Give')));
  };

  const load = async () => {
    const r = await familyStatus();
    const st = planState(r);
    slug = r?.slug || ''; familyName = r?.family_name || 'your family';
    const who = me() || {};
    if (st.kind === 'none') return box.replaceChildren(
      h('p', {}, 'You don’t have a family website yet.'), h('button', { class: 'btn', onclick: () => go('start') }, 'Set up your family'));
    if (st.kind === 'demo') return box.replaceChildren(h('p', {}, 'This is a demo site. It never expires, and there’s nothing to pay.'));
    if (st.kind === 'moving') return box.replaceChildren(h('p', { class: 'lead' }, `${r.family_name}’s website is moving to the new Vatavan.`),
      h('p', {}, 'There’s nothing to pay until it has moved. We’ll email you when it’s done, with your plan choices: Free, Family or Lifetime.'));
    if (mode === 'support') return box.replaceChildren(supportCard(st));
    box.replaceChildren(...[
      h('p', { class: 'lead' }, `${r.family_name} is on ${PLANS[st.plan].name}, with ${st.gb} GB of storage.`),
      h('p', {}, 'Free has the family tree, records, calendar, reminders and family notes. Family and Lifetime add family events, AI writing help, AI voice to text, tree downloads, themes and more storage. Everyone in the family joins free.'),
      h('div', { class: 'plans three' }, ...ORDER.map((id) => planCard(id, st)).filter(Boolean)),
      h('div', { class: 'card soft' }, h('h3', {}, 'What Family and Lifetime add.'), h('ul', {}, PAID_FEATURES.map((f) => h('li', {}, f)))),
      st.plan === 'free' ? voucherBox() : null,
      spaceCard(st),
      h('p', { class: 'small muted' }, 'The price you see is what you pay: no GST or other tax is added. Pay with UPI, a card or net banking, through Razorpay. Your card, UPI and bank details go only to Razorpay. Payments are non-refundable once made (', h('a', { href: '/refunds.html' }, 'cancellation and refunds'), ').'),
      who.email ? h('p', { class: 'small muted' }, `Receipts go to ${who.email}.`) : null].filter(Boolean));
  };
  load();
  return h('section', { class: 'page narrow' },
    h('h1', {}, mode === 'support' ? 'Support Vatavan.' : 'Your plan.'),
    box, msg,
    h('p', { class: 'small muted' }, 'Questions about paying? ', h('a', { href: 'mailto:hello@vatavan.com?subject=Billing' }, 'hello@vatavan.com')));
}
