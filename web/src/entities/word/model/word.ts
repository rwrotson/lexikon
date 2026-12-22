/** Field limits enforced by the API. */
export const WORD_LIMITS = {
  text: 200,
  translation: 500,
  context: 2000,
  sourceUrl: 2048,
  query: 200,
  /** Words selected by `WordFilter.ids`. */
  filterIds: 50,
  /** Words changed by one bulk operation. */
  bulk: 100,
} as const;

/** Words per list page. */
export const WORD_PAGE_SIZE = 20;

/** Language tags the API accepts, such as `en` or `pt-BR`. */
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** Learning stages: `new` before the first review, `mature` once the interval reaches 21 days. */
export const WORD_STATUSES = ['new', 'learning', 'mature'] as const;

/** Learning stage of a word. */
export type WordStatus = (typeof WORD_STATUSES)[number];

/** List orders: newest first, alphabetical, soonest review first, lowest ease first. */
export const WORD_SORTS = ['created', 'text', 'due', 'difficulty'] as const;

/** Order of the word list. */
export type WordSort = (typeof WORD_SORTS)[number];

/** A sentence using a word, with its translation and origin when known. */
export interface Example {
  readonly text: string;
  readonly translation: string | null;
  readonly source: string | null;
}

/** One meaning of a lexeme with usage examples. */
export interface Sense {
  readonly definition: string;
  readonly examples: readonly string[];
  /** Usage notes such as "colloquial" or "archaic". */
  readonly labels: readonly string[];
  readonly synonyms: readonly string[];
  readonly antonyms: readonly string[];
  readonly translatedExamples: readonly Example[];
}

/** Senses of one part of speech. */
export interface Lexeme {
  readonly partOfSpeech: string;
  readonly senses: readonly Sense[];
}

/** How a word is pronounced, with an optional recording. */
export interface Pronunciation {
  readonly ipa: string | null;
  readonly region: string | null;
  readonly audioUrl: string | null;
}

/** An inflected form with its grammatical tags. */
export interface GrammarForm {
  readonly form: string;
  readonly tags: readonly string[];
}

/** Gender and inflected forms of a word. */
export interface Grammar {
  readonly gender: string | null;
  readonly forms: readonly GrammarForm[];
}

/** How common a word is: a band from `very_common` to `rare` and a Zipf score. */
export interface Frequency {
  readonly source: string;
  readonly band: string | null;
  readonly zipf: number | null;
}

/** Origin of dictionary data, with the license that requires attribution. */
export interface EntrySource {
  readonly name: string;
  readonly url: string | null;
  readonly license: string | null;
}

/** Dictionary entry saved with the word when it was captured. */
export interface DictionaryEntry {
  readonly headword: string;
  readonly lemma: string | null;
  /** Inflection described by the entry, such as "plural of Haus". */
  readonly formOf: string | null;
  readonly lexemes: readonly Lexeme[];
  /** Meanings in the word's own language. */
  readonly monolingualLexemes: readonly Lexeme[];
  readonly sourceUrl: string | null;
  readonly synonyms: readonly string[];
  readonly antonyms: readonly string[];
  readonly derived: readonly string[];
  readonly related: readonly string[];
  readonly collocations: readonly string[];
  readonly pronunciations: readonly Pronunciation[];
  readonly etymology: string | null;
  readonly grammar: Grammar | null;
  readonly examples: readonly Example[];
  readonly frequency: Frequency | null;
  readonly sources: readonly EntrySource[];
}

/** A saved foreign word with its translation and review schedule. */
export interface Word {
  readonly id: string;
  readonly text: string;
  readonly language: string;
  readonly translation: string;
  /** Sentence the word was found in. */
  readonly context: string | null;
  readonly sourceApp: string | null;
  readonly sourceUrl: string | null;
  readonly entry: DictionaryEntry | null;
  /** The entry was edited by hand, so refreshing from the dictionary must keep it. */
  readonly entryEdited: boolean;
  /** Own notes, such as a mnemonic. */
  readonly notes: string | null;
  readonly tags: readonly string[];
  readonly ownExamples: readonly string[];
  /** ISO 8601 timestamps. */
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly dueAt: string;
  readonly status: WordStatus;
  /** Current review interval; 0 before the first review. */
  readonly intervalDays: number;
  /** Days until the next review for each possible answer. */
  readonly nextIntervals: Readonly<Record<Grade, number>>;
}

/** Inputs for a translation suggestion. */
export interface TranslationRequest {
  readonly text: string;
  readonly sourceLanguage: string;
  readonly targetLanguage: string;
  readonly context: string | null;
}

