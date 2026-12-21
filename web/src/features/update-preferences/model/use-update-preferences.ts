import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, type Preferences, useSessionRepository } from '@/entities/session';
import { getErrorMessage } from '@/shared/api';
import { useToast } from '@/shared/ui';

/**
 * Saves account settings. Writes of one account run one after another, so the last choice wins;
 * pending changes show through `useCurrentUser`, and a failure is reported with a toast.
 */
export function useUpdatePreferences(userId: string) {
  const repository = useSessionRepository();
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationKey: sessionKeys.preferences(userId),
    scope: { id: `preferences:${userId}` },
    mutationFn: (changes: Partial<Preferences>) => repository.updatePreferences(changes),
    onSuccess: (user) => {
      client.setQueryData(sessionKeys.current(), (current: typeof user | null | undefined) =>
        current?.id === userId && user.id === userId ? user : current,
      );
    },
  });
  return {
    /** State of the latest save. */
    status: mutation.status,
    save: (changes: Partial<Preferences>): void => {
      mutation.mutateAsync(changes).catch((error: unknown) => {
        toast.show({
          title: 'Could not save settings',
          description: getErrorMessage(error),
          type: 'error',
        });
      });
    },
  };
}
