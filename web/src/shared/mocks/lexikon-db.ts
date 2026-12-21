import type {
  CreateWord,
  QueueResponse,
  ReviewResponse,
  UpdatePreferences,
  UpdateWord,
  UserResponse,
  WordResponse,
  WordStatus,
} from '@/shared/api';

import { MOCK_CREDENTIALS } from './credentials';
import { hausEntry } from './dictionary';

const DAY_MS = 86_400_000;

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
  interval: number;
  ease: number;
  repetitions: number;
  reviews: ReviewResponse[];
}

/** Seed word with its schedule; `dueInDays` is negative for overdue words. */
export interface SeedWord {
  readonly word: Omit<
    WordResponse,
    | 'created_at'
    | 'updated_at'
    | 'due_at'
    | 'status'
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
    filter: { q?: string; language?: string; status?: WordStatus },
    limit: number,
    cursor?: string,
  ): { words: WordResponse[]; nextCursor: string | undefined };
  find(id: string): WordResponse | undefined;
  insert(word: CreateWord): WordResponse | 'duplicate';
  update(id: string, changes: UpdateWord): WriteResult;
  remove(id: string): boolean;
  queue(language: string | undefined, limit: number, newLimit: number): QueueResponse;
  review(id: string, grade: number, exerciseType: string): WordResponse | undefined;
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
          due_at: timestamp(now + dueInDays * DAY_MS),
          status: statusOf(interval),
        },
        interval,
        ease: 2.5,
        repetitions: interval === 0 ? 0 : 1,
        reviews: [],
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
      const start = cursor === undefined ? 0 : matching.findIndex((word) => word.id === cursor) + 1;
      const page = matching.slice(start, start + limit);
      const hasMore = start + limit < matching.length;
      return { words: page, nextCursor: hasMore ? page.at(-1)?.id : undefined };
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
        due_at: now,
        status: 'new',
      };
      words = [{ word, interval: 0, ease: 2.5, repetitions: 0, reviews: [] }, ...words];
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
    queue: (language, limit, newLimit) => {
      const now = Date.now();
      const inLanguage = words.filter(
        ({ word }) => language === undefined || word.language === language,
      );
      const due = inLanguage
        .filter((stored) => stored.interval > 0 && Date.parse(stored.word.due_at) <= now)
        .sort((a, b) => Date.parse(a.word.due_at) - Date.parse(b.word.due_at));
      const fresh = inLanguage.filter((stored) => stored.interval === 0).reverse();
      const session = [...due, ...fresh.slice(0, newLimit)].slice(0, limit);
      return { words: session.map(({ word }) => word), due: due.length, new: fresh.length };
    },
    review: (id, grade, exerciseType) => {
      const stored = find(id);
      if (stored === undefined) {
        return undefined;
      }
      // SM-2, as in backend/src/app/services/reviews.py.
      if (grade >= 3) {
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
      stored.ease = Math.max(1.3, stored.ease + 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
      const now = Date.now();
      stored.word = {
        ...stored.word,
        status: statusOf(stored.interval),
        due_at: timestamp(now + stored.interval * DAY_MS),
        updated_at: timestamp(now),
      };
      stored.reviews = [
        {
          id: crypto.randomUUID(),
          reviewed_at: timestamp(now),
          exercise_type: exerciseType,
          grade,
        },
        ...stored.reviews,
      ];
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
