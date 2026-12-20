import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';

import {
  ContextSentence,
  DictionaryEntryView,
  formatDateTime,
  formatDue,
  languageName,
  languageTone,
  useWordRepository,
  type Word,
  WordNotFoundError,
  wordQueries,
  WordStatusBadge,
} from '@/entities/word';
import { DeleteWordButton } from '@/features/delete-word';
import { EditWordForm } from '@/features/edit-word';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import styles from './word-details.module.css';

const SCORE_LABELS: Record<number, string> = { 1: 'Again', 3: 'Hard', 4: 'Good', 5: 'Easy' };

function ReviewHistory({ wordId }: { readonly wordId: string }): ReactNode {
  const history = useQuery(wordQueries.history(useWordRepository(), wordId));
  if (history.isPending) {
    return <Spinner label="Loading review history" />;
  }
  if (history.isError) {
    return (
      <ErrorState
        title="Could not load the review history"
        message={getErrorMessage(history.error)}
        onRetry={() => void history.refetch()}
      />
    );
  }
  if (history.data.length === 0) {
    return <p className={styles.muted}>Not reviewed yet.</p>;
  }
  return (
    <ol className={styles.history}>
      {history.data.map((review) => (
        <li key={review.id}>
          <time dateTime={review.reviewedAt}>{formatDateTime(review.reviewedAt)}</time>{' '}
          <span className={styles.muted}>
            {review.exerciseType}: {SCORE_LABELS[review.score] ?? `grade ${String(review.score)}`}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Details({ word }: { readonly word: Word }): ReactNode {
  return (
    <dl className={styles.fields}>
      {word.context !== null && (
        <>
          <dt>Context</dt>
          <dd lang={word.language}>
            <ContextSentence context={word.context} text={word.text} />
          </dd>
        </>
      )}
      {(word.sourceApp !== null || word.sourceUrl !== null) && (
        <>
          <dt>Source</dt>
          <dd className={styles.source}>
            {word.sourceApp}
            {word.sourceUrl !== null && (
              <a href={word.sourceUrl} target="_blank" rel="noreferrer">
                {word.sourceUrl}
              </a>
            )}
          </dd>
        </>
      )}
      <dt>Review</dt>
      <dd className={styles.schedule}>
        <WordStatusBadge status={word.status} />
        <span>{formatDue(word.dueAt)}</span>
      </dd>
      <dt>Added</dt>
      <dd>
        <time dateTime={word.createdAt}>{formatDateTime(word.createdAt)}</time>
      </dd>
    </dl>
  );
}

export interface WordDetailsProps {
  readonly wordId: string;
  /** Runs after the word is deleted, for example to leave its page. */
  readonly onDeleted: () => void;
}

/** A word with its details, dictionary entry, review history, and edit and delete actions. */
export function WordDetails({ wordId, onDeleted }: WordDetailsProps): ReactNode {
  const word = useQuery(wordQueries.detail(useWordRepository(), wordId));
  const [editing, setEditing] = useState(false);
  const id = useId();

  if (word.isPending) {
    return <Spinner label="Loading word" />;
  }
  if (word.isError) {
    return word.error instanceof WordNotFoundError ? (
      <ErrorState title="Word not found" message="It may have been deleted." />
    ) : (
      <ErrorState
        title="Could not load the word"
        message={getErrorMessage(word.error)}
        onRetry={() => void word.refetch()}
      />
    );
  }

  return (
    <article className={styles.root} aria-labelledby={`${id}-title`}>
      <header className={styles.hero} data-tone={languageTone(word.data.language)}>
        <div className={styles.headword}>
          <p className={styles.language}>
            {word.data.language.toUpperCase()} · {languageName(word.data.language)}
          </p>
          <h1 id={`${id}-title`} className={styles.title} lang={word.data.language}>
            {word.data.text}
          </h1>
        </div>
        <div className={styles.translationPanel}>
          <p className={styles.label}>Translation</p>
          <p className={styles.translation}>{word.data.translation}</p>
        </div>
      </header>
      <div className={styles.columns}>
        <div className={styles.main}>
          {word.data.entry !== null && (
            <section className={styles.panel} aria-labelledby={`${id}-entry`}>
              <h2 id={`${id}-entry`} className={styles.subtitle}>
                Dictionary
              </h2>
              <DictionaryEntryView entry={word.data.entry} />
            </section>
          )}
        </div>
        <div className={styles.side}>
          <section className={styles.panel} aria-labelledby={`${id}-details`}>
            <h2 id={`${id}-details`} className={styles.subtitle}>
              Details
            </h2>
            {editing ? (
              <EditWordForm
                word={word.data}
                onSaved={() => {
                  setEditing(false);
                }}
                onCancel={() => {
                  setEditing(false);
                }}
              />
            ) : (
              <>
                <Details word={word.data} />
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing(true);
                    }}
                  >
                    Edit
                  </Button>
                  <DeleteWordButton word={word.data} onDeleted={onDeleted} />
                </div>
              </>
            )}
          </section>
          <section className={styles.panel} aria-labelledby={`${id}-history`}>
            <h2 id={`${id}-history`} className={styles.subtitle}>
              Review history
            </h2>
            <ReviewHistory wordId={wordId} />
          </section>
        </div>
      </div>
    </article>
  );
}
