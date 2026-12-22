import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { WordRepository } from './repository';
import type { QueueRequest, TranslationRequest, WordFilter } from './word';

/** Query keys for word data; invalidate `wordKeys.all` after any change. */
export const wordKeys = {
  all: ['words'] as const,
  lists: () => [...wordKeys.all, 'list'] as const,
  list: (filter: WordFilter) => [...wordKeys.lists(), filter] as const,
  detail: (id: string) => [...wordKeys.all, 'detail', id] as const,
  history: (id: string) => [...wordKeys.all, 'history', id] as const,
  overview: () => [...wordKeys.all, 'overview'] as const,
  match: (language: string, texts: readonly string[]) =>
    [...wordKeys.all, 'match', language, texts] as const,
  queue: (request: QueueRequest = {}) => [...wordKeys.all, 'queue', request] as const,
};

/** Query options for word data read through `repository`. */
export const wordQueries = {
  list: (repository: WordRepository, filter: WordFilter) =>
    infiniteQueryOptions({
      queryKey: wordKeys.list(filter),
      queryFn: ({ pageParam }) => repository.list(filter, pageParam),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.nextCursor,
    }),
  detail: (repository: WordRepository, id: string) =>
    queryOptions({ queryKey: wordKeys.detail(id), queryFn: () => repository.get(id) }),
  history: (repository: WordRepository, id: string) =>
    queryOptions({ queryKey: wordKeys.history(id), queryFn: () => repository.history(id) }),
  overview: (repository: WordRepository) =>
    queryOptions({ queryKey: wordKeys.overview(), queryFn: () => repository.overview() }),
  match: (repository: WordRepository, language: string, texts: readonly string[]) =>
    queryOptions({
      queryKey: wordKeys.match(language, texts),
      queryFn: () => repository.match(language, texts),
    }),
  queue: (repository: WordRepository, request?: QueueRequest) =>
    queryOptions({ queryKey: wordKeys.queue(request), queryFn: () => repository.queue(request) }),
  dictionaryEntry: (
    repository: WordRepository,
    userId: string,
    text: string,
    language: string,
    nativeLanguage?: string,
  ) =>
    queryOptions({
      queryKey: ['word-draft', userId, 'dictionary', text, language, nativeLanguage],
      queryFn: ({ signal }) => repository.lookupEntry(text, language, signal, nativeLanguage),
      staleTime: Infinity,
      gcTime: 0,
      networkMode: 'always',
      retry: false,
    }),
  translation: (repository: WordRepository, userId: string, request: TranslationRequest) =>
    queryOptions({
      queryKey: ['word-draft', userId, 'translation', request],
      queryFn: ({ signal }) => repository.suggestTranslation(request, signal),
      staleTime: Infinity,
      gcTime: 0,
      networkMode: 'always',
      retry: false,
    }),
};
