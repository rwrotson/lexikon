/** Field limits enforced by the API. */
export const WORD_LIMITS = {
  text: 200,
  translation: 500,
  context: 2000,
  sourceUrl: 2048,
  query: 200,
} as const;

/** Words per list page. */
export const WORD_PAGE_SIZE = 20;

/** Language tags the API accepts, such as `en` or `pt-BR`. */
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** Learning stages: `new` before the first review, `mature` once the interval reaches 21 days. */
export const WORD_STATUSES = ['new', 'learning', 'mature'] as const;

/** Learning stage of a word. */
export type WordStatus = (typeof WORD_STATUSES)[number];

/** One meaning of a lexeme with usage examples. */
export interface Sense {
  readonly definition: string;
  readonly examples: readonly string[];
}

/** Senses of one part of speech. */
export interface Lexeme {
  readonly partOfSpeech: string;
  readonly senses: readonly Sense[];
}

/** Dictionary entry saved with the word when it was captured (English Wiktionary). */
export interface DictionaryEntry {
  readonly headword: string;
  readonly lemma: string | null;
  /** Inflection described by the entry, such as "plural of Haus". */
  readonly formOf: string | null;
  readonly lexemes: readonly Lexeme[];
  readonly sourceUrl: string | null;
  readonly synonyms: readonly string[];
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
  /** ISO 8601 timestamps. */
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly dueAt: string;
  readonly status: WordStatus;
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
}

/** Fields to change; `null` clears an optional field and omitted fields keep their value. */
export interface WordChanges {
  readonly text?: string;
  readonly translation?: string;
  readonly context?: string | null;
  readonly sourceUrl?: string | null;
}

/** List filters; all of them combine. */
export interface WordFilter {
  /** Case-insensitive substring of the text or the translation. */
  readonly q?: string | undefined;
  readonly language?: string | undefined;
  readonly status?: WordStatus | undefined;
}

/** One page of the word list, newest first. */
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

/** Self-assessed recall of a flashcard. */
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;

/** Self-assessed recall of a flashcard. */
export type Grade = (typeof GRADES)[number];

/** A graded answer in a word's review history. */
export interface ReviewRecord {
  readonly id: string;
  readonly reviewedAt: string;
  readonly exerciseType: string;
  /** SM-2 score from 0 to 5; below 3 counts as forgotten. */
  readonly score: number;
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

/** Raised when the dictionary already has the word in that language. */
export class DuplicateWordError extends Error {
  override readonly name = 'DuplicateWordError';

  readonly text: string;

  constructor(text: string) {
    super(`“${text}” is already in your words`);
    this.text = text;
  }
}
