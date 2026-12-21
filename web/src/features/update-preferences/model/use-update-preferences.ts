import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, type Preferences, useSessionRepository } from '@/entities/session';

/** Saves account settings and updates the shared profile after a successful write. */
export function useUpdatePreferences(userId: string) {
  const repository = useSessionRepository();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<Preferences>) => repository.updatePreferences(changes),
    onSuccess: (user) => {
      client.setQueryData(sessionKeys.current(), (current: typeof user | null | undefined) =>
        current?.id === userId && user.id === userId ? user : current,
      );
    },
  });
}
