import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  type Word,
  WordCard,
  type WordFilter,
  wordQueries,
  useWordRepository,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import { WordFilters } from './word-filters';
import styles from './word-list.module.css';

export interface WordListProps {
  readonly filter: WordFilter;
  /** Called with the new filter; pages keep it in the URL. */
  readonly onFilterChange: (filter: WordFilter) => void;
  /** Renders a word's title, for example as a link to its page. */
  readonly renderTitle?: (word: Word) => ReactNode;
}

function LoadMore({
  hasMore,
  loading,
  error,
  onLoadMore,
}: {
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly onLoadMore: () => void;
}): ReactNode {
  return (
    <>
      {hasMore && (
        <Button variant="secondary" disabled={loading} onClick={onLoadMore}>
          {loading ? 'Loading…' : 'Load more'}
        </Button>
      )}
      {error !== null && (
        <p role="alert" className={styles.error}>
          {getErrorMessage(error)}
        </p>
      )}
    </>
  );
}

function WordResults({
  filter,
  renderTitle,
}: Pick<WordListProps, 'filter' | 'renderTitle'>): ReactNode {
  const words = useInfiniteQuery(wordQueries.list(useWordRepository(), filter));

  if (words.isPending) {
    return <Spinner label="Loading words" />;
  }
  if (words.isError && !words.isFetchNextPageError) {
    return (
      <ErrorState
        title="Could not load words"
        message={getErrorMessage(words.error)}
        onRetry={() => void words.refetch()}
      />
    );
  }
  const items = words.data.pages.flatMap((page) => page.words);
  if (items.length === 0) {
    const filtered = Object.values(filter).some((value) => value !== undefined);
    return (
      <p className={styles.empty}>
        {filtered
          ? 'No words match these filters.'
          : 'No words yet. Add one or save words from the macOS app.'}
      </p>
    );
  }
  return (
    <>
      <ul className={styles.list} aria-label="Word list">
        {items.map((word) => (
          <li key={word.id}>
            <WordCard word={word} {...(renderTitle === undefined ? {} : { renderTitle })} />
          </li>
        ))}
      </ul>
      <LoadMore
        hasMore={words.hasNextPage}
        loading={words.isFetchingNextPage}
        error={words.isFetchNextPageError ? words.error : null}
        onLoadMore={() => void words.fetchNextPage()}
      />
    </>
  );
}

/** Searchable, filterable list of the user's words with "Load more" paging. */
export function WordList({ filter, onFilterChange, renderTitle }: WordListProps): ReactNode {
  return (
    <section className={styles.root} aria-label="Words">
      <WordFilters filter={filter} onFilterChange={onFilterChange} />
      <WordResults filter={filter} {...(renderTitle === undefined ? {} : { renderTitle })} />
    </section>
  );
}
