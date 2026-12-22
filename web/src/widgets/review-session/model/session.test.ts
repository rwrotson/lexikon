import { describe, expect, it } from 'vitest';

import type { Grade, RecordedReview } from '@/entities/word';
import { makeWord } from '@/entities/word/testing';

import {
  completedCount,
  createSession,
  type SessionAction,
  type SessionCard,
  sessionReducer,
  type SessionState,
  suggestedGrade,
} from './session';

const card = (id: string, fields: Partial<SessionCard> = {}): SessionCard => ({
  word: makeWord({ id }),
  exercise: 'typing',
  notice: null,
  recorded: true,
  repeat: false,
  ...fields,
});
const attempt = { typed: 'x', result: 'wrong' } as const;
const reviewOf = (id: string): RecordedReview => ({
  word: makeWord({ id, status: 'learning' }),
  reviewId: `review-${id}`,
});

const run = (state: SessionState, ...actions: SessionAction[]): SessionState =>
  actions.reduce(sessionReducer, state);
const answer = (grade: Grade, review: RecordedReview | null): SessionAction[] => [
  { type: 'answerShown', attempt },
  { type: 'graded', grade, review },
];
const ids = ({ queue }: SessionState): string[] => queue.map(({ word }) => word.id);

describe('sessionReducer', () => {
  it('returns a forgotten word to the end until it is recalled and records it once', () => {
    const forgotten = run(createSession([card('1'), card('2')]), ...answer('again', reviewOf('1')));

    expect(ids(forgotten)).toEqual(['2', '1']);
    expect(completedCount(forgotten)).toBe(0);
    expect(forgotten.queue[1]).toMatchObject({
      recorded: false,
      repeat: true,
      word: { status: 'learning' },
    });

    const again = run(forgotten, ...answer('hard', reviewOf('2')), ...answer('again', null));
    expect(ids(again)).toEqual(['1']);
    expect(completedCount(again)).toBe(1);

    const finished = run(again, ...answer('good', null));
    expect(finished.queue).toEqual([]);
    expect(completedCount(finished)).toBe(2);
    expect(finished.answers.map(({ word, grade }) => [word.id, grade])).toEqual([
      ['1', 'again'],
      ['2', 'hard'],
    ]);
  });

  it('returns a forgotten word in practice too', () => {
    const state = run(createSession([card('1', { recorded: false })]), ...answer('again', null));

    expect(ids(state)).toEqual(['1']);
    expect(state.answers).toMatchObject([{ grade: 'again', recorded: false }]);
    expect(state.step).toBe(1);
  });

  it('undoes the last answer once, with the card as it was', () => {
    const start = run(createSession([card('1'), card('2')]), ...answer('good', reviewOf('1')));
    const shown = run(start, { type: 'answerShown', attempt });
    const graded = run(shown, { type: 'graded', grade: 'again', review: reviewOf('2') });
    expect(graded.undoable).toMatchObject({ wordId: '2', reviewId: 'review-2' });

    const undone = run(graded, { type: 'undone' });

    expect(undone).toEqual({ ...shown, undoable: null });
    expect(run(undone, { type: 'undone' })).toBe(undone);
  });

  it('keeps the session when the undo has expired', () => {
    const state = run(createSession([card('1')]), ...answer('good', reviewOf('1')));

    expect(run(state, { type: 'undoExpired' })).toEqual({ ...state, undoable: null });
  });

  it('drops a deleted word', () => {
    const state = run(createSession([card('1'), card('2')]), { type: 'wordMissing' });

    expect(ids(state)).toEqual(['2']);
    expect(state).toMatchObject({ total: 1, answers: [] });
    expect(completedCount(state)).toBe(0);
  });

  it('turns the current card into a flashcard', () => {
    const state = run(createSession([card('1'), card('2')]), { type: 'turnedIntoFlashcard' });

    expect(state.queue.map(({ exercise }) => exercise)).toEqual(['flashcard', 'typing']);
  });

  it('ignores events that do not fit', () => {
    const start = createSession([card('1')]);
    const empty = createSession([]);
    const shown = run(start, { type: 'answerShown', attempt });

    expect(run(start, { type: 'graded', grade: 'good', review: null })).toBe(start);
    expect(run(shown, { type: 'answerShown', attempt: { typed: 'y', result: 'correct' } })).toBe(
      shown,
    );
    expect(run(empty, ...answer('good', null), { type: 'turnedIntoFlashcard' })).toBe(empty);
  });
});

describe('suggestedGrade', () => {
  it.each([
    [null, 'good'],
    ['correct', 'good'],
    ['diacritics', 'hard'],
    ['wrong', 'again'],
  ] as const)('suggests a grade for %s', (result, grade) => {
    expect(suggestedGrade({ typed: null, result })).toBe(grade);
  });
});
