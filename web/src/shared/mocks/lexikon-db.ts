import type {
  CreateWord,
  OverviewResponse,
  QueueResponse,
  ReviewResponse,
  UpdatePreferences,
  UpdateWord,
  UserResponse,
  WordMatch,
  WordResponse,
  WordSort,
  WordStatus,
} from '@/shared/api';

import { MOCK_CREDENTIALS } from './credentials';
import { hausEntry } from './dictionary';
import {
  isDifficult,
  mergeTags,
  nextIntervals,
  nextSchedule,
  type ReviewSchedule,
  scheduleFor,
} from './review-schedule';

const DAY_MS = 86_400_000;
const MAX_TAGS = 20;

/** User signed in with `MOCK_CREDENTIALS`. */
export const mockUser: UserResponse = {
  id: '6f1c2a4e-0000-4000-8000-000000000001',
  email: MOCK_CREDENTIALS.email,
  native_language: 'ru',
  created_at: '2026-01-01T00:00:00Z',
  preferences: {
    show_dictionary_sources: true,
    theme: 'system',
    default_word_language: null,
    show_review_context_before_answer: true,
  },
};

/** Whole-second UTC timestamp, as the backend sends it. */
const timestamp = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

interface StoredWord {
  word: WordResponse;
  schedule: ReviewSchedule;
  reviews: ReviewResponse[];
  /** State before each review in `reviews`. */
  previous: { word: WordResponse; schedule: ReviewSchedule }[];
}

/** Seed word with its schedule; `dueInDays` is negative for overdue words. */
export interface SeedWord {
  readonly word: Omit<
    WordResponse,
    | 'created_at'
    | 'updated_at'
    | 'due_at'
    | 'status'
    | 'interval_days'
    | 'next_intervals'
    | 'entry_edited'
    | 'notes'
    | 'tags'
    | 'own_examples'
  > &
    Partial<Pick<WordResponse, 'entry_edited' | 'notes' | 'tags' | 'own_examples'>>;
  /** Days since the last review interval was set; 0 marks a never-reviewed word. */
  readonly interval: number;
  readonly dueInDays: number;
}

/** Filters and order of the word list. */
export interface ListFilter {
  readonly q?: string;
  readonly language?: string;
  readonly status?: WordStatus;
  readonly tag?: string;
  readonly difficult?: boolean;
  readonly id?: readonly string[];
  readonly sort?: WordSort;
}

/** Result of a write that may conflict with an existing word or miss its target. */
export type WriteResult = WordResponse | 'not-found' | 'duplicate';

/** Optional fields of a created word; omitted ones become `null` or empty. */
function optionalFields(input: CreateWord) {
  return {
    context: input.context ?? null,
    source_app: input.source_app ?? null,
    source_url: input.source_url ?? null,
    entry: input.entry ?? null,
    notes: input.notes ?? null,
    tags: input.tags ?? [],
    own_examples: input.own_examples ?? [],
  };
}

/** In-memory backend state behind the mock handlers. */
export interface LexikonDb {
  readonly signedIn: boolean;
  logIn(email: string, password: string): UserResponse | undefined;
  currentUser(): UserResponse | undefined;
  updatePreferences(changes: UpdatePreferences): UserResponse;
  logOut(): void;
  list(
    filter: ListFilter,
    limit: number,
    cursor?: string,
  ): { words: WordResponse[]; nextCursor: string | undefined } | 'wrong-cursor';
  find(id: string): WordResponse | undefined;
  insert(word: CreateWord): WordResponse | 'duplicate';
  update(id: string, changes: UpdateWord): WriteResult;
  remove(id: string): boolean;
  addTags(ids: readonly string[], tags: readonly string[]): 'ok' | 'not-found' | 'too-many-tags';
  removeMany(ids: readonly string[]): boolean;
  match(language: string, texts: readonly string[]): WordMatch[];
  overview(): OverviewResponse;
  queue(language: string | undefined, limit: number, newLimit: number): QueueResponse;
  review(
    id: string,
    grade: number,
    exerciseType: string,
  ): { word: WordResponse; reviewId: string } | undefined;
  undoReview(id: string, reviewId: string): WordResponse | 'not-found' | 'conflict';
  history(id: string): ReviewResponse[] | undefined;
  /** Restores the seed; `signedIn` defaults to true so tests start authenticated. */
  reset(options?: { seed?: readonly SeedWord[]; signedIn?: boolean }): void;
}

