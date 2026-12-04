import { TEXTILES } from '../../web/src/lib/textiles';
import { describe, expect, it } from 'vitest';
import { defaultFrom, payload, textFooter } from './mail';
import { emailHtml } from './index';

const m = { to: ['a@example.com'], subject: 'Hi', html: '<p>Hi</p>', text: 'Hello' };

describe('outgoing email', () => {
  it('always sends from family@ourfamily.example with a name', () => {
    expect(payload({}, m, 'welcome').from).toBe(defaultFrom());
    expect(defaultFrom()).toMatch(/^Our Family <family@ourfamily\.example>$/);
  });
  it('adds the footer to the plain-text part once', () => {
    expect(payload({}, m, 'welcome').text.endsWith(textFooter())).toBe(true);
    const again = payload({}, { ...m, text: `Hello\n\n${textFooter()}` }, 'welcome').text;
    expect(again.split('We never ask for passwords').length).toBe(2);
  });
  it('gives each email its own reference, so Gmail does not fold them together', () => {
    expect(payload({}, m, 'join', 'ref-1').headers['X-Entity-Ref-ID']).toBe('ref-1');
    expect(payload({}, m, 'join').headers['X-Entity-Ref-ID']).not.toBe(payload({}, m, 'join').headers['X-Entity-Ref-ID']);
  });
  it('offers unsubscribe only on emails people can turn off', () => {
    expect(payload({}, m, 'mention').headers['List-Unsubscribe']).toContain('https://ourfamily.example/#/privacy');
    expect(payload({}, m, 'welcome').headers['List-Unsubscribe']).toBeUndefined();
  });
  it('tags each kind and leaves bcc out when empty', () => {
    const p = payload({}, { ...m, bcc: [] }, 'digest');
    expect(p.tags).toEqual([{ name: 'category', value: 'digest' }]);
    expect('bcc' in p).toBe(false);
  });
  it('puts the digest in the shared layout (language, preheader, footer)', () => {
    const html = emailHtml([{ text: 'Hello', share: 'Hello' }], '2026-12-03');
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('We never ask for passwords');
  });
});

import { setBorders } from './mail';
import { layout, BORDER_TOKEN } from './brand';
describe('heritage borders on every email', () => {
  const html = layout({ preheader: 'x', headline: 'Hi.', body: '<p>x</p>' });
  it('every email has the thoranam and a woven border', () => {
    expect(html).toContain('https://ourfamily.example/email/thoranam.png');
    expect(html).toContain(BORDER_TOKEN);
  });
  it('each recipient gets their own border; others get their traditions\' default (sample settings: Hindi)', () => {
    setBorders([
      { email: 'Ravi@x.in', gender: 'm', border: 'veshti-blue' }, { email: 'asha@x.in', gender: 'f', border: 'phulkari' },
      { email: 'meera@x.in', gender: 'f', border: '' }, { email: 'arjun@x.in', gender: 'm', border: '' },
      { email: 'bad@x.in', gender: 'f', border: 'evil' }, { email: 'odd@x.in', gender: 'f', border: 'veshti-red' },
    ]);
    const of = (to: string) => payload({}, { to: [to], subject: 's', html, text: 't' }, 'welcome').html;
    expect(of('ravi@x.in')).toContain('/email/veshti-blue.png');
    expect(of('asha@x.in')).toContain('/email/phulkari.png');       // a choice from another community's dress
    expect(of('meera@x.in')).toContain('/email/banarasi.png');      // Hindi default for a woman
    expect(of('arjun@x.in')).toContain('/email/leheriya.png');      // Hindi default for a man
    expect(of('bad@x.in')).toContain('/email/banarasi.png');
    expect(of('odd@x.in')).toContain('/email/banarasi.png');        // a veshti only for men
    expect(of('nobody@x.in')).toContain('/email/leheriya.png');     // unknown: the family's default
    expect(of('ravi@x.in')).not.toContain(BORDER_TOKEN);
    setBorders([]);
  });
  it('every border an email can name has a picture on the site', async () => {
    const { existsSync } = await import('node:fs');
    for (const t of TEXTILES) expect(existsSync(new URL(`../../web/public/email/${t.id}.png`, import.meta.url)), t.id).toBe(true);
  });
});
