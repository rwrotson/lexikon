import { describe, expect, it } from 'vitest';

import type { WordRepository } from './model/repository';
import {
  type DictionaryEntry,
  DuplicateWordError,
  type Grade,
  type NewWord,
  type ReviewRecord,
  type Word,
  WORD_PAGE_SIZE,
  WordNotFoundError,
  type WordStatus,
} from './model/word';

const DAY_MS = 86_400_000;
const QUEUE_LIMIT = 20;
const NEW_LIMIT = 10;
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
    ...fields,
  };
}

interface StoredWord {
  word: Word;
  interval: number;
  ease: number;
  repetitions: number;
  history: ReviewRecord[];
}

/** In-memory `WordRepository` for tests; starts with `seed`, newest first. */
export function createFakeWordRepository(seed: readonly Word[] = []): WordRepository {
  let words: StoredWord[] = seed.map((word) => ({
    word,
    interval: word.status === 'new' ? 0 : 1,
    ease: 2.5,
    repetitions: word.status === 'new' ? 0 : 1,
    history: [],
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
        const q = filter.q?.toLowerCase();
        const matching = words
          .map(({ word }) => word)
          .filter(
            (word) =>
              (q === undefined ||
                word.text.toLowerCase().includes(q) ||
                word.translation.toLowerCase().includes(q)) &&
              (filter.language === undefined || word.language === filter.language) &&
              (filter.status === undefined || word.status === filter.status),
          );
        const start =
          cursor === undefined ? 0 : matching.findIndex((word) => word.id === cursor) + 1;
        const page = matching.slice(start, start + WORD_PAGE_SIZE);
        const last = page.at(-1);
        const hasMore = start + WORD_PAGE_SIZE < matching.length;
        return { words: page, nextCursor: hasMore && last !== undefined ? last.id : undefined };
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
        words = [{ word, interval: 0, ease: 2.5, repetitions: 0, history: [] }, ...words];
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
    queue: (language) =>
      run(() => {
        const now = Date.now();
        const inLanguage = words.filter(
          ({ word }) => language === undefined || word.language === language,
        );
        const due = inLanguage
          .filter((stored) => stored.interval > 0 && Date.parse(stored.word.dueAt) <= now)
          .sort((a, b) => Date.parse(a.word.dueAt) - Date.parse(b.word.dueAt));
        const fresh = inLanguage.filter((stored) => stored.interval === 0).reverse();
        const session = [...due, ...fresh.slice(0, NEW_LIMIT)].slice(0, QUEUE_LIMIT);
        return { words: session.map(({ word }) => word), due: due.length, new: fresh.length };
      }),
    review: (id, grade) =>
      run(() => {
        const stored = find(id);
        const score = SCORES[grade];
        if (score >= 3) {
          stored.repetitions += 1;
          stored.interval =
            stored.repetitions === 1
              ? 1
              : stored.repetitions === 2
                ? 6
                : Math.round(stored.interval * stored.ease);
        } else {
          stored.repetitions = 0;
          stored.interval = 1;
        }
        stored.ease = Math.max(1.3, stored.ease + 0.1 - (5 - score) * (0.08 + (5 - score) * 0.02));
        const now = Date.now();
        const status: WordStatus = stored.interval >= 21 ? 'mature' : 'learning';
        stored.word = {
          ...stored.word,
          status,
          dueAt: timestamp(now + stored.interval * DAY_MS),
          updatedAt: timestamp(now),
        };
        stored.history = [
          { id: newId(), reviewedAt: timestamp(now), exerciseType: 'flashcard', score },
          ...stored.history,
        ];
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
      await repository.review(baum.id, 'good');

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

      const queue = await repository.queue('de');
      expect(queue).toMatchObject({ due: 0, new: 2 });
      expect(queue.words.map((word) => word.id)).toEqual([first.id, second.id]);

      const reviewed = await repository.review(first.id, 'good');

      expect(reviewed.status).toBe('learning');
      expect(Date.parse(reviewed.dueAt)).toBeGreaterThan(Date.now());
      const after = await repository.queue();
      expect(after).toMatchObject({ due: 0, new: 2 });
      expect(after.words.map((word) => word.id)).not.toContain(first.id);
    });

    it('records the review history, newest first', async () => {
      const repository = create();
      const word = await repository.create(newWord('Haus'));
      await repository.review(word.id, 'again');
      await repository.review(word.id, 'easy');

      const history = await repository.history(word.id);

      expect(history.map((review) => [review.exerciseType, review.score])).toEqual([
        ['flashcard', 5],
        ['flashcard', 1],
      ]);
    });

    it('throws WordNotFoundError for a missing word', async () => {
      const repository = create();

      await expect(repository.get(MISSING_ID)).rejects.toThrow(WordNotFoundError);
      await expect(repository.update(MISSING_ID, { translation: 'x' })).rejects.toThrow(
        WordNotFoundError,
      );
      await expect(repository.remove(MISSING_ID)).rejects.toThrow(WordNotFoundError);
      await expect(repository.review(MISSING_ID, 'good')).rejects.toThrow(WordNotFoundError);
      await expect(repository.history(MISSING_ID)).rejects.toThrow(WordNotFoundError);
    });
  });
}
