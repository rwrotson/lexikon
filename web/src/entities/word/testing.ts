import { describe, expect, it } from 'vitest';

import {
  isDifficult,
  mergeTags,
  nextIntervals,
  nextSchedule,
  type ReviewSchedule,
  scheduleFor,
} from '@/shared/mocks';

import type { WordRepository } from './model/repository';
import {
  type DictionaryEntry,
  DuplicateWordError,
  type Grade,
  type NewWord,
  type QueueRequest,
  type ReviewRecord,
  ReviewUndoError,
  type Word,
  WORD_LIMITS,
  WORD_PAGE_SIZE,
  WordNotFoundError,
  type WordFilter,
  type WordSort,
  type WordStatus,
} from './model/word';

const DAY_MS = 86_400_000;
const QUEUE_LIMIT = 20;
const NEW_LIMIT = 10;
const MAX_TAGS = 20;
const STATUS_INTERVALS: Record<WordStatus, number> = { new: 0, learning: 1, mature: 21 };
const SCORES: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };

/** Whole-second UTC timestamp, as the API sends it. */
const timestamp = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Builds a dictionary entry for tests; optional parts are empty unless given. */
export function makeEntry(
  fields: Partial<DictionaryEntry> & Pick<DictionaryEntry, 'headword'>,
): DictionaryEntry {
  return {
    lemma: null,
    formOf: null,
    lexemes: [],
    monolingualLexemes: [],
    sourceUrl: null,
    synonyms: [],
    antonyms: [],
    derived: [],
    related: [],
    collocations: [],
    pronunciations: [],
    etymology: null,
    grammar: null,
    examples: [],
    frequency: null,
    sources: [],
    ...fields,
  };
}

/** Builds a word for tests; fields not given get placeholder values. */
export function makeWord(fields: Partial<Word> & Pick<Word, 'id'>): Word {
  const now = timestamp(Date.now());
  const intervalDays = fields.intervalDays ?? STATUS_INTERVALS[fields.status ?? 'new'];
  return {
    text: 'Haus',
    language: 'de',
    translation: 'дом',
    context: null,
    sourceApp: null,
    sourceUrl: null,
    entry: null,
    entryEdited: false,
    notes: null,
    tags: [],
    ownExamples: [],
    createdAt: now,
    updatedAt: now,
    dueAt: now,
    status: 'new',
    intervalDays,
    nextIntervals: nextIntervals(scheduleFor(intervalDays)),
    ...fields,
  };
}

interface StoredWord {
  word: Word;
  schedule: ReviewSchedule;
  history: ReviewRecord[];
  /** State before each review in `history`. */
  previous: { word: Word; schedule: ReviewSchedule }[];
}

const COMPARE: Record<WordSort, (a: StoredWord, b: StoredWord) => number> = {
  created: () => 0,
  text: (a, b) => a.word.text.localeCompare(b.word.text),
  due: (a, b) => Date.parse(a.word.dueAt) - Date.parse(b.word.dueAt),
  difficulty: (a, b) => a.schedule.ease - b.schedule.ease,
};

const matchesFields = (word: Word, { q = '', language, status }: WordFilter): boolean =>
  [word.text, word.translation].some((text) => text.toLowerCase().includes(q.toLowerCase())) &&
  (language === undefined || word.language === language) &&
  (status === undefined || word.status === status);

const matches = ({ word, history }: StoredWord, filter: WordFilter): boolean =>
  matchesFields(word, filter) &&
  (filter.tag === undefined || mergeTags(word.tags, [filter.tag]).length === word.tags.length) &&
  (filter.difficult !== true || isDifficult(history.map(({ score }) => score))) &&
  (!filter.ids?.length || filter.ids.includes(word.id));

const countBy = <T>(items: readonly T[], test: (item: T) => boolean): number =>
  items.filter(test).length;

const isDue = ({ word, schedule }: StoredWord, at: number): boolean =>
  schedule.interval > 0 && Date.parse(word.dueAt) <= at;

