import { describe, it, expect } from 'vitest';
import { cleanDomain } from './OwnDomain';

describe('cleanDomain', () => {
  it('accepts an address a family owns, tidied', () => {
    expect(cleanDomain(' https://www.OurFamily.com/ ')).toBe('ourfamily.com');
    expect(cleanDomain('sharma-family.co.in')).toBe('sharma-family.co.in');
  });
  it('refuses vatavan.com addresses and things that are not addresses', () => {
    expect(cleanDomain('sharma.vatavan.com')).toBeNull();
    expect(cleanDomain('vatavan.com')).toBeNull();
    expect(cleanDomain('our family')).toBeNull();
    expect(cleanDomain('ourfamily')).toBeNull();
  });
});
