import type {
  DictionaryEntry,
  DictionaryOverview,
  Exercise,
  Grade,
  NewWord,
  QueueRequest,
  RecordedReview,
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
 * for missing words, `DuplicateWordError` when the text already exists in that language, and
 * `ReviewUndoError` for a review that can no longer be undone.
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
  /** Adds tags to up to `WORD_LIMITS.bulk` words; changes none when one is missing or full. */
  addTags(ids: readonly string[], tags: readonly string[]): Promise<void>;
  /** Removes up to `WORD_LIMITS.bulk` words, or none when one is missing. */
  removeMany(ids: readonly string[]): Promise<void>;
  /** Maps the texts already saved in the language, ignoring case, to their word ids. */
  match(language: string, texts: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Word counts by language and tag. */
  overview(): Promise<DictionaryOverview>;
  /** Words to review now: due ones first, then new ones. */
  queue(request?: QueueRequest): Promise<ReviewQueue>;
  /** Records an answer and returns the rescheduled word with the id of the review. */
  review(id: string, grade: Grade, exercise: Exercise): Promise<RecordedReview>;
  /** Deletes the word's latest review and returns the word with its previous schedule. */
  undoReview(id: string, reviewId: string): Promise<Word>;
  /** Graded answers, newest first. */
  history(id: string): Promise<ReviewRecord[]>;
}