/** In-memory `WordRepository` for tests; starts with `seed`, newest first. */
export function createFakeWordRepository(seed: readonly Word[] = []): WordRepository {
  let words: StoredWord[] = seed.map((word) => ({
    word,
    schedule: scheduleFor(word.intervalDays),
    history: [],
    previous: [],
  }));
  let nextId = 1;
  const newId = () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`;
  const find = (id: string): StoredWord => {
    const stored = words.find((candidate) => candidate.word.id === id);
    if (stored === undefined) {
      throw new WordNotFoundError(id);
    }
    return stored;
  };
  const assertUnique = (text: string, language: string, exceptId?: string): void => {
    const duplicate = words.some(
      ({ word }) =>
        word.id !== exceptId &&
        word.language === language &&
        word.text.toLowerCase() === text.toLowerCase(),
    );
    if (duplicate) {
      throw new DuplicateWordError(text);
    }
  };
  const run = <T>(action: () => T): Promise<T> => Promise.resolve().then(action);

  return {
    list: (filter, cursor) =>
      run(() => {
        const sort = filter.sort ?? 'created';
        if (cursor?.startsWith(`${sort}:`) === false) {
          throw new Error('The cursor belongs to another sort order');
        }
        const matching = words
          .filter((stored) => matches(stored, filter))
          .sort(COMPARE[sort])
          .map(({ word }) => word);
        const start = matching.findIndex(({ id }) => `${sort}:${id}` === cursor) + 1;
        const size = filter.ids?.length ? WORD_LIMITS.filterIds : WORD_PAGE_SIZE;
        const [next] = matching.slice(start + size);
        const page = matching.slice(start, start + size);
        return {
          words: page,
          nextCursor: next === undefined ? undefined : `${sort}:${String(page.at(-1)?.id)}`,
        };
      }),
    get: (id) => run(() => find(id).word),
    suggestTranslation: ({ text, sourceLanguage, targetLanguage }) =>
      Promise.resolve(`«${text}» [${sourceLanguage}→${targetLanguage}]`),
    lookupEntry: () => Promise.resolve(null),
    create: (input: NewWord) =>
      run(() => {
        assertUnique(input.text, input.language);
        const now = timestamp(Date.now());
        const word = makeWord({
          ...input,
          id: newId(),
          createdAt: now,
          updatedAt: now,
          dueAt: now,
          status: 'new',
        });
        words = [{ word, schedule: scheduleFor(0), history: [], previous: [] }, ...words];
        return word;
      }),
    refreshDictionary: (id) =>
      run(() => {
        const stored = find(id);
        if (stored.word.entryEdited) {
          throw new Error('This dictionary entry was edited by hand.');
        }
        stored.word = {
          ...stored.word,
          entry: stored.word.entry ?? makeEntry({ headword: stored.word.text }),
          updatedAt: timestamp(Date.now()),
        };
        return stored.word;
      }),
    update: (id, changes) =>
      run(() => {
        const stored = find(id);
        if (changes.text !== undefined) {
          assertUnique(changes.text, stored.word.language, id);
        }
        stored.word = { ...stored.word, ...changes, updatedAt: timestamp(Date.now()) };
        return stored.word;
      }),
    remove: (id) =>
      run(() => {
        find(id);
        words = words.filter(({ word }) => word.id !== id);
      }),
    addTags: (ids, tags) =>
      run(() => {
        const merged = ids.map((id) => {
          const stored = find(id);
          return { stored, tags: mergeTags(stored.word.tags, tags) };
        });
        if (merged.some((item) => item.tags.length > MAX_TAGS)) {
          throw new Error(`A word cannot have more than ${String(MAX_TAGS)} tags`);
        }
        for (const item of merged) {
          item.stored.word = { ...item.stored.word, tags: item.tags };
        }
      }),
    removeMany: (ids) =>
      run(() => {
        ids.forEach(find);
        words = words.filter(({ word }) => !ids.includes(word.id));
      }),
    match: (language, texts) =>
      run(() => {
        const saved = new Map(
          words
            .filter(({ word }) => word.language === language)
            .map(({ word }) => [word.text.toLowerCase(), word.id]),
        );
        return new Map(
          texts.flatMap((text) => {
            const id = saved.get(text.toLowerCase());
            return id === undefined ? [] : [[text, id] as const];
          }),
        );
      }),
    overview: () =>
      run(() => {
        const now = Date.now();
        const languages = [...new Set(words.map(({ word }) => word.language))].map((language) => {
          const own = words.filter(({ word }) => word.language === language);
          const due = countBy(own, (stored) => isDue(stored, now));
          return {
            language,
            total: own.length,
            due,
            new: countBy(own, ({ word }) => word.status === 'new'),
            learning: countBy(own, ({ word }) => word.status === 'learning'),
            mature: countBy(own, ({ word }) => word.status === 'mature'),
            dueNextDay: countBy(own, (stored) => isDue(stored, now + DAY_MS)) - due,
          };
        });
        const tags = mergeTags(
          [],
          words.flatMap(({ word }) => word.tags),
        ).map((tag) => ({ tag, count: countBy(words, (stored) => matches(stored, { tag })) }));
        return {
          languages: languages.sort((a, b) => b.total - a.total),
          tags: tags.sort((a, b) => b.count - a.count),
          difficult: countBy(words, (stored) => matches(stored, { difficult: true })),
        };
      }),
    queue: ({ language, limit = QUEUE_LIMIT, newLimit = NEW_LIMIT } = {}) =>
      run(() => {
        const now = Date.now();
        const inLanguage = words.filter(
          ({ word }) => language === undefined || word.language === language,
        );
        const due = inLanguage
          .filter((stored) => isDue(stored, now))
          .sort((a, b) => Date.parse(a.word.dueAt) - Date.parse(b.word.dueAt));
        const fresh = inLanguage.filter((stored) => stored.schedule.interval === 0).reverse();
        const session = [...due, ...fresh.slice(0, newLimit)].slice(0, limit);
        return { words: session.map(({ word }) => word), due: due.length, new: fresh.length };
      }),
    review: (id, grade, exercise) =>
      run(() => {
        const stored = find(id);
        const score = SCORES[grade];
        const now = Date.now();
        const schedule = nextSchedule(stored.schedule, score);
        stored.previous = [{ word: stored.word, schedule: stored.schedule }, ...stored.previous];
        stored.schedule = schedule;
        stored.word = {
          ...stored.word,
          status: schedule.interval >= 21 ? 'mature' : 'learning',
          dueAt: timestamp(now + schedule.interval * DAY_MS),
          intervalDays: schedule.interval,
          nextIntervals: nextIntervals(schedule),
        };
        const reviewId = newId();
        stored.history = [
          {
            id: reviewId,
            reviewedAt: timestamp(now),
            exerciseType: exercise,
            score,
            intervalDays: schedule.interval,
          },
          ...stored.history,
        ];
        return { word: stored.word, reviewId };
      }),
    undoReview: (id, reviewId) =>
      run(() => {
        const stored = find(id);
        if (!stored.history.some((review) => review.id === reviewId)) {
          throw new WordNotFoundError(id);
        }
        const [previous, ...earlier] = stored.previous;
        if (stored.history[0]?.id !== reviewId || previous === undefined) {
          throw new ReviewUndoError(reviewId);
        }
        const { status, dueAt, intervalDays, nextIntervals: intervals } = previous.word;
        stored.word = { ...stored.word, status, dueAt, intervalDays, nextIntervals: intervals };
        stored.schedule = previous.schedule;
        stored.previous = earlier;
        stored.history = stored.history.slice(1);
        return stored.word;
      }),
    history: (id) => run(() => [...find(id).history]),
  };
}

const MISSING_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const newWord = (text: string, overrides: Partial<NewWord> = {}): NewWord => ({
  text,
  language: 'de',
  translation: `${text} (ru)`,
  context: null,
  sourceUrl: null,
  ...overrides,
});

/** Behaviour every `WordRepository` adapter must share; `create` returns an empty repository. */
export function describeWordRepositoryContract(name: string, create: () => WordRepository): void {
  describe(`${name} satisfies the WordRepository contract`, () => {
    it('starts empty', async () => {
      await expect(create().list({})).resolves.toEqual({ words: [], nextCursor: undefined });
    });

    it('creates a new word that is due now', async () => {
      const repository = create();

      const word = await repository.create(
        newWord('Haus', { context: 'Das Haus ist alt.', sourceUrl: 'https://example.com' }),
      );

      expect(word).toMatchObject({
        text: 'Haus',
        language: 'de',
        translation: 'Haus (ru)',
        context: 'Das Haus ist alt.',
        sourceUrl: 'https://example.com',
        entry: null,
        status: 'new',
      });
      expect(word.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      await expect(repository.get(word.id)).resolves.toEqual(word);
    });

    it('lists newest first and filters by text, translation, language, and status', async () => {
      const repository = create();
      const haus = await repository.create(newWord('Haus', { translation: 'дом' }));
      const maison = await repository.create(
        newWord('maison', { language: 'fr', translation: 'дом' }),
      );
      const baum = await repository.create(newWord('Baum', { translation: 'дерево' }));
      await repository.review(baum.id, 'good', 'flashcard');

      const texts = async (filter: Parameters<WordRepository['list']>[0]) =>
        (await repository.list(filter)).words.map((word) => word.text);

      await expect(texts({})).resolves.toEqual(['Baum', 'maison', 'Haus']);
      await expect(texts({ q: 'ДОМ' })).resolves.toEqual([maison.text, haus.text]);
      await expect(texts({ q: 'au' })).resolves.toEqual(['Baum', 'Haus']);
      await expect(texts({ language: 'fr' })).resolves.toEqual(['maison']);
      await expect(texts({ status: 'learning' })).resolves.toEqual(['Baum']);
      await expect(texts({ q: 'дом', language: 'de', status: 'new' })).resolves.toEqual(['Haus']);
    });

    it('pages through long lists with a cursor', async () => {
      const repository = create();
      for (let index = 0; index <= WORD_PAGE_SIZE; index += 1) {
        await repository.create(newWord(`word${String(index)}`));
      }

      const first = await repository.list({});
      expect(first.words).toHaveLength(WORD_PAGE_SIZE);
      expect(first.nextCursor).toBeDefined();
      const second = await repository.list({}, first.nextCursor);

      expect(second).toEqual({
        words: [expect.objectContaining({ text: 'word0' })],
        nextCursor: undefined,
      });
    });

    it('rejects a duplicate in the same language, ignoring case', async () => {
      const repository = create();
      await repository.create(newWord('Haus'));

      await expect(repository.create(newWord('haus'))).rejects.toThrow(DuplicateWordError);
      await expect(repository.create(newWord('Haus', { language: 'nl' }))).resolves.toMatchObject({
        language: 'nl',
      });
    });

    it('updates fields, clears optional ones, and rejects duplicate text', async () => {
      const repository = create();
      await repository.create(newWord('Baum'));
      const word = await repository.create(newWord('Hause', { context: 'Zu Hause' }));

      const updated = await repository.update(word.id, { text: 'Haus', context: null });

      expect(updated).toMatchObject({ text: 'Haus', translation: word.translation, context: null });
      await expect(repository.get(word.id)).resolves.toEqual(updated);
      await expect(repository.update(word.id, { text: 'BAUM' })).rejects.toThrow(
        DuplicateWordError,
      );
    });

    it('removes a word', async () => {
      const repository = create();
      const word = await repository.create(newWord('Haus'));

      await repository.remove(word.id);

      await expect(repository.list({})).resolves.toEqual({ words: [], nextCursor: undefined });
    });

    it('queues new words, oldest first, and schedules them after a review', async () => {
      const repository = create();
      const first = await repository.create(newWord('Haus'));
      const second = await repository.create(newWord('Baum'));
      await repository.create(newWord('maison', { language: 'fr' }));

      const queue = await repository.queue({ language: 'de' });
      expect(queue).toMatchObject({ due: 0, new: 2 });
      expect(queue.words.map((word) => word.id)).toEqual([first.id, second.id]);

      const { word: reviewed } = await repository.review(first.id, 'good', 'flashcard');

      expect(reviewed.status).toBe('learning');
      expect(Date.parse(reviewed.dueAt)).toBeGreaterThan(Date.now());
      const after = await repository.queue();
      expect(after).toMatchObject({ due: 0, new: 2 });
      expect(after.words.map((word) => word.id)).not.toContain(first.id);
    });

    it('limits the queue and the new words in it', async () => {
      const repository = create();
      for (const text of ['eins', 'zwei', 'drei']) {
        await repository.create(newWord(text));
      }
      const texts = async (request: QueueRequest) =>
        (await repository.queue(request)).words.map((word) => word.text);

      await expect(texts({ limit: 2 })).resolves.toEqual(['eins', 'zwei']);
      await expect(texts({ limit: 3, newLimit: 1 })).resolves.toEqual(['eins']);
      await expect(texts({ newLimit: 0 })).resolves.toEqual([]);
    });

    it('records the review history, newest first', async () => {
      const repository = create();
      const word = await repository.create(newWord('Haus'));
      await repository.review(word.id, 'again', 'typing');
      await repository.review(word.id, 'easy', 'flashcard');

      const history = await repository.history(word.id);

      expect(
        history.map((review) => [review.exerciseType, review.score, review.intervalDays]),
      ).toEqual([
        ['flashcard', 5, 3],
        ['typing', 1, 1],
      ]);
    });

    it('previews the interval of each answer and gives them different intervals', async () => {
      const repository = create();
      const word = await repository.create(newWord('Haus'));
      expect(word).toMatchObject({
        intervalDays: 0,
        nextIntervals: { again: 1, hard: 1, good: 1, easy: 3 },
      });

      await repository.review(word.id, 'good', 'flashcard');
      const { word: second } = await repository.review(word.id, 'good', 'flashcard');

      expect(second).toMatchObject({
        intervalDays: 6,
        nextIntervals: { again: 1, hard: 7, good: 15, easy: 20 },
      });
    });

    it('undoes only the latest review and restores the schedule', async () => {
      const repository = create();
      const word = await repository.create(newWord('Haus'));
      const first = await repository.review(word.id, 'easy', 'typing');
      const second = await repository.review(word.id, 'again', 'typing');

      await expect(repository.undoReview(word.id, first.reviewId)).rejects.toThrow(ReviewUndoError);
      await expect(repository.undoReview(word.id, second.reviewId)).resolves.toEqual(first.word);
      await expect(repository.undoReview(word.id, second.reviewId)).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.undoReview(word.id, first.reviewId)).resolves.toEqual(word);
      await expect(repository.history(word.id)).resolves.toEqual([]);
    });

    it('filters by tag, ids, and difficulty', async () => {
      const repository = create();
      const haus = await repository.create(newWord('Haus', { tags: ['Home'] }));
      const baum = await repository.create(newWord('Baum'));
      await repository.review(haus.id, 'again', 'flashcard');
      await repository.review(haus.id, 'again', 'flashcard');
      await repository.review(baum.id, 'again', 'flashcard');

      const texts = async (filter: WordFilter) =>
        (await repository.list(filter)).words.map((word) => word.text);

      await expect(texts({ tag: 'home' })).resolves.toEqual(['Haus']);
      await expect(texts({ ids: [haus.id, baum.id] })).resolves.toEqual(['Baum', 'Haus']);
      await expect(texts({ ids: [baum.id] })).resolves.toEqual(['Baum']);
      await expect(texts({ ids: [], difficult: false })).resolves.toHaveLength(2);
      await expect(texts({ difficult: true })).resolves.toEqual(['Haus']);
    });

    it('sorts the list and pages with a cursor of the same sort only', async () => {
      const repository = create();
      for (let index = 0; index <= WORD_PAGE_SIZE; index += 1) {
        await repository.create(newWord(`w${String.fromCharCode(97 + index)}`));
      }
      const [last] = (await repository.list({ q: 'wa' })).words;
      await repository.review(String(last?.id), 'again', 'flashcard');

      const first = await repository.list({ sort: 'text' });
      const second = await repository.list({ sort: 'text' }, first.nextCursor);

      expect(first.words[0]?.text).toBe('wa');
      expect(second.words.map((word) => word.text)).toEqual(['wu']);
      await expect(repository.list({ sort: 'due' }, first.nextCursor)).rejects.toThrow();
      expect((await repository.list({ sort: 'difficulty' })).words[0]?.text).toBe('wa');
      const due = await repository.list({ sort: 'due' });
      const rest = await repository.list({ sort: 'due' }, due.nextCursor);
      expect(rest.words.map((word) => word.text)).toEqual(['wa']);
    });

    it('tags and removes several words, or none when one is missing', async () => {
      const repository = create();
      const haus = await repository.create(newWord('Haus', { tags: ['Home'] }));
      const baum = await repository.create(newWord('Baum'));
      const full = await repository.create(
        newWord('voll', { tags: Array.from({ length: 20 }, (_, index) => `t${String(index)}`) }),
      );

      await expect(repository.addTags([haus.id, MISSING_ID], ['x'])).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.addTags([haus.id, full.id], ['x'])).rejects.toThrow();
      await repository.addTags([haus.id, baum.id], ['home', 'new']);

      await expect(repository.get(haus.id)).resolves.toMatchObject({ tags: ['Home', 'new'] });
      await expect(repository.get(baum.id)).resolves.toMatchObject({ tags: ['home', 'new'] });

      await expect(repository.removeMany([haus.id, MISSING_ID])).rejects.toThrow(WordNotFoundError);
      await repository.removeMany([haus.id, baum.id]);
      expect((await repository.list({})).words.map((word) => word.text)).toEqual(['voll']);
    });

    it('matches saved texts in one language, ignoring case', async () => {
      const repository = create();
      const haus = await repository.create(newWord('Haus'));
      await repository.create(newWord('Baum', { language: 'nl' }));
      const unknown = Array.from({ length: 120 }, (_, index) => `x${String(index)}`);

      await expect(repository.match('de', [...unknown, 'HAUS', 'Baum'])).resolves.toEqual(
        new Map([['HAUS', haus.id]]),
      );
      await expect(repository.match('de', [])).resolves.toEqual(new Map());
    });

    it('summarizes the dictionary by language and tag', async () => {
      const repository = create();
      await expect(repository.overview()).resolves.toEqual({
        languages: [],
        tags: [],
        difficult: 0,
      });
      await repository.create(newWord('maison', { language: 'fr', tags: ['home'] }));
      const haus = await repository.create(newWord('Haus', { tags: ['b1', 'home'] }));
      await repository.create(newWord('Baum'));
      await repository.review(haus.id, 'again', 'flashcard');
      await repository.review(haus.id, 'again', 'flashcard');

      const counts = { due: 0, mature: 0 };
      await expect(repository.overview()).resolves.toEqual({
        languages: [
          { language: 'de', total: 2, new: 1, learning: 1, dueNextDay: 1, ...counts },
          { language: 'fr', total: 1, new: 1, learning: 0, dueNextDay: 0, ...counts },
        ],
        tags: [
          { tag: 'home', count: 2 },
          { tag: 'b1', count: 1 },
        ],
        difficult: 1,
      });
    });

    it('throws WordNotFoundError for a missing word', async () => {
      const repository = create();

      await expect(repository.get(MISSING_ID)).rejects.toThrow(WordNotFoundError);
      await expect(repository.update(MISSING_ID, { translation: 'x' })).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.remove(MISSING_ID)).rejects.toThrow(WordNotFoundError);
      await expect(repository.review(MISSING_ID, 'good', 'cloze')).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.undoReview(MISSING_ID, MISSING_ID)).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.history(MISSING_ID)).rejects.toThrow(WordNotFoundError);
    });
  });
}
