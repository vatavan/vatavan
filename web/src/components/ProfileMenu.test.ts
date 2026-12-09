import { describe, expect, it } from 'vitest';
import { famHost } from './ProfileMenu';

describe('Switch family', () => {
  it('goes to a family\'s own domain when it has one, where its members are signed in', () => {
    expect(famHost({ slug: 'pbvr', domain: 'pbvrfamily.example' }, 'vatavan.com')).toBe('pbvrfamily.example');
    expect(famHost({ slug: 'sharma', domain: null }, 'vatavan.com')).toBe('sharma.vatavan.com');
  });
});
