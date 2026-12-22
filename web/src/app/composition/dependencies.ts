import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import {
  AccessDeniedError,
  createHttpSessionRepository,
  readAccessDenial,
  type SessionRepository,
  sessionKeys,
} from '@/entities/session';
import {
  createHttpWordRepository,
  DuplicateWordError,
  type WordRepository,
  WordNotFoundError,
} from '@/entities/word';
import { createApiClient, isApiError, isTransientError } from '@/shared/api';
import type { AppConfig } from '@/shared/config';
import type { Logger } from '@/shared/lib/logger';

/** Version and commit of the running build. */
export interface BuildInfo {
  readonly version: string;
  readonly gitSha: string;
}

/** Everything the component tree needs from the outside world. */
export interface AppDependencies {
  readonly buildInfo: BuildInfo;
  readonly logger: Logger;
  readonly queryClient: QueryClient;
  readonly sessionRepository: SessionRepository;
  readonly wordRepository: WordRepository;
}

/** Failures the UI explains to the user; they are logged at `info` instead of `error`. */
const isExpected = (error: unknown): boolean =>
  error instanceof AccessDeniedError ||
  error instanceof DuplicateWordError ||
  error instanceof WordNotFoundError ||
  readAccessDenial(error) !== undefined ||
  isApiError(error, 401);

/**
 * Creates a query client that logs failed queries and mutations. A `401` from any request marks
 * the session as ended, so the authenticated layout sends the user to the log-in page. When the
 * account loses its access, the session is read again and the layout shows the reason.
 */
export function createQueryClient(logger: Logger): QueryClient {
  const report = (message: string, error: unknown, context: Record<string, unknown>): void => {
    if (isExpected(error)) {
      logger.info(message, { error, ...context });
    } else {
      logger.error(message, { error, ...context });
    }
  };
  const endSession = (error: unknown): void => {
    if (isApiError(error, 401)) {
      client.setQueryData(sessionKeys.current(), null);
    } else if (readAccessDenial(error) !== undefined) {
      void client.resetQueries({ queryKey: sessionKeys.current() });
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        report('Query failed', error, { queryKey: query.queryKey });
        endSession(error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        report('Mutation failed', error, { mutationKey: mutation.options.mutationKey });
        endSession(error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Client errors, missing entities, and invalid responses fail the same way on every attempt.
        retry: (failureCount, error) => failureCount < 1 && isTransientError(error),
      },
    },
  });
  return client;
}

/** Composition root: binds ports to adapters for the running application. */
export function createDependencies(config: AppConfig, logger: Logger): AppDependencies {
  const apiClient = createApiClient({ baseUrl: config.apiBaseUrl });
  return {
    buildInfo: { version: config.version, gitSha: config.gitSha },
    logger,
    queryClient: createQueryClient(logger),
    sessionRepository: createHttpSessionRepository(apiClient),
    wordRepository: createHttpWordRepository(apiClient),
  };
}
