import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, useSessionRepository } from '@/entities/session';

/** Ends the session and drops every cached query, so no data of the previous user remains. */
export function useLogOut() {
  const repository = useSessionRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.logOut(),
    onSuccess: () => {
      // Keep the session query itself: the layout observes it and leaves when it turns `null`.
      queryClient.setQueryData(sessionKeys.current(), null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== sessionKeys.all[0],
      });
    },
  });
}
