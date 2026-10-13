import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { useWordRepository, wordQueries } from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner } from '@/shared/ui';

import styles from './review-summary.module.css';

const plural = (count: number, word: string): string =>
  `${String(count)} ${word}${count === 1 ? '' : 's'}`;

/** Counts of words waiting for review; `startAction` is shown when there are any. */
export function ReviewSummary({ startAction }: { readonly startAction: ReactNode }): ReactNode {
  const queue = useQuery(wordQueries.queue(useWordRepository()));

  if (queue.isPending) {
    return <Spinner label="Loading the review queue" />;
  }
  if (queue.isError) {
    return (
      <ErrorState
        title="Could not load the review queue"
        message={getErrorMessage(queue.error)}
        onRetry={() => void queue.refetch()}
      />
    );
  }
  const { due, new: fresh } = queue.data;
  return (
    <section className={styles.summary} aria-label="Today">
      <dl className={styles.counts}>
        <div>
          <dt>Due</dt>
          <dd>{due}</dd>
        </div>
        <div>
          <dt>New</dt>
          <dd>{fresh}</dd>
        </div>
      </dl>
      {due + fresh > 0 ? (
        <>
          <p>
            {plural(due, 'word')} to repeat and {plural(fresh, 'new word')} to learn.
          </p>
          {startAction}
        </>
      ) : (
        <p className={styles.muted}>
          All caught up. Save new words from the macOS app or add them here.
        </p>
      )}
    </section>
  );
}
