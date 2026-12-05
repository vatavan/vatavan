// Receipts (project 0029): every paid plan, renewal and gift gets a numbered receipt email. Made-up people and IDs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptEmail, receiptSubject } from '../project/supabase/functions/vatavan/receipt.ts';
import { emailHtml, emailText } from '../project/supabase/functions/vatavan/email.ts';

const base = { number: 'VTV-2026-00001', description: 'Family plan (10 GB), one year', amount: 74_900, voucher: 'FAMILYTEST', paymentId: 'pay_test123',
  subscriptionId: 'sub_test123', method: 'upi', paidAt: '2026-12-05T12:00:00Z', periodEnd: '2027-12-05T12:00:00Z',
  familyName: 'Sharma Parivar', site: 'sharma.vatavan.com', name: 'Asha Sharma', email: 'asha@example.com' };

test('Family receipt: number, family, item, voucher, method, IDs and the amount, no tax', () => {
  const e = receiptEmail({ ...base, kind: 'family' });
  const text = emailText(e), html = emailHtml(e);
  for (const s of ['VTV-2026-00001', 'Sharma Parivar · sharma.vatavan.com', 'Family plan (10 GB), one year', 'FAMILYTEST', 'Paid by: UPI', 'pay_test123', 'sub_test123', 'Amount paid: ₹749', 'Paid until: 5 December 2027', 'not GST-registered'])
    assert.ok(text.includes(s), s);
  assert.ok(!/tax invoice/i.test(text));
  assert.ok(html.includes('Hello Asha,') && html.includes('₹749'));
  assert.equal(receiptSubject({ ...base, kind: 'family' }), 'Your Vatavan receipt VTV-2026-00001: Family plan (10 GB), one year');
});

test('a gift says it changes nothing on the plan, and has no "See your plan" button', () => {
  const e = receiptEmail({ ...base, kind: 'support', description: 'A gift to Vatavan, ₹499', amount: 49_900, voucher: null, subscriptionId: null, periodEnd: null, orderId: 'order_test1' });
  assert.match(receiptSubject({ ...base, kind: 'support' }), /^Thank you: your gift/);
  const text = emailText(e);
  assert.ok(text.includes('doesn’t change your family’s plan') && text.includes('Order ID: order_test1') && !text.includes('Paid until'));
  assert.equal(e.button, undefined);
});

test('names from people are escaped in the email', () => {
  const html = emailHtml(receiptEmail({ ...base, kind: 'lifetime', name: '<b>X</b>', familyName: '<i>Y</i>' }));
  assert.ok(!html.includes('<b>X</b>') && !html.includes('<i>Y</i>'));
});

import { refundEmail, refundSubject } from '../project/supabase/functions/vatavan/receipt.ts';
test('refund note: a one-off correction, payments stay non-refundable, plan unchanged', () => {
  const t = emailText(refundEmail({ number: 'VTV-2026-00001', description: 'Family plan (10 GB), one year', refunded: 74_900, amount: 74_900, refundId: 'rfnd_test1', name: 'Asha Sharma', familyName: 'Sharma Parivar' }));
  for (const s of ['VTV-2026-00001', 'rfnd_test1', 'Refunded: ₹749', 'non-refundable once made', 'one-off correction', 'plan isn’t changed']) assert.ok(t.includes(s), s);
  assert.equal(refundSubject('VTV-2026-00001'), 'Refund issued for receipt VTV-2026-00001');
});
