// #billing: Free, Family (₹999 a year), Lifetime (₹4,999 once), extra storage, and "pay what you like" support.
// Razorpay's own Checkout collects card / UPI / bank details; Vatavan never sees them.
import { compareTable } from './compare.js';
import { h } from './ui.js';
import { billing, familyStatus, me } from './api.js';
import { PLANS, ORDER, STORAGE_PACK, SUPPORT, PAID_FEATURES, LIFETIME_FEATURES, currentPlan, quotaGb } from './plans.js';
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

  const planCard = (id, st) => {
    const p = PLANS[id], on = st.plan === id;
    // a paid plan opens the checkout page: order summary, voucher, then Pay
    const btn = id === 'free' ? null : on ? null : h('button', { class: `btn${id === 'family' ? '' : ' ghost'}`, onclick: () => go(`checkout?plan=${id}`) },
      st.plan === 'free' ? `Choose ${p.name}` : id === 'lifetime' ? 'Switch to Lifetime' : `Choose ${p.name}`);
    return h('div', { class: `plancard${on ? ' current' : id === 'family' ? ' best' : ''}` },
      on ? h('span', { class: 'planbadge' }, 'Your plan') : id === 'family' ? h('span', { class: 'planbadge' }, 'Most families') : null,
      h('h3', {}, p.name),
      h('p', { class: 'planprice' }, h('b', {}, p.price), p.per ? ' ' + p.per : ''),
      h('p', { class: 'muted' }, p.blurb),
      on && id === 'family' && st.family ? h('p', { class: 'small' }, st.family.status === 'cancelling' ? `Won’t renew; Family until ${st.family.paid_until ? day(st.family.paid_until) : 'the end of what’s paid for'}.`
        : st.family.status === 'past_due' ? 'The last payment didn’t go through. Razorpay will try again; check your UPI app or card.'
        : st.family.paid_until ? `Renews ${day(st.family.paid_until)}.` : 'Renews every year.') : null,
      on && id === 'family' && st.family?.status !== 'cancelling' ? h('button', { class: 'btn small ghost', onclick: (e) => cancel('family', e.currentTarget) }, 'Stop renewing') : null,
      btn);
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

  /** receipts, newest first; each was also emailed */
  const receiptsCard = () => {
    const list = h('div', {}, h('p', { class: 'small muted' }, 'Loading…'));
    billing.receipts(slug).then((r) => {
      const rows = r?.receipts || [];
      list.replaceChildren(rows.length ? h('table', { class: 'receipts' }, h('tbody', {}, ...rows.map((x) => h('tr', {},
        h('td', {}, h('b', {}, x.number), h('br'), h('span', { class: 'small muted' }, day(x.paid_at))), h('td', {}, x.description, x.refunded_amount ? h('span', { class: 'small muted' }, h('br'), x.refunded_amount >= x.amount ? 'Refunded' : `${inr(x.refunded_amount)} refunded`) : null), h('td', { class: 'amt' }, inr(x.amount))))))
        : h('p', { class: 'small muted' }, 'No payments yet. Every payment gets a numbered receipt by email, listed here too.'));
    }).catch(() => list.replaceChildren(h('p', { class: 'small muted' }, 'Receipts couldn’t load just now.')));
    return h('div', { class: 'card soft' }, h('h3', {}, 'Receipts.'), list);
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
      h('div', { class: 'card soft' }, h('h3', {}, 'Compare the plans.'), compareTable()),
      st.plan === 'free' ? h('p', { class: 'small muted' }, 'Have a voucher? You’ll enter it at checkout.') : null,
      spaceCard(st), receiptsCard(),
      h('p', { class: 'small muted' }, 'The price you see is what you pay: no GST or other tax is added. Pay with UPI, a card or net banking, through Razorpay. Your card, UPI and bank details go only to Razorpay. Payments are non-refundable once made (', h('a', { href: '/refunds' }, 'cancellation and refunds'), ').'),
      who.email ? h('p', { class: 'small muted' }, `Receipts go to ${who.email}.`) : null].filter(Boolean));
  };
  load();
  return h('section', { class: 'page narrow' },
    h('h1', {}, mode === 'support' ? 'Support Vatavan.' : 'Your plan.'),
    box, msg,
    h('p', { class: 'small muted' }, 'Questions about paying? ', h('a', { href: 'mailto:hello@vatavan.com?subject=Billing' }, 'hello@vatavan.com')));
}

