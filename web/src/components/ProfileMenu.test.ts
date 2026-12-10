import { describe, expect, it } from 'vitest';
import { famHost } from './ProfileMenu';

describe('Switch family', () => {
  it('goes to a family\'s own domain when it has one, where its members are signed in', () => {
    expect(famHost({ slug: 'pbvr', domain: 'pbvrfamily.example' }, 'vatavan.com')).toBe('pbvrfamily.example');
    expect(famHost({ slug: 'sharma', domain: null }, 'vatavan.com')).toBe('sharma.vatavan.com');
  });
});

describe('the platform address (switching from a family on its own domain)', async () => {
  const { platformDomain } = await import('../lib/site');
  it('uses what the Worker sends, else the family’s other address, never the own domain’s top level', () => {
    expect(platformDomain('https://vatavan.com', [], 'pbvrfamily.com')).toBe('vatavan.com');
    expect(platformDomain(undefined, ['https://pbvrfamily.vatavan.com'], 'pbvrfamily.com')).toBe('vatavan.com');
    expect(platformDomain(undefined, [], 'sathyamangalam.vatavan.com')).toBe('vatavan.com');
    expect(platformDomain(undefined, [], 'pbvrfamily.com')).toBe('pbvrfamily.com');
    expect(famHost({ slug: 'sathyamangalam' }, platformDomain(undefined, ['https://pbvrfamily.vatavan.com'], 'pbvrfamily.com'))).toBe('sathyamangalam.vatavan.com');
  });
});
