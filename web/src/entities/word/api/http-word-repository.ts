import {
  type ApiClient,
  type DictionaryEntry as DictionaryEntryDto,
  isApiError,
  reviewsCreate,
  reviewsHistory,
  reviewsQueue,
  wordsCreate,
  wordsEdit,
  wordsListWords,
  wordsRead,
  wordsRemove,
  type WordResponse,
} from '@/shared/api';

import type { WordRepository } from '../model/repository';
import {
  type DictionaryEntry,
  DuplicateWordError,
  type Grade,
  type Word,
  WordNotFoundError,
  WORD_PAGE_SIZE,
} from '../model/word';

/** Response header with the cursor of the next list page. */
export const NEXT_CURSOR_HEADER = 'X-Next-Cursor';

/** SM-2 scores the backend expects for each flashcard button. */
export const GRADE_SCORES: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };

const EXERCISE_TYPE = 'flashcard';

const toEntry = (entry: DictionaryEntryDto): DictionaryEntry => ({
  headword: entry.headword,
  lemma: entry.lemma ?? null,
  formOf: entry.form_of ?? null,
  lexemes: entry.lexemes.map((lexeme) => ({
    partOfSpeech: lexeme.part_of_speech,
    senses: lexeme.senses.map((sense) => ({
      definition: sense.definition,
      examples: sense.examples ?? [],
    })),
  })),
  sourceUrl: entry.source_url ?? null,
  synonyms: entry.synonyms ?? [],
});

const toWord = (word: WordResponse): Word => ({
  id: word.id,
  text: word.text,
  language: word.language,
  translation: word.translation,
  context: word.context,
  sourceApp: word.source_app,
  sourceUrl: word.source_url,
  entry: word.entry === null ? null : toEntry(word.entry),
  createdAt: word.created_at,
  updatedAt: word.updated_at,
  dueAt: word.due_at,
  status: word.status,
});

async function mapErrors<T>(request: Promise<T>, id?: string, text?: string): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (id !== undefined && isApiError(error, 404)) {
      throw new WordNotFoundError(id);
    }
    if (text !== undefined && isApiError(error, 409)) {
      throw new DuplicateWordError(text);
    }
    throw error;
  }
}

/** Word repository backed by the `/api/v1/words` and `/api/v1/reviews` endpoints. */
export function createHttpWordRepository(client: ApiClient): WordRepository {
  return {
    list: async (filter, cursor) => {
      const { data, response } = await wordsListWords({
        client,
        query: {
          limit: WORD_PAGE_SIZE,
          ...(filter.q === undefined ? {} : { q: filter.q }),
          ...(filter.language === undefined ? {} : { language: filter.language }),
          ...(filter.status === undefined ? {} : { status: filter.status }),
          ...(cursor === undefined ? {} : { cursor }),
        },
        throwOnError: true,
      });
      return {
        words: data.map(toWord),
        nextCursor: response.headers.get(NEXT_CURSOR_HEADER) ?? undefined,
      };
    },
    get: async (id) => {
      const { data } = await mapErrors(
        wordsRead({ client, path: { word_id: id }, throwOnError: true }),
        id,
      );
      return toWord(data);
    },
    create: async (word) => {
      const { data } = await mapErrors(
        wordsCreate({
          client,
          body: {
            text: word.text,
            language: word.language,
            translation: word.translation,
            context: word.context,
            source_url: word.sourceUrl,
          },
          throwOnError: true,
        }),
        undefined,
        word.text,
      );
      return toWord(data);
    },
    update: async (id, changes) => {
      const { data } = await mapErrors(
        wordsEdit({
          client,
          path: { word_id: id },
          body: {
            ...(changes.text === undefined ? {} : { text: changes.text }),
            ...(changes.translation === undefined ? {} : { translation: changes.translation }),
            ...(changes.context === undefined ? {} : { context: changes.context }),
            ...(changes.sourceUrl === undefined ? {} : { source_url: changes.sourceUrl }),
          },
          throwOnError: true,
        }),
        id,
        changes.text,
      );
      return toWord(data);
    },
    remove: async (id) => {
      await mapErrors(wordsRemove({ client, path: { word_id: id }, throwOnError: true }), id);
    },
    queue: async (language) => {
      const { data } = await reviewsQueue({
        client,
        query: language === undefined ? {} : { language },
        throwOnError: true,
      });
      return { words: data.words.map(toWord), due: data.due, new: data.new };
    },
    review: async (id, grade) => {
      const { data } = await mapErrors(
        reviewsCreate({
          client,
          path: { word_id: id },
          body: { exercise_type: EXERCISE_TYPE, grade: GRADE_SCORES[grade] },
          throwOnError: true,
        }),
        id,
      );
      return toWord(data);
    },
    history: async (id) => {
      const { data } = await mapErrors(
        reviewsHistory({ client, path: { word_id: id }, throwOnError: true }),
        id,
      );
      return data.map((review) => ({
        id: review.id,
        reviewedAt: review.reviewed_at,
        exerciseType: review.exercise_type,
        score: review.grade,
      }));
    },
  };
}