/** #checkout?plan=family|lifetime: one place to see exactly what's being bought, apply a voucher, agree, and pay. */
export function checkoutPage(go) {
  const id = (location.hash.match(/[?&]plan=(family|lifetime)\b/) || [])[1] || 'family';
  const p = PLANS[id], full = id === 'family' ? 99900 : 499900;
  const box = h('div', { class: 'checkout' }, h('p', { class: 'muted' }, 'Loading…'));
  const msg = h('p', { class: 'billmsg', role: 'status', 'aria-live': 'polite' });
  const say = (t, bad) => { msg.textContent = t; msg.className = 'billmsg' + (bad ? ' bad' : ''); };
  let slug = '', voucher = '', amount = full, agreed = false;
  const load = async () => {
    const r = await familyStatus(), st = planState(r);
    slug = r?.slug || '';
    if (st.kind !== 'shared') return box.replaceChildren(h('p', {}, st.kind === 'demo' ? 'This is a demo site: there’s nothing to pay.' : 'There’s nothing to pay for this website right now.'), h('button', { class: 'btn ghost', onclick: () => go('billing') }, 'Back to Your plan'));
    if (st.plan === id || (id === 'family' && st.plan === 'lifetime')) return box.replaceChildren(h('p', {}, `${r.family_name} already has ${PLANS[st.plan].name}.`), h('button', { class: 'btn ghost', onclick: () => go('billing') }, 'Back to Your plan'));
    const totalEl = h('b', {}, inr(amount)), offEl = h('span', { class: 'small muted' });
    const renewEl = h('p', { class: 'small muted' });
    const renewText = () => { renewEl.textContent = id === 'family' ? `Then ${inr(amount)} every year on this date${amount < full ? ' (the voucher stays on every renewal)' : ''}, until you stop it. Stop any time on Your plan; the website goes back to Free and nothing is deleted.` : 'Paid once. No renewals.'; };
    renewText();
    const payBtn = h('button', { class: 'btn big', disabled: true }, `Pay ${inr(amount)} with Razorpay`);
    const refresh = () => { renewText(); totalEl.textContent = inr(amount); payBtn.textContent = `Pay ${inr(amount)} with Razorpay`; payBtn.disabled = !agreed; };
    const vIn = h('input', { name: 'voucher', placeholder: 'Voucher code', autocomplete: 'off', maxlength: 24, oninput: (e) => { voucher = e.target.value; } });
    const vBtn = h('button', { type: 'button', class: 'btn small ghost', onclick: async () => {
      if (!voucher.trim()) return;
      const v = await billing.voucher(voucher, id).catch(() => ({}));
      if (v.ok) { amount = v.amount; offEl.textContent = `Voucher ${voucher.trim().toUpperCase()}: ${v.percent}% off.`; offEl.className = 'small good'; }
      else { amount = full; voucher = ''; offEl.textContent = v.message || 'That voucher isn’t valid for this plan.'; offEl.className = 'small bad'; }
      refresh();
    } }, 'Apply');
    const tick = h('input', { type: 'checkbox', onchange: (e) => { agreed = e.target.checked; refresh(); } });
    payBtn.onclick = async () => {
      say(''); payBtn.disabled = true; payBtn.textContent = 'Opening Razorpay…';
      try {
        const opts = { slug, voucher: voucher.trim() };
        const r2 = id === 'family' ? await billing.subscribe('family', opts) : await billing.order('lifetime', opts);
        if (r2.already) { say(r2.message || 'That’s already set up.'); return; }
        if (!r2.ready) { say(r2.message || 'Payments open soon.'); return; }
        await loadCheckout();
        const rz = new window.Razorpay({
          key: r2.key_id, ...(r2.subscription_id ? { subscription_id: r2.subscription_id } : { order_id: r2.order_id, amount: r2.amount, currency: 'INR' }),
          name: 'Vatavan', description: `${r2.family_name} · ${r2.label}`, prefill: { name: r2.name, email: r2.email }, theme: { color: '#DE5C2A' },
          handler: async (resp) => {
            try { await billing.confirm(resp, slug); try { localStorage.removeItem('vatavan.plan_choice'); } catch { /* fine */ } go('billing', id === 'family' ? 'Thank you. You’re on Family now.' : 'Thank you. You have Lifetime, for good.'); }
            catch (e) { say(e.message, true); }
          },
          modal: { ondismiss: () => say('Nothing was paid. You can pay whenever you’re ready.') },
        });
        rz.on('payment.failed', (e) => say(`The payment didn’t go through: ${e.error?.description || 'please try again'}.`, true));
        rz.open();
      } catch (e) { say(e.message, true); }
      finally { refresh(); }
    };
    box.replaceChildren(
      h('div', { class: 'card checkout-card' },
        h('p', { class: 'kicker' }, 'Order summary'),
        h('div', { class: 'co-row' }, h('span', {}, h('b', {}, `${p.name} plan`), h('br'), h('span', { class: 'small muted' }, `For ${r.family_name} · ${slug}.vatavan.com`)), h('span', {}, inr(full))),
        h('ul', { class: 'small co-list' }, (id === 'lifetime' ? [...LIFETIME_FEATURES, ...PAID_FEATURES.filter((f) => !/storage/.test(f))] : PAID_FEATURES).map((f) => h('li', {}, f))),
        h('div', { class: 'voucher' }, vIn, vBtn), offEl,
        h('div', { class: 'co-row co-total' }, h('span', {}, id === 'family' ? 'Total today' : 'Total'), totalEl),
        renewEl,
        h('label', { class: 'tick co-agree' }, tick, h('span', {}, id === 'family' ? 'I understand this renews every year and payments are non-refundable once made (' : 'I understand payments are non-refundable once made (', h('a', { href: '/refunds', target: '_blank' }, 'cancellation and refunds'), ').')),
        payBtn, msg,
        h('p', { class: 'small muted' }, 'UPI, card or net banking, through Razorpay. Your payment details go only to Razorpay. No GST or other tax is added.')),
      h('button', { class: 'link', onclick: () => go('billing') }, '← Back to Your plan'));
  };
  load();
  return h('section', { class: 'page narrow' }, h('h1', {}, 'Checkout.'), box);
}
