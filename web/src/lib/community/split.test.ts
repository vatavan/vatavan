import { describe, it, expect, beforeEach } from 'vitest';
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(), key: () => null, length: 0,
} as Storage;
import { moveTamilChoice } from './index';

describe('Tamil split', () => {
  beforeEach(() => store.clear());
  it('moves a plain Tamil choice to the Iyer one when the family is Iyer, once', () => {
    store.set('fam-community', 'tamil');
    moveTamilChoice('tamil_iyer');
    expect(store.get('fam-community')).toBe('tamil_iyer');
    store.set('fam-community', 'tamil');   // chosen again later: left alone
    moveTamilChoice('tamil_iyer');
    expect(store.get('fam-community')).toBe('tamil');
  });
  it('leaves plain Tamil in other families', () => {
    store.set('fam-community', 'tamil');
    moveTamilChoice('tamil');
    expect(store.get('fam-community')).toBe('tamil');
  });
});