/** Applies a PATCH body: omitted fields keep their value, `null` clears optional ones. */
const applyChanges = (word: WordResponse, changes: UpdateWord): WordResponse => {
  const kept = <K extends keyof UpdateWord & keyof WordResponse>(key: K): WordResponse[K] =>
    changes[key] === undefined ? word[key] : (changes[key] as WordResponse[K]);
  return {
    ...word,
    text: changes.text ?? word.text,
    translation: changes.translation ?? word.translation,
    context: kept('context'),
    source_url: kept('source_url'),
    entry: kept('entry'),
    entry_edited: changes.entry_edited ?? word.entry_edited,
    notes: kept('notes'),
    tags: changes.tags ?? word.tags,
    own_examples: changes.own_examples ?? word.own_examples,
    updated_at: timestamp(Date.now()),
  };
};

const statusOf = (interval: number): WordStatus =>
  interval === 0 ? 'new' : interval >= 21 ? 'mature' : 'learning';

/** Fields of a word that follow from its schedule. */
const scheduleFields = (schedule: ReviewSchedule, dueAt: string) => ({
  due_at: dueAt,
  status: statusOf(schedule.interval),
  interval_days: schedule.interval,
  next_intervals: nextIntervals(schedule),
});

const COMPARE: Record<WordSort, (a: StoredWord, b: StoredWord) => number> = {
  created: () => 0,
  text: (a, b) => a.word.text.localeCompare(b.word.text),
  due: (a, b) => Date.parse(a.word.due_at) - Date.parse(b.word.due_at),
  difficulty: (a, b) => a.schedule.ease - b.schedule.ease,
};

const matchesFields = (word: WordResponse, { q = '', language, status }: ListFilter): boolean =>
  [word.text, word.translation].some((text) => text.toLowerCase().includes(q.toLowerCase())) &&
  (language === undefined || word.language === language) &&
  (status === undefined || word.status === status);

const matches = ({ word, reviews }: StoredWord, filter: ListFilter): boolean =>
  matchesFields(word, filter) &&
  (filter.tag === undefined || mergeTags(word.tags, [filter.tag]).length === word.tags.length) &&
  (filter.difficult !== true || isDifficult(reviews.map(({ grade }) => grade))) &&
  (!filter.id?.length || filter.id.includes(word.id));

const isDue = ({ word, schedule }: StoredWord, at: number): boolean =>
  schedule.interval > 0 && Date.parse(word.due_at) <= at;

const countBy = <T>(items: readonly T[], test: (item: T) => boolean): number =>
  items.filter(test).length;

function languageOverview(language: string, words: readonly StoredWord[], now: number) {
  const own = words.filter(({ word }) => word.language === language);
  const due = countBy(own, (stored) => isDue(stored, now));
  return {
    language,
    total: own.length,
    due,
    new: countBy(own, ({ word }) => word.status === 'new'),
    learning: countBy(own, ({ word }) => word.status === 'learning'),
    mature: countBy(own, ({ word }) => word.status === 'mature'),
    due_next_day: countBy(own, (stored) => isDue(stored, now + DAY_MS)) - due,
  };
}

/** Demo dictionary: overdue and new words in German, French, and English. */
export const seedWords: readonly SeedWord[] = [
  {
    word: {
      id: '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001',
      text: 'Haus',
      language: 'de',
      translation: 'дом',
      context: 'Das Haus am Ende der Straße steht seit Jahren leer.',
      source_app: 'Safari',
      source_url: 'https://de.wikipedia.org/wiki/Haus',
      entry: { ...hausEntry, related: [] },
    },
    interval: 6,
    dueInDays: -1,
  },
  {
    word: {
      id: '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0002',
      text: 'verschlafen',
      language: 'de',
      translation: 'проспать',
      context: 'Ich habe heute Morgen verschlafen.',
      source_app: 'Books',
      source_url: null,
      entry: null,
    },
    interval: 1,
    dueInDays: 0,
  },
  {
    word: {
      id: '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0003',
      text: 'flâner',
      language: 'fr',
      translation: 'бродить, прогуливаться',
      context: 'Il aime flâner le long de la Seine.',
      source_app: 'Google Chrome',
      source_url: 'https://fr.wikipedia.org/wiki/Flâneur',
      entry: null,
    },
    interval: 0,
    dueInDays: 0,
  },
  {
    word: {
      id: '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0004',
      text: 'serendipity',
      language: 'en',
      translation: 'счастливая случайность',
      context: 'Finding that café was pure serendipity.',
      source_app: null,
      source_url: null,
      entry: null,
    },
    interval: 0,
    dueInDays: 0,
  },
  {
    word: {
      id: '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0005',
      text: 'Fernweh',
      language: 'de',
      translation: 'тоска по дальним странам',
      context: null,
      source_app: null,
      source_url: null,
      entry: null,
    },
    interval: 30,
    dueInDays: 12,
  },
];

