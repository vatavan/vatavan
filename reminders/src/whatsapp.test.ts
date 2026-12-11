import { describe, expect, it } from 'vitest';
import type { FeedRow } from './messages';
import { dayLabel, sendFamilyDays, waOccasion, waReady, waRequest } from './whatsapp';

const row = (o: Partial<FeedRow>): FeedRow => ({
  id: 'X', name: 'X', given_name: 'X', gender: 'm', is_living: true, birth_year: null, birth_date: null, birth_shared: true,
  death_date: null, janma_nakshatram: null, shraddha_tithi: null, parents: null, partner: null, ...o,
});
const rows: FeedRow[] = [
  row({ id: 'P', name: 'Priya', gender: 'f', birth_date: '19891203' }),
  row({ id: 'V', name: 'Vikram Sharma', birth_date: '19831203', birth_shared: false }),
  row({ id: 'H', name: 'Raghunath Sharma', is_living: false, birth_date: '19391212', death_date: '20150420' }),
  row({ id: 'A', name: 'Anu', gender: 'f', birth_date: '19951212' }),
  row({ id: 'B', name: 'Bala', birth_date: '19901212' }),
  row({ id: 'S', name: 'Shraddha Test', is_living: false, death_date: '20100000', shraddha_tithi: 'Purattasi|Amavasai' }),
];
const D = (s: string) => new Date(s + 'T00:00:00Z');
const ON = { WHATSAPP_ON: 'yes', WHATSAPP_FROM: '+910000000000', ZEPTOMAIL_TOKEN: 'k' };

describe('family days on WhatsApp', () => {
  it('names only the days anyone in the family can see, never years or private birthdays', () => {
    expect(waOccasion(rows, D('2026-12-03'))).toBe('Priya’s birthday');
    const many = waOccasion(rows, D('2026-12-12'))!;
    expect(many).toBe('Anu’s birthday, Bala’s birthday and 1 more');
    expect(many).not.toMatch(/19\d\d|20\d\d/);
    expect(waOccasion(rows, D('2026-12-04'))).toBeNull();
  });
  it('writes the day the way people say it', () => {
    expect(dayLabel(D('2026-12-12'))).toBe('Saturday 12 December');
  });
  it('stays off until it is switched on and set up', () => {
    expect(waReady({})).toBe(false);
    expect(waReady({ ...ON, WHATSAPP_ON: 'no' })).toBe(false);
    expect(waReady(ON)).toBe(true);
  });
  it('sends the approved template with the agent key', () => {
    const { url, init } = waRequest(ON, '+919876543210', { occasion: 'x' }, 'k1');
    expect(url).toBe('https://cpaas.zoho.in/v1.1/whatsapp');
    expect((init.headers as Record<string, string>).Authorization).toBe('Zoho-enczapikey k');
    expect(JSON.parse(String(init.body))).toMatchObject({ to: '+919876543210', template_alias: 'family-day', merge_info: { occasion: 'x' }, idempotency_key: 'k1' });
  });
  it('messages each admin who asked about tomorrow, and marks only accepted ones sent', async () => {
    const calls: string[] = [];
    const call = async <T,>(fn: string): Promise<T> => { calls.push(fn); return (fn === 'wa_recipients' ? [{ user_id: 'u1', phone: '+911' }, { user_id: 'u2', phone: '+912' }] : null) as T; };
    let n = 0;
    const fakeFetch = (async () => new Response('{}', { status: n++ === 0 ? 200 : 400 })) as unknown as typeof fetch;
    const log = await sendFamilyDays(ON, rows, D('2026-12-02'), call, fakeFetch);
    expect(log).toBe('whatsapp: 1 sent, 1 failed');
    expect(calls.filter((c) => c === 'wa_sent')).toHaveLength(1);
    expect(log).not.toContain('+91');
    expect(await sendFamilyDays({}, rows, D('2026-12-02'), call, fakeFetch)).toBe('whatsapp: off');
    expect(await sendFamilyDays(ON, rows, D('2026-12-03'), call, fakeFetch)).toBe('whatsapp: no family days tomorrow');
  });
});
