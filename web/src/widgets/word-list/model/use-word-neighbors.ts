import { useInfiniteQuery } from '@tanstack/react-query';

import { useWordRepository, type WordFilter, wordQueries } from '@/entities/word';

import { neighborsOf, type WordNeighbors } from './neighbors';

/** Previous and next words of the list shown with `filter`, for use on a word's page. */
export function useWordNeighbors(filter: WordFilter, wordId: string | undefined): WordNeighbors {
  const list = useInfiniteQuery({
    ...wordQueries.list(useWordRepository(), filter),
    // The list itself owns refreshing; an extra reader must not restart its requests.
    refetchOnMount: false,
  });
  return neighborsOf(list, wordId);
}
