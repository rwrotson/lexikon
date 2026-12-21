import { useQuery } from '@tanstack/react-query';

import { sessionQueries } from './queries';
import { useSessionRepository } from './repository-context';

/** Reads the profile from the shared session query. */
export function useCurrentUser() {
  return useQuery(sessionQueries.current(useSessionRepository())).data;
}
