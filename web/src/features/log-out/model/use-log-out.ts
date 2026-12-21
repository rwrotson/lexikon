import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, useSessionRepository } from '@/entities/session';
import { getErrorMessage } from '@/shared/api';
import { useToast } from '@/shared/ui';

/**
 * Ends the session and drops every cached query, so no data of the previous user remains.
 * A failure is reported with a toast.
 */
export function useLogOut() {
  const repository = useSessionRepository();
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => repository.logOut(),
    onSuccess: () => {
      // Keep the session query itself: the layout observes it and leaves when it turns `null`.
      queryClient.setQueryData(sessionKeys.current(), null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== sessionKeys.all[0],
      });
    },
  });
  return {
    pending: mutation.isPending,
    logOut: (): void => {
      mutation.mutateAsync().catch((error: unknown) => {
        toast.show({
          title: 'Could not log out',
          description: getErrorMessage(error),
          type: 'error',
        });
      });
    },
  };
}
