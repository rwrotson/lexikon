import { describe, expect, it, vi } from 'vitest';

import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { FakeSpeech, voice } from '@/shared/testing';

import { isScheduled, planExercise, prepareCards } from './start-session';

const DAY_MS = 86_400_000;
const inDays = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString();
const learning = (id: string, days: number) =>
  makeWord({ id, text: `word${id}`, status: 'learning', dueAt: inDays(days) });

describe('planExercise', () => {
  const word = makeWord({ id: '1', status: 'learning', context: 'Das Haus ist alt.' });

  it('uses the chosen exercise when the word allows it', () => {
    FakeSpeech.install([voice('de-DE')]);

    for (const exercise of ['flashcard', 'typing', 'cloze', 'listening'] as const) {
      expect(planExercise(word, exercise)).toEqual({ exercise, notice: null });
    }
  });

  it('explains why a word becomes a flashcard', () => {
    expect(planExercise({ ...word, context: null }, 'cloze')).toEqual({
      exercise: 'flashcard',
      notice: 'No saved sentence, so this is a flashcard.',
    });
    expect(planExercise(word, 'listening')).toEqual({
      exercise: 'flashcard',
      notice: 'No recording or German voice, so this is a flashcard.',
    });
  });

  it('mixes the possible exercises and shows new words as flashcards', () => {
    const mixed = (random: number, context: string | null = word.context) =>
      planExercise({ ...word, context }, 'mixed', () => random).exercise;

    expect([mixed(0), mixed(0.5), mixed(0.99)]).toEqual(['flashcard', 'typing', 'cloze']);
    expect(mixed(0.99, null)).toBe('typing');
    expect(planExercise(makeWord({ id: '1' }), 'mixed', () => 0.99).exercise).toBe('flashcard');
  });
});

describe('prepareCards', () => {
  it('fills a session with new words after the due ones', async () => {
    const fresh = Array.from({ length: 15 }, (_, index) =>
      makeWord({ id: `new${String(index)}`, text: `new${String(index)}` }),
    );
    const repository = createFakeWordRepository([...fresh, learning('due', -1)]);

    const cards = await prepareCards(repository, { kind: 'queue', size: 10 }, 'flashcard');

    expect(cards).toHaveLength(10);
    expect(cards[0]?.word.id).toBe('due');
    expect(cards.every(({ recorded }) => recorded)).toBe(true);
  });

  it('takes at most ten new words, whatever the session size', async () => {
    const fresh = Array.from({ length: 15 }, (_, index) =>
      makeWord({ id: `new${String(index)}`, text: `new${String(index)}` }),
    );
    const repository = createFakeWordRepository([...fresh, learning('due', -1)]);

    const cards = await prepareCards(repository, { kind: 'queue', size: 50 }, 'flashcard');

    expect(cards).toHaveLength(11);
    expect(cards.filter(({ word }) => word.status === 'new')).toHaveLength(10);
  });

  it('loads new words although others are due', async () => {
    const repository = createFakeWordRepository([
      ...Array.from({ length: 12 }, (_, index) =>
        makeWord({ id: `new${String(index)}`, dueAt: inDays(-index) }),
      ),
      learning('due', -30),
    ]);

    const cards = await prepareCards(repository, { kind: 'new', language: 'de' }, 'flashcard');

    expect(cards).toHaveLength(10);
    // Oldest first, as in the queue.
    expect(cards[0]?.word.id).toBe('new11');
    expect(cards.every(({ word }) => word.status === 'new')).toBe(true);
  });

  it('keeps the order of chosen words and records only those due', async () => {
    const repository = createFakeWordRepository([
      learning('a', 5),
      learning('b', -1),
      makeWord({ id: 'c' }),
    ]);
    const list = vi.spyOn(repository, 'list');

    const cards = await prepareCards(
      repository,
      { kind: 'selection', filter: { ids: ['c', 'a', 'b'] } },
      'typing',
    );

    expect(cards.map(({ word, recorded }) => [word.id, recorded])).toEqual([
      ['c', true],
      ['a', false],
      ['b', true],
    ]);

    await prepareCards(
      repository,
      { kind: 'selection', filter: { difficult: true, sort: 'difficulty' } },
      'mixed',
    );
    expect(list).toHaveBeenLastCalledWith({ difficult: true, sort: 'difficulty' });
  });
});

describe('isScheduled', () => {
  it('is true for new and due words', () => {
    expect(isScheduled(makeWord({ id: '1', dueAt: inDays(1) }))).toBe(true);
    expect(isScheduled(learning('1', -1))).toBe(true);
    expect(isScheduled(learning('1', 1))).toBe(false);
  });
});
