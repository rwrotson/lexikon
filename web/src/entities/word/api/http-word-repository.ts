import {
  type ApiClient,
  type DictionaryEntry as DictionaryEntryDto,
  type Example as ExampleDto,
  type Frequency as FrequencyDto,
  type Grammar,
  type Lexeme as LexemeDto,
  type Pronunciation as PronunciationDto,
  type Source as SourceDto,
  dictionaryLookup,
  isApiError,
  overviewRead,
  reviewsCreate,
  reviewsHistory,
  reviewsQueue,
  reviewsUndo,
  translationsSuggest,
  wordsAddTags,
  wordsCreate,
  wordsEdit,
  wordsRefreshDictionary,
  wordsListWords,
  wordsMatchTexts,
  wordsRead,
  wordsRemove,
  wordsRemoveMany,
  type WordResponse,
} from '@/shared/api';

import type { WordRepository } from '../model/repository';
import {
  type DictionaryEntry,
  DuplicateWordError,
  type EntrySource,
  type Example,
  type Grade,
  type Lexeme,
  type Pronunciation,
  ReviewUndoError,
  type Word,
  WORD_LIMITS,
  type WordFilter,
  WordNotFoundError,
  WORD_PAGE_SIZE,
} from '../model/word';

/** Response header with the cursor of the next list page. */
export const NEXT_CURSOR_HEADER = 'X-Next-Cursor';

/** Response header with the id of a recorded review. */
export const REVIEW_ID_HEADER = 'X-Review-Id';

/** Texts the API matches in one request. */
const MATCH_BATCH_SIZE = 100;

/** SM-2 scores the backend expects for each grade. */
export const GRADE_SCORES: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };

const toExample = (example: ExampleDto): Example => ({
  text: example.text,
  translation: example.translation ?? null,
  source: example.source ?? null,
});

const toLexeme = (lexeme: LexemeDto): Lexeme => ({
  partOfSpeech: lexeme.part_of_speech,
  senses: lexeme.senses.map((sense) => ({
    definition: sense.definition,
    examples: sense.examples ?? [],
    labels: sense.labels ?? [],
    synonyms: sense.synonyms ?? [],
    antonyms: sense.antonyms ?? [],
    translatedExamples: (sense.translated_examples ?? []).map(toExample),
  })),
});

const toGrammar = (grammar: Grammar): DictionaryEntry['grammar'] => ({
  gender: grammar.gender ?? null,
  forms: (grammar.forms ?? []).map((form) => ({ form: form.form, tags: form.tags ?? [] })),
});

const toPronunciation = (pronunciation: PronunciationDto): Pronunciation => ({
  ipa: pronunciation.ipa ?? null,
  region: pronunciation.region ?? null,
  audioUrl: pronunciation.audio_url ?? null,
});

const toFrequency = (frequency: FrequencyDto): DictionaryEntry['frequency'] => ({
  source: frequency.source,
  band: frequency.band ?? null,
  zipf: frequency.zipf ?? null,
});

const toSource = (source: SourceDto): EntrySource => ({
  name: source.name,
  url: source.url ?? null,
  license: source.license ?? null,
});

const toEntryDetails = (
  entry: DictionaryEntryDto,
): Pick<
  DictionaryEntry,
  'pronunciations' | 'etymology' | 'grammar' | 'examples' | 'frequency' | 'sources'
> => ({
  pronunciations: (entry.pronunciations ?? []).map(toPronunciation),
  etymology: entry.etymology ?? null,
  grammar: entry.grammar ? toGrammar(entry.grammar) : null,
  examples: (entry.examples ?? []).map(toExample),
  frequency: entry.frequency ? toFrequency(entry.frequency) : null,
  sources: (entry.sources ?? []).map(toSource),
});

const toRelations = (
  entry: DictionaryEntryDto,
): Pick<DictionaryEntry, 'synonyms' | 'antonyms' | 'derived' | 'related' | 'collocations'> => ({
  synonyms: entry.synonyms ?? [],
  antonyms: entry.antonyms ?? [],
  derived: entry.derived ?? [],
  related: entry.related ?? [],
  collocations: entry.collocations ?? [],
});

const toEntry = (entry: DictionaryEntryDto): DictionaryEntry => ({
  headword: entry.headword,
  lemma: entry.lemma ?? null,
  formOf: entry.form_of ?? null,
  sourceUrl: entry.source_url ?? null,
  lexemes: entry.lexemes.map(toLexeme),
  monolingualLexemes: (entry.monolingual_lexemes ?? []).map(toLexeme),
  ...toRelations(entry),
  ...toEntryDetails(entry),
});

const toExampleDto = (example: Example): ExampleDto => ({
  text: example.text,
  translation: example.translation,
  source: example.source,
});

const toLexemeDto = (lexeme: Lexeme): LexemeDto => ({
  part_of_speech: lexeme.partOfSpeech,
  senses: lexeme.senses.map((sense) => ({
    definition: sense.definition,
    examples: [...sense.examples],
    labels: [...sense.labels],
    synonyms: [...sense.synonyms],
    antonyms: [...sense.antonyms],
    translated_examples: sense.translatedExamples.map(toExampleDto),
  })),
});

