import {
  EXERCISES,
  type Exercise,
  type ExerciseChoice,
  languageName,
  type Word,
  type WordFilter,
  type WordRepository,
} from '@/entities/word';

import type { SessionCard } from './session';
import { clozeObstacle } from '../lib/cloze';
import { canPlay, loadVoices } from '../lib/speech';

/** Words in a regular session. */
export const SESSION_SIZES = [10, 20, 50] as const;

/** Number of words in a regular session. */
export type SessionSize = (typeof SESSION_SIZES)[number];

/** Most new words in a session, so that their reviews do not pile up; more are offered at its end. */
export const MAX_NEW_WORDS = 10;

/** Where the words of a session come from. */
export type SessionSource =
  | {
      readonly kind: 'queue';
      readonly language?: string | undefined;
      readonly size: SessionSize;
    }
  /** Never-reviewed words only. */
  | { readonly kind: 'new'; readonly language?: string | undefined }
  /** Chosen words, whatever their schedule. */
  | { readonly kind: 'selection'; readonly filter: WordFilter };

/** Why the word cannot be asked with this exercise, or `null` when it can. */
function obstacle(word: Word, exercise: Exercise): string | null {
  switch (exercise) {
    case 'flashcard':
    case 'typing':
      return null;
    case 'cloze':
      return clozeObstacle(word);
    case 'listening':
      return canPlay(word) ? null : `No recording or ${languageName(word.language)} voice`;
  }
}

/** Exercise of a word: the chosen one if possible, or any possible one for a mixed session. */
export function planExercise(
  word: Word,
  choice: ExerciseChoice,
  random: () => number = Math.random,
): Pick<SessionCard, 'exercise' | 'notice'> {
  if (choice === 'mixed') {
    const possible =
      word.status === 'new' ? [] : EXERCISES.filter((item) => obstacle(word, item) === null);
    const exercise = possible[Math.floor(random() * possible.length)] ?? 'flashcard';
    return { exercise, notice: null };
  }
  const reason = obstacle(word, choice);
  return reason === null
    ? { exercise: choice, notice: null }
    : { exercise: 'flashcard', notice: `${reason}, so this is a flashcard.` };
}

/** Whether reviewing the word now follows its schedule. */
export const isScheduled = (word: Word, now: number = Date.now()): boolean =>
  word.status === 'new' || Date.parse(word.dueAt) <= now;

async function loadWords(
  repository: WordRepository,
  source: SessionSource,
): Promise<readonly Word[]> {
  switch (source.kind) {
    case 'queue': {
      const { language, size } = source;
      // Due words come first; new ones fill the places left.
      return (await repository.queue({ language, limit: size, newLimit: MAX_NEW_WORDS })).words;
    }
    case 'new': {
      // The review queue would put due words first. New words are due since they were added.
      const { language } = source;
      const { words } = await repository.list({ language, status: 'new', sort: 'due' });
      return words.slice(0, MAX_NEW_WORDS);
    }
    case 'selection': {
      const { words } = await repository.list(source.filter);
      const { ids = [] } = source.filter;
      return ids.length === 0
        ? words
        : words.toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    }
  }
}

/** Loads the words of a session and plans a card for each. */
export async function prepareCards(
  repository: WordRepository,
  source: SessionSource,
  choice: ExerciseChoice,
): Promise<SessionCard[]> {
  const [words] = await Promise.all([
    loadWords(repository, source),
    choice === 'listening' || choice === 'mixed' ? loadVoices() : undefined,
  ]);
  const now = Date.now();
  return words.map((word) => ({
    word,
    ...planExercise(word, choice),
    recorded: source.kind !== 'selection' || isScheduled(word, now),
    repeat: false,
  }));
}
