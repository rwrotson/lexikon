import type { InfiniteData, InfiniteQueryObserverResult } from '@tanstack/react-query';

import type { WordPage } from '@/entities/word';

/** Ids around a word in a list. */
export interface WordNeighbors {
  readonly previousId: string | undefined;
  /** Next loaded word; `undefined` at the end of the loaded pages. */
  readonly nextId: string | undefined;
  /** Whether a next word exists, loaded or not. */
  readonly hasNext: boolean;
  /** Next word, loading the following page at the end of the loaded ones. */
  readonly loadNextId: () => Promise<string | undefined>;
}

interface LoadedList {
  readonly data: InfiniteData<WordPage> | undefined;
  readonly hasNextPage: boolean;
  readonly fetchNextPage: () => Promise<InfiniteQueryObserverResult<InfiniteData<WordPage>>>;
}

const idsOf = (data: InfiniteData<WordPage> | undefined): string[] =>
  data?.pages.flatMap((page) => page.words.map(({ id }) => id)) ?? [];

/** Neighbors of a word among the loaded pages; a word outside them has none. */
export function neighborsOf(list: LoadedList, wordId: string | undefined): WordNeighbors {
  const ids = idsOf(list.data);
  const index = wordId === undefined ? -1 : ids.indexOf(wordId);
  const nextId = index === -1 ? undefined : ids[index + 1];
  return {
    previousId: index > 0 ? ids[index - 1] : undefined,
    nextId,
    hasNext: nextId !== undefined || (index !== -1 && list.hasNextPage),
    loadNextId: async () => {
      if (nextId !== undefined || index === -1 || !list.hasNextPage) {
        return nextId;
      }
      return idsOf((await list.fetchNextPage()).data)[index + 1];
    },
  };
}
