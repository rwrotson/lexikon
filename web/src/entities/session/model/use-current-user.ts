import { useMutationState, useQuery } from '@tanstack/react-query';

import { sessionKeys, sessionQueries } from './queries';
import { useSessionRepository } from './repository-context';
import type { Preferences, User } from './user';

/**
 * Reads the profile from the shared session query, with preference changes that are still being
 * saved applied on top. A failed save therefore falls back to the stored value by itself.
 */
export function useCurrentUser(): User | null | undefined {
  const user = useQuery(sessionQueries.current(useSessionRepository())).data;
  const pending = useMutationState({
    filters: { mutationKey: sessionKeys.preferences(user?.id ?? ''), status: 'pending' },
    select: (mutation) => mutation.state.variables as Partial<Preferences>,
  });
  if (!user || pending.length === 0) {
    return user;
  }
  const preferences = pending.reduce<Preferences>(
    (result, changes) => ({ ...result, ...changes }),
    user.preferences,
  );
  return { ...user, preferences };
}