/** Creates storage that starts with `seed`, newest first; `onSessionChange` sees log-ins and log-outs. */
export function createLexikonDb(
  seed: readonly SeedWord[] = seedWords,
  onSessionChange?: (signedIn: boolean) => void,
  preferencesPersistence?: {
    readonly initial: UserResponse['preferences'];
    readonly onChange: (preferences: UserResponse['preferences']) => void;
  },
): LexikonDb {
  let words: StoredWord[] = [];
  let signedIn = true;
  let profile = {
    ...mockUser,
    preferences: preferencesPersistence?.initial ?? mockUser.preferences,
  };

  const load = (next: readonly SeedWord[]): void => {
    const now = Date.now();
    words = next.map(({ word, interval, dueInDays }, index) => {
      // Older seed entries were captured earlier, so the list stays newest first.
      const created = timestamp(now - (index + 1) * DAY_MS);
      return {
        word: {
          entry_edited: false,
          notes: null,
          tags: [],
          own_examples: [],
          ...word,
          created_at: created,
          updated_at: created,
          ...scheduleFields(scheduleFor(interval), timestamp(now + dueInDays * DAY_MS)),
        },
        schedule: scheduleFor(interval),
        reviews: [],
        previous: [],
      };
    });
  };
  load(seed);

  const find = (id: string) => words.find((stored) => stored.word.id === id);
  const isDuplicate = (text: string, language: string, exceptId?: string) =>
    words.some(
      ({ word }) =>
        word.id !== exceptId &&
        word.language === language &&
        word.text.toLowerCase() === text.toLowerCase(),
    );

  return {
    get signedIn() {
      return signedIn;
    },
    logIn: (email, password) => {
      if (email !== MOCK_CREDENTIALS.email || password !== MOCK_CREDENTIALS.password) {
        return undefined;
      }
      signedIn = true;
      onSessionChange?.(true);
      return profile;
    },
    currentUser: () => (signedIn ? profile : undefined),
    updatePreferences: (changes) => {
      const current = profile.preferences;
      profile = {
        ...profile,
        preferences: {
          show_dictionary_sources:
            changes.show_dictionary_sources ?? current.show_dictionary_sources,
          theme: changes.theme ?? current.theme,
          default_word_language:
            changes.default_word_language === undefined
              ? current.default_word_language
              : changes.default_word_language,
          show_review_context_before_answer:
            changes.show_review_context_before_answer ?? current.show_review_context_before_answer,
        },
      };
      preferencesPersistence?.onChange(profile.preferences);
      return profile;
    },
    logOut: () => {
      signedIn = false;
      onSessionChange?.(false);
    },
    list: (filter, limit, cursor) => {
      const sort = filter.sort ?? 'created';
      // Like the backend, only cursors of other sorts name their order.
      const prefix = sort === 'created' ? '' : `${sort}:`;
      if (cursor !== undefined && cursor.slice(0, cursor.lastIndexOf(':') + 1) !== prefix) {
        return 'wrong-cursor';
      }
      const matching = words
        .filter((stored) => matches(stored, filter))
        .sort(COMPARE[sort])
        .map(({ word }) => word);
      const start = matching.findIndex(({ id }) => `${prefix}${id}` === cursor) + 1;
      const page = matching.slice(start, start + limit);
      const last = page.at(-1);
      const hasMore = start + limit < matching.length;
      return {
        words: page,
        nextCursor: hasMore && last !== undefined ? `${prefix}${last.id}` : undefined,
      };
    },
    find: (id) => find(id)?.word,
    insert: (input) => {
      if (isDuplicate(input.text, input.language)) {
        return 'duplicate';
      }
      const now = timestamp(Date.now());
      const word: WordResponse = {
        id: crypto.randomUUID(),
        text: input.text,
        language: input.language,
        translation: input.translation,
        ...optionalFields(input),
        entry_edited: false,
        created_at: now,
        updated_at: now,
        ...scheduleFields(scheduleFor(0), now),
      };
      words = [{ word, schedule: scheduleFor(0), reviews: [], previous: [] }, ...words];
      return word;
    },
    update: (id, changes) => {
      const stored = find(id);
      if (stored === undefined) {
        return 'not-found';
      }
      if (typeof changes.text === 'string' && isDuplicate(changes.text, stored.word.language, id)) {
        return 'duplicate';
      }
      stored.word = applyChanges(stored.word, changes);
      return stored.word;
    },
    remove: (id) => {
      const before = words.length;
      words = words.filter(({ word }) => word.id !== id);
      return words.length < before;
    },
    addTags: (ids, tags) => {
      const merged = words
        .filter(({ word }) => ids.includes(word.id))
        .map((stored) => ({ stored, tags: mergeTags(stored.word.tags, tags) }));
      if (merged.length < new Set(ids).size) {
        return 'not-found';
      }
      if (merged.some((item) => item.tags.length > MAX_TAGS)) {
        return 'too-many-tags';
      }
      for (const item of merged) {
        item.stored.word = applyChanges(item.stored.word, { tags: item.tags });
      }
      return 'ok';
    },
    removeMany: (ids) => {
      if (!ids.every(find)) {
        return false;
      }
      words = words.filter(({ word }) => !ids.includes(word.id));
      return true;
    },
    match: (language, texts) =>
      texts.flatMap((text) => {
        const saved = words.find(
          ({ word }) =>
            word.language === language && word.text.toLowerCase() === text.toLowerCase(),
        );
        return saved === undefined ? [] : [{ text, id: saved.word.id }];
      }),
    overview: () => {
      const now = Date.now();
      const languages = new Set(words.map(({ word }) => word.language));
      const tags = mergeTags(
        [],
        words.flatMap(({ word }) => word.tags),
      );
      return {
        languages: [...languages]
          .map((language) => languageOverview(language, words, now))
          .sort((a, b) => b.total - a.total),
        tags: tags
          .map((tag) => ({ tag, count: countBy(words, (stored) => matches(stored, { tag })) }))
          .sort((a, b) => b.count - a.count),
        difficult: countBy(words, (stored) => matches(stored, { difficult: true })),
      };
    },
    queue: (language, limit, newLimit) => {
      const now = Date.now();
      const inLanguage = words.filter(
        ({ word }) => language === undefined || word.language === language,
      );
      const due = inLanguage
        .filter((stored) => isDue(stored, now))
        .sort((a, b) => Date.parse(a.word.due_at) - Date.parse(b.word.due_at));
      const fresh = inLanguage.filter((stored) => stored.schedule.interval === 0).reverse();
      const session = [...due, ...fresh.slice(0, newLimit)].slice(0, limit);
      return { words: session.map(({ word }) => word), due: due.length, new: fresh.length };
    },
    review: (id, grade, exerciseType) => {
      const stored = find(id);
      if (stored === undefined) {
        return undefined;
      }
      const now = Date.now();
      const schedule = nextSchedule(stored.schedule, grade);
      stored.previous = [{ word: stored.word, schedule: stored.schedule }, ...stored.previous];
      stored.schedule = schedule;
      stored.word = {
        ...stored.word,
        ...scheduleFields(schedule, timestamp(now + schedule.interval * DAY_MS)),
      };
      const reviewId = crypto.randomUUID();
      stored.reviews = [
        {
          id: reviewId,
          reviewed_at: timestamp(now),
          exercise_type: exerciseType,
          grade,
          interval_days: schedule.interval,
        },
        ...stored.reviews,
      ];
      return { word: stored.word, reviewId };
    },
    undoReview: (id, reviewId) => {
      const stored = find(id);
      if (!stored?.reviews.some((review) => review.id === reviewId)) {
        return 'not-found';
      }
      const [previous, ...earlier] = stored.previous;
      if (stored.reviews[0]?.id !== reviewId || previous === undefined) {
        return 'conflict';
      }
      stored.word = {
        ...stored.word,
        ...scheduleFields(previous.schedule, previous.word.due_at),
      };
      stored.schedule = previous.schedule;
      stored.previous = earlier;
      stored.reviews = stored.reviews.slice(1);
      return stored.word;
    },
    history: (id) => find(id)?.reviews.map((review) => ({ ...review })),
    reset: ({ seed: next = seed, signedIn: nextSignedIn = true } = {}) => {
      load(next);
      profile = {
        ...mockUser,
        preferences: preferencesPersistence?.initial ?? mockUser.preferences,
      };
      signedIn = nextSignedIn;
    },
  };
}
