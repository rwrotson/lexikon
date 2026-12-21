import type {
  DictionaryEntry,
  Grade,
  NewWord,
  ReviewQueue,
  ReviewRecord,
  TranslationRequest,
  Word,
  WordChanges,
  WordFilter,
  WordPage,
} from './word';

/**
 * Port for the user's words and their reviews. The HTTP adapter lives in the `api` segment; tests
 * use the in-memory fake from `@/entities/word/testing`. Implementations throw `WordNotFoundError`
 * for missing words and `DuplicateWordError` when the text already exists in that language.
 */
export interface WordRepository {
  list(filter: WordFilter, cursor?: string): Promise<WordPage>;
  get(id: string): Promise<Word>;
  create(word: NewWord): Promise<Word>;
  suggestTranslation(request: TranslationRequest, signal?: AbortSignal): Promise<string>;
  /** Looks the word up; `nativeLanguage` selects the language of translated examples. */
  lookupEntry(
    text: string,
    language: string,
    signal?: AbortSignal,
    nativeLanguage?: string,
  ): Promise<DictionaryEntry | null>;
  /** Refreshes the dictionary entry of a saved word. */
  refreshDictionary(id: string): Promise<Word>;
  update(id: string, changes: WordChanges): Promise<Word>;
  remove(id: string): Promise<void>;
  /** Words to review now, optionally in one language. */
  queue(language?: string): Promise<ReviewQueue>;
  /** Records a flashcard answer and returns the word with its next due date. */
  review(id: string, grade: Grade): Promise<Word>;
  /** Graded answers, newest first. */
  history(id: string): Promise<ReviewRecord[]>;
}
