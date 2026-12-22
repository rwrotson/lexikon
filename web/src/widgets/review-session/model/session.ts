import type { Exercise, Grade, RecordedReview, Word } from '@/entities/word';

import type { AnswerResult } from '../lib/answer';

/** The shown answer of the current card; `typed` and `result` are `null` for a flashcard. */
export interface Attempt {
  readonly typed: string | null;
  readonly result: AnswerResult | null;
}

/** One turn of a word. */
export interface SessionCard {
  readonly word: Word;
  readonly exercise: Exercise;
  /** Why the word is a flashcard although another exercise was chosen. */
  readonly notice: string | null;
  /** The answer changes the schedule: the word was new or due, and this is its first turn. */
  readonly recorded: boolean;
  /** The word was forgotten earlier in this session. */
  readonly repeat: boolean;
}

/** First answer to a word; later turns do not count. */
export interface FirstAnswer {
  readonly word: Word;
  readonly grade: Grade;
  readonly recorded: boolean;
}

interface Position {
  /** The current card comes first. */
  readonly queue: readonly SessionCard[];
  readonly attempt: Attempt | null;
  readonly answers: readonly FirstAnswer[];
  /** Turns taken; identifies the current card, because a word may follow itself. */
  readonly step: number;
}

/** Last answer; `reviewId` is `null` when it was not recorded. */
export interface Undoable {
  readonly wordId: string;
  readonly reviewId: string | null;
  readonly position: Position;
}

/** Progress of a review session. */
export interface SessionState extends Position {
  /** Words in the session. */
  readonly total: number;
  readonly undoable: Undoable | null;
}

/** What happens in a session. */
export type SessionAction =
  | { readonly type: 'answerShown'; readonly attempt: Attempt }
  | {
      readonly type: 'graded';
      readonly grade: Grade;
      /** `null` for practice. */
      readonly review: RecordedReview | null;
    }
  | { readonly type: 'undone' }
  /** The last answer can no longer be undone. */
  | { readonly type: 'undoExpired' }
  /** The current word no longer exists. */
  | { readonly type: 'wordMissing' }
  /** The current word cannot be played. */
  | { readonly type: 'turnedIntoFlashcard' };

/** Starts a session with one card per word. */
export const createSession = (cards: readonly SessionCard[]): SessionState => ({
  queue: cards,
  attempt: null,
  answers: [],
  step: 0,
  total: cards.length,
  undoable: null,
});

/** Words answered well enough to leave the session. */
export const completedCount = (state: SessionState): number => state.total - state.queue.length;

const SUGGESTED: Record<AnswerResult, Grade> = {
  correct: 'good',
  diacritics: 'hard',
  wrong: 'again',
};

/** Grade that fits the answer; a flashcard is assumed to be recalled. */
export const suggestedGrade = ({ result }: Attempt): Grade =>
  result === null ? 'good' : SUGGESTED[result];

/** Cards after the current one was graded; a forgotten word goes to the end. */
function nextQueue(
  [card, ...rest]: readonly SessionCard[],
  grade: Grade,
  word: Word,
): readonly SessionCard[] {
  return card === undefined || grade !== 'again'
    ? rest
    : [...rest, { ...card, word, recorded: false, repeat: true }];
}

function applyGrade(
  state: SessionState,
  { grade, review }: Extract<SessionAction, { type: 'graded' }>,
): SessionState {
  const card = state.queue[0];
  if (card === undefined || state.attempt === null) {
    return state;
  }
  const word = review?.word ?? card.word;
  const { queue, attempt, answers, step } = state;
  return {
    ...state,
    queue: nextQueue(queue, grade, word),
    attempt: null,
    answers: card.repeat ? answers : [...answers, { word, grade, recorded: review !== null }],
    step: step + 1,
    undoable: {
      wordId: card.word.id,
      reviewId: review?.reviewId ?? null,
      position: { queue, attempt, answers, step },
    },
  };
}

function turnIntoFlashcard(state: SessionState): SessionState {
  const [card, ...rest] = state.queue;
  return card === undefined
    ? state
    : { ...state, queue: [{ ...card, exercise: 'flashcard' }, ...rest], attempt: null };
}

const undo = (state: SessionState): SessionState =>
  state.undoable === null ? state : { ...state, ...state.undoable.position, undoable: null };

const showAnswer = (state: SessionState, attempt: Attempt): SessionState =>
  state.attempt === null && state.queue.length > 0 ? { ...state, attempt } : state;

/** Applies an event to the session. */
export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'answerShown':
      return showAnswer(state, action.attempt);
    case 'graded':
      return applyGrade(state, action);
    case 'undone':
      return undo(state);
    case 'undoExpired':
      return { ...state, undoable: null };
    case 'wordMissing':
      return {
        ...state,
        queue: state.queue.slice(1),
        attempt: null,
        step: state.step + 1,
        total: state.total - 1,
        undoable: null,
      };
    case 'turnedIntoFlashcard':
      return turnIntoFlashcard(state);
  }
}
