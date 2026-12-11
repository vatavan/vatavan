import { describe, expect, it } from 'vitest';
import { bouncesIn, verifyZepto } from './mailevents';

async function sign(key: string, body: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const s = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)))));
  return `ts=1596109465823;s=${encodeURIComponent(s)};s-algorithm=HmacSHA256`;
}
const sample = {
  event_name: ['hardbounce'],
  event_message: [{
    email_info: { subject: 'Sign in', to: [{ email_address: { address: 'Asha.Example@Example.org', name: 'Asha' } }] },
    event_data: [{ object: 'hardbounce', details: [{ reason: 'Mailbox asha.example@example.org does not exist', time: '2026-12-11' }] }],
    request_id: 'r1',
  }],
  mailagent_key: 'k', webhook_request_id: 'w',
};

describe('email bounce notifications', () => {
  it('accepts only bodies signed with our key', async () => {
    const body = JSON.stringify(sample);
    expect(await verifyZepto('secret', await sign('secret', body), body)).toBe(true);
    expect(await verifyZepto('secret', await sign('other', body), body)).toBe(false);
    expect(await verifyZepto('secret', await sign('secret', body), body + ' ')).toBe(false);
    expect(await verifyZepto('', await sign('x', body), body)).toBe(false);
    expect(await verifyZepto('secret', '', body)).toBe(false);
  });
  it('finds the bounced address, hard or soft, and never keeps an address in the reason', () => {
    const b = bouncesIn(sample);
    expect(b).toEqual([{ email: 'asha.example@example.org', hard: true, reason: 'Mailbox the address does not exist' }]);
    const soft = bouncesIn({ ...sample, event_name: 'softbounce', event_message: [{ ...sample.event_message[0], event_data: [{ object: 'softbounce', details: [{ reason: 'Mailbox full' }] }] }] });
    expect(soft[0].hard).toBe(false);
    expect(bouncesIn({})).toEqual([]);
    expect(bouncesIn(null)).toEqual([]);
  });
});
