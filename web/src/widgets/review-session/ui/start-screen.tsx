import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  type DictionaryOverview,
  type ExerciseChoice,
  languageTone,
  useWordRepository,
  type WordFilter,
  wordQueries,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, SegmentedControl, Spinner } from '@/shared/ui';

import { ExercisePicker } from './exercise-picker';
import { LanguagePicker } from './language-picker';
import styles from './start-screen.module.css';
import { count } from '../lib/count';
import {
  isScheduled,
  MAX_NEW_WORDS,
  SESSION_SIZES,
  type SessionSize,
} from '../model/start-session';

/** What a session would contain. */
interface Outline {
  readonly words: number;
  readonly headline: string;
  readonly details: string;
}

const EMPTY_DETAILS = 'Add words from the macOS app or on the Words page.';

/** Totals of one language, or of all of them. */
export function overviewCounts(overview: DictionaryOverview, language: string | undefined) {
  const languages = overview.languages.filter(
    (item) => language === undefined || item.language === language,
  );
  const sum = (key: 'due' | 'new' | 'dueNextDay'): number =>
    languages.reduce((total, item) => total + item[key], 0);
  return { due: sum('due'), new: sum('new'), dueNextDay: sum('dueNextDay') };
}

function queueOutline(
  overview: DictionaryOverview,
  language: string | undefined,
  size: SessionSize,
): Outline {
  const totals = overviewCounts(overview, language);
  const due = Math.min(size, totals.due);
  const fresh = Math.min(size - due, MAX_NEW_WORDS, totals.new);
  if (due + fresh > 0) {
    const waiting = totals.due + totals.new;
    return {
      words: due + fresh,
      headline: count(due + fresh, 'word'),
      details: `${String(due)} due and ${String(fresh)} new${
        waiting > due + fresh ? `, out of ${String(waiting)} waiting` : ''
      }.`,
    };
  }
  return {
    words: 0,
    headline: 'All caught up',
    details:
      totals.dueNextDay > 0
        ? `${count(totals.dueNextDay, 'word')} will be due within 24 hours.`
        : EMPTY_DETAILS,
  };
}

function useQueueOutline(language: string | undefined, size: SessionSize) {
  const query = useQuery(wordQueries.overview(useWordRepository()));
  return {
    query,
    languages: query.data?.languages ?? [],
    outline: query.data && queueOutline(query.data, language, size),
  };
}

function useSelectionOutline(filter: WordFilter) {
  const query = useInfiniteQuery(wordQueries.list(useWordRepository(), filter));
  const page = query.data?.pages[0];
  if (page === undefined) {
    return { query, outline: undefined };
  }
  const { words } = page;
  const scheduled = words.filter((word) => isScheduled(word)).length;
  const practice = words.length - scheduled;
  const headline =
    filter.difficult === true
      ? count(words.length, 'difficult word')
      : count(words.length, 'chosen word');
  const schedule =
    practice === 0
      ? 'Every answer counts towards the schedule.'
      : scheduled === 0
        ? 'None is due yet, so this is practice: the schedule stays as it is.'
        : `${count(scheduled, 'answer')} will count towards the schedule, ${String(practice)} will be practice.`;
  const outline: Outline = {
    words: words.length,
    headline,
    details:
      words.length === 0
        ? filter.difficult === true
          ? 'No word has been forgotten often lately.'
          : 'These words are no longer in your dictionary.'
        : schedule,
  };
  return { query, outline };
}

interface HeroProps {
  readonly title: string;
  readonly language: string | undefined;
  readonly query: {
    readonly error: Error | null;
    readonly refetch: () => Promise<unknown>;
  };
  readonly outline: Outline | undefined;
  readonly isStarting: boolean;
  readonly problem: string | undefined;
  readonly onStart: () => void;
}

function Hero({
  title,
  language,
  query,
  outline,
  isStarting,
  problem,
  onStart,
}: HeroProps): ReactNode {
  return (
    <div
      className={styles.hero}
      data-tone={language === undefined ? undefined : languageTone(language)}
    >
      <h1 className={styles.title}>{title}</h1>
      {outline === undefined ? (
        query.error === null ? (
          <Spinner label="Counting words" />
        ) : (
          <ErrorState
            title="Could not load your words"
            message={getErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        )
      ) : (
        <>
          <div className={styles.outline}>
            <p className={styles.headline}>{outline.headline}</p>
            <p className={styles.details}>{outline.details}</p>
          </div>
          {outline.words > 0 && (
            <Button disabled={isStarting} onClick={onStart}>
              {isStarting ? 'Loading words…' : 'Start review'}
            </Button>
          )}
        </>
      )}
      {problem !== undefined && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
    </div>
  );
}

export interface StartScreenProps extends Omit<HeroProps, 'query' | 'outline'> {
  readonly exercise: ExerciseChoice;
  readonly size: SessionSize;
  /** Words chosen in advance; replaces the choice of language and size. */
  readonly selection: WordFilter | null;
  readonly onLanguageChange: (language: string | undefined) => void;
  readonly onExerciseChange: (exercise: ExerciseChoice) => void;
  readonly onSizeChange: (size: SessionSize) => void;
}

function SelectionStart({
  selection,
  exercise,
  onExerciseChange,
  ...hero
}: StartScreenProps & { readonly selection: WordFilter }): ReactNode {
  const { query, outline } = useSelectionOutline(selection);
  return (
    <section className={styles.start} aria-label="New session">
      <Hero {...hero} query={query} outline={outline} />
      <div className={styles.setup}>
        <ExercisePicker value={exercise} onChange={onExerciseChange} />
      </div>
    </section>
  );
}

function QueueStart({
  exercise,
  size,
  onLanguageChange,
  onExerciseChange,
  onSizeChange,
  ...hero
}: StartScreenProps): ReactNode {
  const { language } = hero;
  const { query, outline, languages } = useQueueOutline(language, size);
  return (
    <section className={styles.start} aria-label="New session">
      <Hero {...hero} query={query} outline={outline} />
      <div className={styles.setup}>
        <LanguagePicker languages={languages} value={language} onChange={onLanguageChange} />
        <ExercisePicker value={exercise} onChange={onExerciseChange} />
        <SegmentedControl
          label="Words per session"
          value={String(size)}
          options={SESSION_SIZES.map((item) => ({ value: String(item), label: String(item) }))}
          onChange={(next) => {
            const chosen = SESSION_SIZES.find((item) => String(item) === next);
            if (chosen !== undefined) {
              onSizeChange(chosen);
            }
          }}
        />
      </div>
    </section>
  );
}

/** Describes the next session and lets the user set it up. */
export function StartScreen({ selection, ...props }: StartScreenProps): ReactNode {
  return selection === null ? (
    <QueueStart {...props} selection={null} />
  ) : (
    <SelectionStart {...props} selection={selection} />
  );
}