const toEntryDto = (entry: DictionaryEntry): DictionaryEntryDto => ({
  headword: entry.headword,
  lemma: entry.lemma,
  form_of: entry.formOf,
  lexemes: entry.lexemes.map(toLexemeDto),
  monolingual_lexemes: entry.monolingualLexemes.map(toLexemeDto),
  source_url: entry.sourceUrl,
  synonyms: [...entry.synonyms],
  antonyms: [...entry.antonyms],
  derived: [...entry.derived],
  related: [...entry.related],
  collocations: [...entry.collocations],
  pronunciations: entry.pronunciations.map((pronunciation) => ({
    ipa: pronunciation.ipa,
    region: pronunciation.region,
    audio_url: pronunciation.audioUrl,
  })),
  etymology: entry.etymology,
  grammar: entry.grammar && {
    gender: entry.grammar.gender,
    forms: entry.grammar.forms.map((form) => ({ form: form.form, tags: [...form.tags] })),
  },
  examples: entry.examples.map(toExampleDto),
  frequency: entry.frequency && { ...entry.frequency },
  sources: entry.sources.map((source) => ({ ...source })),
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
  entryEdited: word.entry_edited,
  notes: word.notes,
  tags: word.tags,
  ownExamples: word.own_examples,
  createdAt: word.created_at,
  updatedAt: word.updated_at,
  dueAt: word.due_at,
  status: word.status,
  intervalDays: word.interval_days,
  nextIntervals: word.next_intervals,
});

/** Drops undefined values, which optional API fields do not accept. */
const defined = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };

/** Query of a list request; a list of ids fits one page. */
const toListQuery = ({ ids = [], ...filter }: WordFilter, cursor?: string) => ({
  ...defined({ ...filter, cursor }),
  ...(ids.length === 0
    ? { limit: WORD_PAGE_SIZE }
    : { limit: WORD_LIMITS.filterIds, id: [...ids] }),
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

/** Word repository backed by the Lexikon API. */
export function createHttpWordRepository(client: ApiClient): WordRepository {
  return {
    list: async (filter, cursor) => {
      const { data, response } = await wordsListWords({
        client,
        query: toListQuery(filter, cursor),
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
            entry: word.entry ? toEntryDto(word.entry) : null,
            notes: word.notes ?? null,
            tags: [...(word.tags ?? [])],
            own_examples: [...(word.ownExamples ?? [])],
          },
          throwOnError: true,
        }),
        undefined,
        word.text,
      );
      return toWord(data);
    },
    suggestTranslation: async ({ text, sourceLanguage, targetLanguage, context }, signal) => {
      const { data } = await translationsSuggest({
        client,
        body: { text, source_language: sourceLanguage, target_language: targetLanguage, context },
        ...(signal === undefined ? {} : { signal }),
        throwOnError: true,
      });
      return data.translation;
    },
    lookupEntry: async (text, language, signal, nativeLanguage) => {
      try {
        const { data } = await dictionaryLookup({
          client,
          body: {
            text,
            language,
            ...(nativeLanguage === undefined ? {} : { native_language: nativeLanguage }),
          },
          ...(signal === undefined ? {} : { signal }),
          throwOnError: true,
        });
        return toEntry(data);
      } catch (error) {
        if (isApiError(error, 404)) {
          return null;
        }
        throw error;
      }
    },
    refreshDictionary: async (id) => {
      const { data } = await wordsRefreshDictionary({
        client,
        path: { word_id: id },
        throwOnError: true,
      });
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
            ...(changes.notes === undefined ? {} : { notes: changes.notes }),
            ...(changes.tags === undefined ? {} : { tags: [...changes.tags] }),
            ...(changes.ownExamples === undefined
              ? {}
              : { own_examples: [...changes.ownExamples] }),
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
    addTags: async (ids, tags) => {
      await mapErrors(
        wordsAddTags({ client, body: { ids: [...ids], tags: [...tags] }, throwOnError: true }),
        ids.join(', '),
      );
    },
    removeMany: async (ids) => {
      await mapErrors(
        wordsRemoveMany({ client, body: { ids: [...ids] }, throwOnError: true }),
        ids.join(', '),
      );
    },
    match: async (language, texts) => {
      const batches = Array.from(
        { length: Math.ceil(texts.length / MATCH_BATCH_SIZE) },
        (_, index) => texts.slice(index * MATCH_BATCH_SIZE, (index + 1) * MATCH_BATCH_SIZE),
      );
      const responses = await Promise.all(
        batches.map((batch) =>
          wordsMatchTexts({ client, body: { language, texts: batch }, throwOnError: true }),
        ),
      );
      return new Map(responses.flatMap(({ data }) => data.map(({ text, id }) => [text, id])));
    },
    overview: async () => {
      const { data } = await overviewRead({ client, throwOnError: true });
      return {
        languages: data.languages.map(({ due_next_day: dueNextDay, ...counts }) => ({
          ...counts,
          dueNextDay,
        })),
        tags: data.tags,
        difficult: data.difficult,
      };
    },
    queue: async ({ language, limit, newLimit } = {}) => {
      const { data } = await reviewsQueue({
        client,
        query: defined({ language, limit, new_limit: newLimit }),
        throwOnError: true,
      });
      return { words: data.words.map(toWord), due: data.due, new: data.new };
    },
    review: async (id, grade, exercise) => {
      const { data, response } = await mapErrors(
        reviewsCreate({
          client,
          path: { word_id: id },
          body: { exercise_type: exercise, grade: GRADE_SCORES[grade] },
          throwOnError: true,
        }),
        id,
      );
      const reviewId = response.headers.get(REVIEW_ID_HEADER);
      if (reviewId === null) {
        throw new Error(`The response has no ${REVIEW_ID_HEADER} header`);
      }
      return { word: toWord(data), reviewId };
    },
    undoReview: async (id, reviewId) => {
      try {
        const { data } = await mapErrors(
          reviewsUndo({
            client,
            path: { word_id: id, review_id: reviewId },
            throwOnError: true,
          }),
          id,
        );
        return toWord(data);
      } catch (error) {
        throw isApiError(error, 409) ? new ReviewUndoError(reviewId) : error;
      }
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
        intervalDays: review.interval_days,
      }));
    },
  };
}