/** Fields of a new word. */
export interface NewWord {
  readonly text: string;
  readonly language: string;
  readonly translation: string;
  readonly context: string | null;
  readonly sourceUrl: string | null;
  readonly entry?: DictionaryEntry | null;
  readonly notes?: string | null;
  readonly tags?: readonly string[];
  readonly ownExamples?: readonly string[];
}

/** Fields to change; `null` clears an optional field and omitted fields keep their value. */
export interface WordChanges {
  readonly text?: string;
  readonly translation?: string;
  readonly context?: string | null;
  readonly sourceUrl?: string | null;
  readonly notes?: string | null;
  readonly tags?: readonly string[];
  readonly ownExamples?: readonly string[];
}

/** List filters; all of them combine. */
export interface WordFilter {
  /** Case-insensitive substring of the text or the translation. */
  readonly q?: string | undefined;
  readonly language?: string | undefined;
  readonly status?: WordStatus | undefined;
  /** One tag, ignoring case. */
  readonly tag?: string | undefined;
  /** Only words forgotten at least twice in their last six reviews. */
  readonly difficult?: boolean | undefined;
  /** Only these words, up to `WORD_LIMITS.filterIds`; an empty list does not filter. */
  readonly ids?: readonly string[] | undefined;
  /** Defaults to `created`; a page cursor works only with the order it came from. */
  readonly sort?: WordSort | undefined;
}

/** One page of the word list. */
export interface WordPage {
  readonly words: readonly Word[];
  /** Pass to `list()` for the next page; missing on the last page. */
  readonly nextCursor: string | undefined;
}

/** Words to review now and the totals waiting. */
export interface ReviewQueue {
  /** Due words, most overdue first, then never-reviewed words, oldest first. */
  readonly words: readonly Word[];
  readonly due: number;
  readonly new: number;
}

/** Which words a review queue holds; the server's defaults apply to omitted fields. */
export interface QueueRequest {
  readonly language?: string | undefined;
  /** Session size, up to 100 words. */
  readonly limit?: number | undefined;
  /** Never-reviewed words at most. */
  readonly newLimit?: number | undefined;
}

/** Self-assessed recall of a flashcard. */
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;

/** Self-assessed recall of a flashcard. */
export type Grade = (typeof GRADES)[number];

/** Exercises an answer can come from. */
export const EXERCISES = ['flashcard', 'typing', 'cloze', 'listening'] as const;

/** Exercise an answer came from. */
export type Exercise = (typeof EXERCISES)[number];

/** What a session can be set to: one exercise, or a suitable one for each word. */
export const EXERCISE_CHOICES = [...EXERCISES, 'mixed'] as const;

/** Exercise setting of a session. */
export type ExerciseChoice = (typeof EXERCISE_CHOICES)[number];

/** A recorded answer: the rescheduled word and the review id that undoes it. */
export interface RecordedReview {
  readonly word: Word;
  readonly reviewId: string;
}

/** Word counts of one language. */
export interface LanguageOverview {
  readonly language: string;
  readonly total: number;
  /** Reviewed words due now. */
  readonly due: number;
  readonly new: number;
  readonly learning: number;
  readonly mature: number;
  /** Reviewed words becoming due within 24 hours, without those due now. */
  readonly dueNextDay: number;
}

/** Number of words with a tag, ignoring its case. */
export interface TagCount {
  readonly tag: string;
  readonly count: number;
}

/** Summary of the dictionary. */
export interface DictionaryOverview {
  /** Largest first. */
  readonly languages: readonly LanguageOverview[];
  /** Most used first. */
  readonly tags: readonly TagCount[];
  /** Number of words the `difficult` filter matches. */
  readonly difficult: number;
}

/** A graded answer in a word's review history. */
export interface ReviewRecord {
  readonly id: string;
  readonly reviewedAt: string;
  readonly exerciseType: string;
  /** SM-2 score from 0 to 5; below 3 counts as forgotten. */
  readonly score: number;
  /** Interval the answer assigned; `null` for reviews recorded before it was stored. */
  readonly intervalDays: number | null;
}

/** Raised when a word does not exist or belongs to another user. */
export class WordNotFoundError extends Error {
  override readonly name = 'WordNotFoundError';
  readonly wordId: string;

  constructor(wordId: string) {
    super(`Word ${wordId} not found`);
    this.wordId = wordId;
  }
}

/** Raised when a review is not the word's latest one or predates undo support. */
export class ReviewUndoError extends Error {
  override readonly name = 'ReviewUndoError';
  readonly reviewId: string;

  constructor(reviewId: string) {
    super('This answer can no longer be undone');
    this.reviewId = reviewId;
  }
}

/** Raised when the dictionary already has the word in that language. */
export class DuplicateWordError extends Error {
  override readonly name = 'DuplicateWordError';

  readonly text: string;

  constructor(text: string) {
    super(`“${text}” is already in your words`);
    this.text = text;
  }
}
