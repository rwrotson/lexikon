import { queryOptions } from '@tanstack/react-query';

import type { SessionRepository } from './repository';

/** Query keys for the session; `null` data under `sessionKeys.current()` means signed out. */
export const sessionKeys = {
  all: ['session'] as const,
  current: () => [...sessionKeys.all, 'current'] as const,
  /** Mutation key of preference writes for one account. */
  preferences: (userId: string) => [...sessionKeys.all, 'preferences', userId] as const,
};

/** Query options for the session read through `repository`. */
export const sessionQueries = {
  current: (repository: SessionRepository) =>
    queryOptions({
      queryKey: sessionKeys.current(),
      queryFn: () => repository.current(),
      // Changes only through log-in, log-out, and 401 responses, which update the cache.
      staleTime: Number.POSITIVE_INFINITY,
    }),
};
