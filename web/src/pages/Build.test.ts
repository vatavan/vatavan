import { describe, expect, it } from 'vitest';
import { buildChoices, newPersonId } from './Build';
import { welcomeDue } from '../components/WelcomeBuild';
import { parseRoute } from '../components/common';

const g = (m: Record<string, string>) => (id: string) => m[id] || '';

describe('Build the tree', () => {
  it('offers both parents when none are recorded, and no brothers or sisters yet', () => {
    const c = buildChoices([], [], g({}));
    expect(c).toMatchObject({ father: true, mother: true, sibling: false, spouse: true, child: true });
  });
  it('offers only the missing parent', () => {
    expect(buildChoices(['dad'], [], g({ dad: 'm' }))).toMatchObject({ father: false, mother: true, sibling: true });
    expect(buildChoices(['mum'], [], g({ mum: 'f' }))).toMatchObject({ father: true, mother: false, sibling: true });
  });
  it('offers no parents once two are recorded, whatever their genders', () => {
    expect(buildChoices(['a', 'b'], [], g({}))).toMatchObject({ father: false, mother: false });
  });
  it('makes the first husband or wife the other parent of a new child', () => {
    expect(buildChoices([], ['wife'], g({})).otherParentFor).toBe('wife');
  });
  it('makes person ids the same shape the database does', () => {
    const a = newPersonId(), b = newPersonId();
    expect(a).toMatch(/^[0-9a-f]{10}$/);
    expect(a).not.toBe(b);
  });
  it('opens at #/build and #/build/<person>', () => {
    expect(parseRoute('#/build')).toEqual({ page: 'build', id: undefined });
    expect(parseRoute('#/build/ab12cd34ef')).toEqual({ page: 'build', id: 'ab12cd34ef' });
  });
});

describe('Welcome sheet for a new admin', () => {
  const now = 1_000_000_000_000;
  it('shows for an admin with an empty tree', () => expect(welcomeDue(true, 0, null, now)).toBe(true));
  it('never shows to members or once the tree has people', () => {
    expect(welcomeDue(false, 0, null, now)).toBe(false);
    expect(welcomeDue(true, 1, null, now)).toBe(false);
  });
  it('waits a day after Remind me later', () => {
    expect(welcomeDue(true, 0, now - 3600_000, now)).toBe(false);
    expect(welcomeDue(true, 0, now - 25 * 3600_000, now)).toBe(true);
  });
});
