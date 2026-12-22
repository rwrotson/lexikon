import {
  type InfiniteData,
  useInfiniteQuery,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { type ReactNode, type RefObject, useRef } from 'react';

import {
  formatCount,
  type Word,
  type WordFilter,
  type WordPage,
  wordQueries,
  useWordRepository,
} from '@/entities/word';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import { LoadMore } from './load-more';
import { SelectionBar } from './selection-bar';
import { WordControls } from './word-controls';
import { isFiltered, withoutFilters } from './word-filters';
import styles from './word-list.module.css';
import { WordRows } from './word-rows';
import { neighborsOf } from '../model/neighbors';
import { useSelection } from '../model/use-selection';
import { useUncover } from '../model/use-uncover';
import { useWordSteps } from '../model/use-word-steps';

export interface WordListProps {
  readonly filter: WordFilter;
  /** Called with the new filter; pages keep it in the URL. */
  readonly onFilterChange: (filter: WordFilter) => void;
  /** Renders a word's title, for example as a link to its page. */
  readonly renderTitle?: (word: Word) => ReactNode;
  /** The word that is open next to the list. */
  readonly activeId?: string | undefined;
  /** Opens a word chosen with J, K, or the arrow keys. */
  readonly onOpen?: (id: string) => void;
  /** Renders the link that trains the selected words. */
  readonly renderTrain?: (ids: readonly string[]) => ReactNode;
  /** Page heading and actions, kept with the controls above the rows. */
  readonly header?: ReactNode;
  /** Runs after selected words are deleted. */
  readonly onDeleted?: (ids: readonly string[]) => void;
}

function EmptyList({
  filter,
  onFilterChange,
}: Pick<WordListProps, 'filter' | 'onFilterChange'>): ReactNode {
  if (!isFiltered(filter)) {
    return <p className={styles.empty}>No words yet. Add one or save words from the macOS app.</p>;
  }
  return (
    <div className={styles.empty}>
      <p>No words match these filters.</p>
      <Button
        variant="secondary"
        onClick={() => {
          onFilterChange(withoutFilters(filter));
        }}
      >
        Show all words
      </Button>
    </div>
  );
}

/** The rows, or what stands in for them while loading, after a failure, or with no matches. */
function Results({
  ref,
  words,
  items,
  selection,
  filter,
  onFilterChange,
  activeId,
  renderTitle,
}: Pick<WordListProps, 'filter' | 'onFilterChange'> & {
  readonly ref: RefObject<HTMLUListElement | null>;
  readonly words: UseInfiniteQueryResult<InfiniteData<WordPage>>;
  readonly items: readonly Word[];
  readonly selection: ReturnType<typeof useSelection>;
  readonly activeId: string | undefined;
  readonly renderTitle: WordListProps['renderTitle'];
}): ReactNode {
  if (words.isPending) {
    return <Spinner label="Loading words" />;
  }
  if (words.isLoadingError) {
    return (
      <ErrorState
        title="Could not load words"
        message={getErrorMessage(words.error)}
        onRetry={() => void words.refetch()}
      />
    );
  }
  if (items.length === 0) {
    return <EmptyList filter={filter} onFilterChange={onFilterChange} />;
  }
  return (
    <>
      <WordRows
        ref={ref}
        items={items}
        activeId={activeId}
        selection={selection}
        renderTitle={renderTitle}
      />
      <LoadMore
        hasMore={words.hasNextPage}
        busy={words.isFetching}
        loading={words.isFetchingNextPage}
        error={words.isFetchNextPageError ? words.error : null}
        loaded={items.length}
        onLoadMore={() => void words.fetchNextPage()}
      />
    </>
  );
}

/** Filtered list of the user's words with selection, self-check, keys, and loading on scroll. */
export function WordList({
  filter,
  onFilterChange,
  renderTitle,
  activeId,
  onOpen,
  renderTrain,
  onDeleted,
  header,
}: WordListProps): ReactNode {
  const words = useInfiniteQuery(wordQueries.list(useWordRepository(), filter));
  const items = words.data?.pages.flatMap((page) => page.words) ?? [];
  const selection = useSelection(items, JSON.stringify(filter));
  const list = useRef<HTMLUListElement>(null);
  const root = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  useUncover(root, head, bar);
  useWordSteps({
    items,
    list,
    activeId,
    neighbors: (id) => neighborsOf(words, id),
    onOpen,
    onEscape: selection.clear,
  });
  const count = selection.selected.length;

  return (
    <section
      ref={root}
      className={styles.root}
      aria-label="Words"
      data-selecting={count > 0 || undefined}
    >
      <WordControls
        ref={head}
        header={header}
        total={items.length}
        selection={selection}
        filter={filter}
        onFilterChange={onFilterChange}
      />
      <p role="status" aria-label="Selection" className={styles.visuallyHidden}>
        {count > 0 && `${formatCount(count, 'word')} selected`}
      </p>
      <Results
        ref={list}
        words={words}
        items={items}
        selection={selection}
        filter={filter}
        onFilterChange={onFilterChange}
        activeId={activeId}
        renderTitle={renderTitle}
      />
      {count > 0 && (
        <SelectionBar
          ref={bar}
          ids={selection.selected}
          renderTrain={renderTrain}
          onDeleted={(ids) => {
            selection.clear();
            onDeleted?.(ids);
          }}
          onClear={selection.clear}
        />
      )}
    </section>
  );
}
