import { describe, expect, it } from 'vitest';
import { adminEmail, askerEmail, readAsk, readReply, supportPrompt, vatavanEmail, FAULT, REPORT, type SupportRow } from './support';

const row: SupportRow = { id: 't1', who: 'admins', email: 'admin@x.in', asker: 'Asha Rao', question: 'My <b>grandmother</b> is missing', page: '#/p/A', kind: 'family', reply: null, family: 'Rao family', site: 'rao' };

describe('support helper', () => {
  it('keeps only what the helper needs, cut to size', () => {
    const a = readAsk({ question: ' How do I add a photo? ', page: 'https://evil.example', role: 'owner', help: Array(9).fill({ id: 'p', q: 'Q', a: 'A'.repeat(5000) }), history: Array(9).fill({ q: 'hi', a: 'hello' }), email: 'x@y' })!;
    expect(a.question).toBe('How do I add a photo?');
    expect(a.page).toBe('#/');
    expect(a.role).toBe('member');
    expect(a.help).toHaveLength(6);
    expect(a.help[0].a).toHaveLength(1500);
    expect(a.history).toHaveLength(4);
    expect(a).not.toHaveProperty('email');
    expect(readAsk({ question: '' })).toBeNull();
  });
  it('answers only from the help it was given', () => {
    const pr = supportPrompt(readAsk({ question: 'x?', page: '#/photos', title: 'Photos', role: 'admin', help: [{ id: 'photos', q: 'How do I share a photo?', a: 'Tap **Add photos**.' }] })!, 'Rao');
    expect(pr).toContain('Answer ONLY from the HELP');
    expect(pr).toContain('Tap **Add photos**.');
    expect(pr).toContain(REPORT);
    expect(pr).toContain(FAULT);
  });
  it('reads the report markers', () => {
    expect(readReply(`Your admins can fix that. ${REPORT}`)).toEqual({ text: 'Your admins can fix that.', report: true, kind: 'family' });
    expect(readReply(`Try reloading. ${FAULT}`)).toEqual({ text: 'Try reloading.', report: true, kind: 'site' });
    expect(readReply('Tap **Add photos**.').report).toBe(false);
  });
});

describe('support emails', () => {
  it('admins get the question, escaped, and a link to Admin → Support', () => {
    const m = adminEmail(row);
    expect(m.html).toContain('&lt;b&gt;grandmother&lt;/b&gt;');
    expect(m.html).toContain('/#/admin/support');
    expect(m.subject).toBe('Asha Rao asked for help');
  });
  it('Vatavan gets the family, page and words only', () => {
    const m = vatavanEmail({ ...row, who: 'vatavan', kind: 'site' });
    expect(m.subject).toMatch(/^Support: rao · /);
    expect(m.text).toContain('#/p/A');
    expect(m.text).not.toContain('admin@x.in');
  });
  it('the asker gets the reply and a link to Support', () => {
    const m = askerEmail({ ...row, who: 'asker', reply: 'Added her, thank you!' });
    expect(m.text).toContain('Added her, thank you!');
    expect(m.text).toContain('/#/support');
  });
});
