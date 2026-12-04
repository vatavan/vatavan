import { describe, expect, it } from 'vitest';
import { askBody, memoriesOf, mmss, questionsFor, QUESTION_IDEAS } from './stories';
import { splitSamples, RATE } from './wav';
import type { PostStub, Thread } from './types';

const th = (o: Partial<Thread>): Thread => ({ id: 't1', title: 'How did you meet?', body: '', category: 'memories', author: 'u', author_person: 'D', pinned: false, locked: false, reply_count: 0, created_at: '2026-11-30', edited_at: null, last_activity_at: '2026-11-30', mentions: ['A'], ...o });
const post = (o: Partial<PostStub>): PostStub => ({ id: 'p', thread_id: 't1', author: 'x', author_person: 'A', created_at: '2026-11-30', ...o });

describe('memories in Talk', () => {
  it('formats durations and offers ideas', () => { expect(mmss(75.4)).toBe('1:15'); expect(QUESTION_IDEAS.length).toBeGreaterThan(8); });
  it('mentions the person asked so the question reaches them', () => {
    expect(askBody('Asha [Akka]', 'A', ' How did you meet? ')).toMatch(/^@\[Asha Akka\]\(person:A\), How did you meet\?/);
  });
  it('lists questions waiting for me until I reply', () => {
    expect(questionsFor('A', [th({})], []).length).toBe(1);
    expect(questionsFor('A', [th({})], [post({})]).length).toBe(0);
    expect(questionsFor('A', [th({ category: 'general' })], []).length).toBe(0);
    expect(questionsFor('D', [th({})], []).length).toBe(0);   // my own question isn't for me
    expect(questionsFor('A', [th({})], [], ['t1']).length).toBe(0);   // answered long ago (outside the recent posts)
  });
  it('gathers a person’s memories', () => { expect(memoriesOf('A', [th({}), th({ id: 't2', mentions: [] })]).map((t) => t.id)).toEqual(['t1']); });
  it('cuts a long recording into pieces the speech model can take', () => {
    expect(splitSamples(new Float32Array(RATE * 130), RATE * 55).map((p) => p.length / RATE)).toEqual([55, 55, 20]);
    expect(splitSamples(new Float32Array(RATE * 55 + 100), RATE * 55).length).toBe(1);
  });
});
