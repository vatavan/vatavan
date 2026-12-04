import type { PostStub, Thread } from './types';

/**
 * Memories in Talk (0052; life stories folded into Talk). "Ask someone a question" starts a conversation in the
 * Memories category that @-mentions them; they answer by typing or speaking (only the words are kept).
 */
export const QUESTION_IDEAS = [
  'How did you two meet?',
  'What was your house like when you were a child?',
  'What did your mother cook that you still miss?',
  'What was your wedding day like?',
  'What games did you play as a child?',
  'Who was the funniest person in the family?',
  'What was your first job, and how much did you earn?',
  'How did the family celebrate festivals when you were young?',
  'What do you remember about your grandparents?',
  'What is the best advice anyone gave you?',
  'Where did the family go on holidays or pilgrimages?',
  'What would you like your great-grandchildren to know?',
];

export const MAX_SPEAK_SECONDS = 300;
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The opening of a question conversation: mentions the person so it reaches them (bell, email, phone). */
export const askBody = (name: string, personId: string, question: string) =>
  `@[${name.replace(/[[\]]/g, '')}](person:${personId}), ${question.trim()}\n\nYou can answer by typing, or tap 🎤 **Answer by speaking**.`;

/** Questions waiting for me: Memories conversations that mention me, started by someone else, that I haven't replied to
 *  (`replied` = every conversation I have ever replied to; recent posts alone only cover the last 60 days). */
export function questionsFor(me: string | null | undefined, threads: Thread[], posts: PostStub[], replied: string[] = []): Thread[] {
  if (!me) return [];
  const done = new Set(replied);
  return threads.filter((t) => t.category === 'memories' && !t.locked && t.author_person !== me && (t.mentions || []).includes(me)
    && !done.has(t.id) && !posts.some((p) => p.thread_id === t.id && p.author_person === me))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** A person's memories: Memories conversations about them (they're mentioned) or that they started. */
export const memoriesOf = (id: string, threads: Thread[]) =>
  threads.filter((t) => t.category === 'memories' && ((t.mentions || []).includes(id) || t.author_person === id))
    .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at));
